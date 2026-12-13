// Data persistence layer.
// Uses Supabase PostgreSQL (via REST API) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set
// and DB_FILE is not explicitly overriding storage (e.g. during isolated tests).
// Falls back to local JSON flat-file storage (data/db.json) otherwise.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const TABLES = [
  'users', 'classes', 'class_enrollments', 'competencies', 'taxonomy',
  'assessments', 'assessment_items', 'student_attempts', 'student_responses',
  'misconception_flags', 'teacher_reviews', 'recommendations', 'audit_logs',
];

const NUMERIC_FIELDS = {
  competencies: ['mastery_threshold'],
  student_attempts: ['raw_score', 'percentage'],
  student_responses: ['points_awarded'],
};

let data = emptyData();
let batching = false;
let pendingReset = false;
let writeQueue = Promise.resolve();
let lastSyncAt = 0;
let syncPromise = null;
let writeErrors = [];

const useSupabase = () => !process.env.DB_FILE && Boolean(config.supabase.url && config.supabase.serviceKey);

function emptyData() {
  const d = { settings: { aiMode: 'mock' } };
  TABLES.forEach((t) => (d[t] = []));
  return d;
}

function coerceRow(table, row) {
  const fields = NUMERIC_FIELDS[table];
  if (!fields) return row;
  const copy = { ...row };
  for (const f of fields) {
    if (copy[f] !== null && copy[f] !== undefined) copy[f] = Number(copy[f]);
  }
  return copy;
}

async function sbFetch(method, relPath, { body, prefer } = {}) {
  const headers = {
    apikey: config.supabase.serviceKey,
    'Content-Type': 'application/json',
  };
  if (!config.supabase.serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${config.supabase.serviceKey}`;
  }
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${config.supabase.url}/rest/v1/${relPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase ${method} ${relPath} failed (${res.status}): ${errText}`);
  }
  if (res.status === 204 || prefer?.includes('return=minimal')) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

function enqueue(fn) {
  writeQueue = writeQueue.then(fn).catch((err) => {
    console.error('[supabase sync error]', err.message);
    writeErrors.push(err.message); // surfaced to the request by flush() instead of being silently lost
  });
  return writeQueue;
}

async function loadFromSupabase() {
  const next = emptyData();
  const [tableResults, settingsRows] = await Promise.all([
    Promise.all(TABLES.map((t) => sbFetch('GET', `${t}?select=*&limit=10000`))),
    sbFetch('GET', 'app_settings?select=*'),
  ]);
  TABLES.forEach((t, idx) => {
    next[t] = (tableResults[idx] || []).map((r) => coerceRow(t, r));
  });
  for (const row of settingsRows || []) {
    if (row.key === 'aiMode') {
      next.settings.aiMode = row.value;
    } else {
      try {
        next.settings[row.key] = JSON.parse(row.value);
      } catch {
        next.settings[row.key] = row.value;
      }
    }
  }
  data = next;
  lastSyncAt = Date.now();
  return data.users.length > 0;
}

/** Reload from Supabase when cache is older than maxAgeMs so multiple servers stay in sync. */
async function syncIfStale(maxAgeMs = 500) {
  if (!useSupabase() || batching) return;
  if (Date.now() - lastSyncAt < maxAgeMs) return;
  if (syncPromise) return syncPromise;
  syncPromise = enqueue(async () => {
    await loadFromSupabase();
  }).finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}

async function syncAllToSupabase(clearFirst) {
  if (clearFirst) {
    for (const t of [...TABLES].reverse()) {
      await sbFetch('DELETE', `${t}?id=not.is.null`, { prefer: 'return=minimal' });
    }
  }
  for (const t of TABLES) {
    if (data[t].length > 0) {
      await sbFetch('POST', t, {
        body: data[t],
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }
  }
  if (clearFirst) {
    await sbFetch('DELETE', 'app_settings?key=neq.aiMode', { prefer: 'return=minimal' });
  }
  const settingRows = Object.entries(data.settings).map(([key, value]) => ({
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value),
  }));
  if (settingRows.length > 0) {
    await sbFetch('POST', 'app_settings?on_conflict=key', {
      body: settingRows,
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }
  lastSyncAt = Date.now();
}

async function load() {
  if (useSupabase()) {
    return loadFromSupabase();
  }
  try {
    data = Object.assign(emptyData(), JSON.parse(fs.readFileSync(config.dbFile, 'utf8')));
    return data.users.length > 0;
  } catch {
    return false;
  }
}

function saveFile() {
  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
  const tmp = config.dbFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, config.dbFile);
}

function save() {
  if (batching) return;
  if (useSupabase()) {
    enqueue(() =>
      sbFetch('POST', 'app_settings?on_conflict=key', {
        body: { key: 'aiMode', value: data.settings.aiMode },
        prefer: 'resolution=merge-duplicates,return=minimal',
      })
    );
    return;
  }
  saveFile();
}

function saveSetting(key, value) {
  data.settings[key] = value;
  if (batching) return;
  if (useSupabase()) {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    enqueue(() =>
      sbFetch('POST', 'app_settings?on_conflict=key', {
        body: { key, value: str },
        prefer: 'resolution=merge-duplicates,return=minimal',
      })
    );
    return;
  }
  saveFile();
}

function reset() {
  data = emptyData();
  pendingReset = true;
}

/**
 * Wait for queued Supabase writes. If any write was rejected, re-sync the cache from the database
 * (so this server does not keep data that was never saved) and throw, so the caller gets a real error
 * instead of a fake success.
 */
async function flush() {
  await writeQueue;
  if (!writeErrors.length) return;
  const failed = writeErrors;
  writeErrors = [];
  try { await enqueue(loadFromSupabase); } catch { /* best effort */ }
  const err = new Error(`Database write failed: ${failed[0]}`);
  err.code = 'DB_WRITE_FAILED';
  throw err;
}

/** Run fn with writes deferred, then save once (used by the seeder). */
async function batch(fn) {
  batching = true;
  try {
    await fn();
  } finally {
    batching = false;
    const clearFirst = pendingReset;
    pendingReset = false;
    if (useSupabase()) {
      await enqueue(() => syncAllToSupabase(clearFirst));
    } else {
      saveFile();
    }
  }
}

function repo(name) {
  return {
    all: () => data[name],
    get: (id) => data[name].find((r) => r.id === id),
    find: (pred) => data[name].find(pred),
    filter: (pred) => data[name].filter(pred),
    /** One round-trip for many rows (every row must have the same keys). */
    insertMany(rows) {
      const recs = rows.map((row) => ({ id: crypto.randomUUID(), ...row }));
      if (!recs.length) return recs;
      data[name].push(...recs);
      if (!batching) {
        if (useSupabase()) {
          enqueue(() => sbFetch('POST', name, { body: recs, prefer: 'return=minimal' }));
        } else {
          saveFile();
        }
      }
      return recs;
    },
    insert(row) {
      const rec = { id: crypto.randomUUID(), ...row };
      data[name].push(rec);
      if (!batching) {
        if (useSupabase()) {
          enqueue(() => sbFetch('POST', name, { body: rec, prefer: 'return=minimal' }));
        } else {
          saveFile();
        }
      }
      return rec;
    },
    update(id, patch) {
      const rec = data[name].find((r) => r.id === id);
      Object.assign(rec, patch);
      if (!batching) {
        if (useSupabase()) {
          enqueue(() =>
            sbFetch('PATCH', `${name}?id=eq.${encodeURIComponent(id)}`, {
              body: patch,
              prefer: 'return=minimal',
            })
          );
        } else {
          saveFile();
        }
      }
      return rec;
    },
    remove(id) {
      const i = data[name].findIndex((r) => r.id === id);
      if (i >= 0) data[name].splice(i, 1);
      if (!batching) {
        if (useSupabase()) {
          enqueue(() =>
            sbFetch('DELETE', `${name}?id=eq.${encodeURIComponent(id)}`, {
              prefer: 'return=minimal',
            })
          );
        } else {
          saveFile();
        }
      }
    },
  };
}

const settings = () => data.settings;

module.exports = {
  load, save, saveSetting, reset, batch, flush, syncIfStale, settings, repo, useSupabase,
  users: repo('users'), classes: repo('classes'), enrollments: repo('class_enrollments'),
  competencies: repo('competencies'), taxonomy: repo('taxonomy'), assessments: repo('assessments'),
  items: repo('assessment_items'), attempts: repo('student_attempts'), responses: repo('student_responses'),
  flags: repo('misconception_flags'), reviews: repo('teacher_reviews'),
  recommendations: repo('recommendations'), audit: repo('audit_logs'),
};
