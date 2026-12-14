// AIFeedbackAdapter + Circuit Breaker (SDD 2.2 Tier 3).
// Rules this file enforces:
//  1. The prompt NEVER contains student identity (no name, id, username, class).
//  2. The AI is only asked for a bounded, on-topic explanation that does not reveal the answer.
//  3. If the AI fails or is slow, the breaker opens and callers fall back to static hints.
//  4. Scoring never waits for this module (it is called after the attempt is saved).
const db = require('../db');
const config = require('../config');
const itemFactory = require('../data/itemFactory');

const breaker = { state: 'closed', failures: 0, openedAt: 0, lastError: null };

function status() {
  if (breaker.state === 'open' && Date.now() - breaker.openedAt >= config.breaker.cooldownMs) breaker.state = 'half-open';
  return { mode: db.settings().aiMode, state: breaker.state, failures: breaker.failures, lastError: breaker.lastError };
}

function resetBreaker() { Object.assign(breaker, { state: 'closed', failures: 0, openedAt: 0, lastError: null }); }

function buildPrompt({ item, chosenText, taxonomy }) {
  return [
    'You are a Grade 8 Mathematics tutor. Topic: systems of linear equations in two variables.',
    `Problem: ${item.stem} ${(item.system || []).join(' ; ')}`.trim(),
    `A student chose: ${chosenText}`,
    `Likely error pattern: ${taxonomy.label} - ${taxonomy.description}`,
    'In at most 60 words, explain the likely reasoning error and give one checking tip.',
    'Do NOT reveal the final answer or the correct values. Stay strictly on this topic.',
    'Write in plain text only. Do NOT use Markdown (**bold**, *italics*) or LaTeX dollar signs ($...$).',
  ].join('\n');
}

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('AI timeout')), ms))]);

async function callGemini(prompt, { maxOutputTokens = 256, temperature = 0.2, responseMimeType, attachments = [] } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent?key=${config.gemini.key}`;
  const generationConfig = {
    maxOutputTokens,
    temperature,
    ...(responseMimeType ? { responseMimeType } : {}),
    ...(config.gemini.model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  const parts = [
    ...attachments
      .filter((a) => a && a.mimeType && a.data)
      .map((a) => ({ inlineData: { mimeType: a.mimeType, data: a.data } })),
    { text: prompt },
  ];
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }], generationConfig }),
  });
  if (!res.ok) {
    const errText = await res.text();
    console.error('Gemini API Error Details:', errText);
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty AI response');
  return text.trim();
}

async function callProvider(prompt, taxonomy) {
  const { aiMode } = db.settings();
  if (aiMode === 'outage') throw new Error('Simulated AI outage');

  if (aiMode === 'gemini' && config.gemini.key) {
    const raw = await callGemini(prompt, { maxOutputTokens: 256, temperature: 0.2 });
    return raw.replace(/\$([^$]+)\$/g, '$1').replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1');
  }

  await new Promise((r) => setTimeout(r, 250));
  return taxonomy.ai_mock;
}

async function explain({ item, chosenText, taxonomy }) {
  const s = status();
  if (s.state === 'open') return { ok: false, reason: 'circuit_open' };
  try {
    const text = await withTimeout(callProvider(buildPrompt({ item, chosenText, taxonomy }), taxonomy), config.aiTimeoutMs);
    breaker.failures = 0; breaker.state = 'closed'; breaker.lastError = null;
    return { ok: true, text };
  } catch (e) {
    breaker.failures += 1; breaker.lastError = e.message;
    if (breaker.state === 'half-open' || breaker.failures >= config.breaker.threshold) {
      breaker.state = 'open'; breaker.openedAt = Date.now();
    }
    return { ok: false, reason: e.message };
  }
}

async function enrichFlags(flagIds) {
  for (const id of flagIds) {
    const flag = db.flags.get(id);
    if (!flag) continue;
    const item = db.items.get(flag.item_id);
    const resp = db.responses.find((r) => r.attempt_id === flag.attempt_id && r.item_id === flag.item_id);
    const chosen = item?.options?.find((o) => o.id === resp?.selected_option_id);
    const chosenText = chosen?.text || resp?.text_answer || '(no answer)';
    const taxonomy = db.taxonomy.find((t) => t.code === flag.category);
    const r = await explain({ item, chosenText, taxonomy });
    db.flags.update(id, r.ok ? { ai_explanation: r.text, ai_status: 'ai' } : { ai_status: 'fallback' });
  }
}

function heuristicTag({ stem = '', optionText = '', correctText = '' }) {
  const opt = optionText.trim();
  const cor = correctText.trim();
  const pairRe = /^\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/;
  const om = opt.match(pairRe);
  const cm = cor.match(pairRe);
  if (om && cm) {
    if (om[1] === cm[2] && om[2] === cm[1] && om[1] !== om[2]) return 'ORDER_SWAP';
    if (Math.abs(Number(om[1])) === Math.abs(Number(cm[1])) && Math.abs(Number(om[2])) === Math.abs(Number(cm[2]))) return 'SIGN_TRANSPOSE';
    if (Number(om[1]) === 0 || Number(om[2]) === 0) return 'INTERCEPT_AS_SOLUTION';
    return 'ONE_EQ_ONLY';
  }
  if (/^[xy]\s*=\s*-?\d+$/i.test(opt) || /^-?\d+$/.test(opt)) return 'ONE_VAR_ONLY';
  if (/word|ticket|cost|age|price|total/i.test(stem)) return 'WP_REVERSED_RELATION';
  return 'SUBST_ERROR';
}

function buildTaggingPrompt({ stem, system = [], options = [], taxonomy = [] }) {
  const correct = options.find((o) => o.correct);
  const wrongLines = options
    .map((o, idx) => ({ idx, text: String(o.text || '').trim(), correct: !!o.correct }))
    .filter((o) => !o.correct && o.text)
    .map((o) => `  ${o.idx}: ${JSON.stringify(o.text)}`);
  const taxLines = taxonomy.map((t) => `  - ${t.code}: ${t.label} — ${t.description}`);
  return [
    'You are a Grade 8 Mathematics assessment designer (Systems of Linear Equations in Two Variables).',
    `Question: ${stem} ${(system || []).join(' ; ')}`.trim(),
    `Correct option: ${correct ? JSON.stringify(correct.text) : '(none)'}`,
    'Incorrect options (index: text):',
    ...wrongLines,
    'Allowed misconception codes:',
    ...taxLines,
    'For each incorrect option index above, choose the single best matching misconception code from the allowed list, or null if none applies.',
    'Return ONLY a JSON object mapping each option index string (e.g. "1") to its code string or null.',
  ].join('\n');
}

async function suggestMisconceptionTags({ stem = '', system = [], options = [] }) {
  const wrong = options
    .map((o, idx) => ({ idx, text: String(o?.text || '').trim(), correct: !!o?.correct }))
    .filter((o) => !o.correct && o.text);
  if (!wrong.length) return { ok: true, tags: options.map(() => null), source: 'none' };

  const { aiMode } = db.settings();
  if (aiMode === 'outage') return { ok: false, reason: 'Simulated AI outage' };

  const taxonomy = db.taxonomy.all();
  const validCodes = new Set(taxonomy.map((t) => t.code));

  let source = 'mock';
  if (aiMode === 'gemini' && config.gemini.key) {
    try {
      const prompt = buildTaggingPrompt({ stem, system, options, taxonomy });
      const raw = await withTimeout(
        callGemini(prompt, { maxOutputTokens: 256, temperature: 0.1, responseMimeType: 'application/json' }),
        config.aiTimeoutMs,
      );
      const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
      const tags = options.map((o, idx) => {
        if (o?.correct || !String(o?.text || '').trim()) return null;
        const code = parsed[String(idx)] ?? parsed[idx] ?? null;
        return typeof code === 'string' && validCodes.has(code) ? code : null;
      });
      return { ok: true, tags, source: 'gemini' };
    } catch {
      source = 'fallback';
    }
  }

  const correct = options.find((o) => o?.correct);
  const tags = options.map((o) => {
    if (o?.correct || !String(o?.text || '').trim()) return null;
    const code = heuristicTag({ stem, optionText: o.text, correctText: correct?.text || '' });
    return validCodes.has(code) ? code : null;
  });
  return { ok: true, tags, source };
}

function cleanPlainMath(s) {
  return String(s ?? '')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

function buildFallbackQuizItem({ comp, itemType }) {
  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const x = randInt(-3, 5);
  const y = randInt(-3, 5);
  let base;
  if (comp.method === 'graphing') {
    const m1 = randInt(1, 3);
    const m2 = -randInt(1, 2);
    base = itemFactory.graphingItem({ x, y, m1, b1: y - m1 * x, m2, b2: y - m2 * x });
  } else if (comp.method === 'substitution') {
    base = itemFactory.substitutionItem({ x, y, a: 1, b: randInt(1, 2), c: randInt(2, 3), d: -1 });
  } else if (comp.method === 'elimination') {
    base = itemFactory.eliminationItem({ x, y, a: randInt(1, 2), b: 1, c: 1, d: -1 });
  } else {
    base = itemFactory.wordProblemItem({ x, y, a: 1, b: 1, c: 2, d: 1 });
  }

  const correctOpt = base.options.find((o) => o.correct);
  if (itemType === 'fill_blank') {
    return {
      competency_id: comp.id,
      item_type: 'fill_blank',
      stem: `${base.stem.replace(/Which ordered pair.*$/i, 'Write the solution as an ordered pair (x, y).')}`,
      system: base.system,
      correct_answer: correctOpt.text,
      points: 1,
    };
  }
  if (itemType === 'true_false') {
    const isTrue = Math.random() >= 0.5;
    const shownPair = isTrue ? correctOpt.text : base.options.find((o) => !o.correct).text;
    const wrongCode = base.options.find((o) => !o.correct)?.code || 'ONE_EQ_ONLY';
    return {
      competency_id: comp.id,
      item_type: 'true_false',
      stem: `True or False: ${shownPair} is the solution to the system of linear equations.`,
      system: base.system,
      options: [
        { text: 'True', correct: isTrue, code: isTrue ? null : wrongCode },
        { text: 'False', correct: !isTrue, code: !isTrue ? null : 'SIGN_TRANSPOSE' },
      ],
      points: 1,
    };
  }
  return {
    competency_id: comp.id,
    item_type: 'multiple_choice',
    stem: base.stem,
    system: base.system,
    options: base.options,
    points: 1,
  };
}

function normalizeGeneratedItem(raw, { competencies, validCompIds, validTaxCodes, fallbackComp }) {
  const compId = validCompIds.has(raw?.competency_id) ? raw.competency_id : fallbackComp.id;
  const itemType = ['multiple_choice', 'true_false', 'fill_blank'].includes(raw?.item_type) ? raw.item_type : 'multiple_choice';
  const stem = cleanPlainMath(raw?.stem || '').slice(0, 400);
  if (stem.length < 5) return null;
  const system = Array.isArray(raw?.system)
    ? raw.system.map((s) => cleanPlainMath(s)).filter(Boolean).slice(0, 4)
    : [];

  if (itemType === 'fill_blank') {
    const ans = cleanPlainMath(raw?.correct_answer || '').slice(0, 120);
    if (!ans) return null;
    return { competency_id: compId, item_type: 'fill_blank', stem, system, correct_answer: ans, points: 1 };
  }

  if (itemType === 'true_false') {
    const opts = Array.isArray(raw?.options) ? raw.options : [];
    const trueOpt = opts.find((o) => String(o?.text || '').trim().toLowerCase() === 'true');
    const trueCorrect = trueOpt ? !!trueOpt.correct : true;
    return {
      competency_id: compId,
      item_type: 'true_false',
      stem,
      system,
      options: [
        { text: 'True', correct: trueCorrect, code: trueCorrect ? null : (validTaxCodes.has(trueOpt?.code) ? trueOpt.code : 'ONE_EQ_ONLY') },
        { text: 'False', correct: !trueCorrect, code: !trueCorrect ? null : 'SIGN_TRANSPOSE' },
      ],
      points: 1,
    };
  }

  const rawOpts = Array.isArray(raw?.options) ? raw.options : [];
  const seen = new Set();
  const opts = [];
  for (const o of rawOpts) {
    const text = cleanPlainMath(o?.text || '').slice(0, 120);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    opts.push({
      text,
      correct: !!o?.correct,
      code: validTaxCodes.has(o?.code) ? o.code : null,
    });
    if (opts.length >= 4) break;
  }
  if (opts.length < 3) return null;
  const correctIdx = opts.findIndex((o) => o.correct);
  if (correctIdx < 0) opts[0].correct = true;
  opts.forEach((o, idx) => {
    if (idx === (correctIdx < 0 ? 0 : correctIdx)) {
      o.correct = true;
      o.code = null;
    } else {
      o.correct = false;
    }
  });
  return { competency_id: compId, item_type: 'multiple_choice', stem, system, options: opts, points: 1 };
}

async function generateQuizItems({
  competency_id = '',
  count = 4,
  item_type = 'multiple_choice',
  topic_hint = '',
  source_text = '',
  attachments = [],
} = {}) {
  const { aiMode } = db.settings();
  if (aiMode === 'outage') return { ok: false, reason: 'Simulated AI outage' };

  const n = Math.max(1, Math.min(10, Number(count) || 4));
  const allComps = db.competencies.all();
  const selectedComp = competency_id ? allComps.find((c) => c.id === competency_id) : null;
  const targetComps = selectedComp ? [selectedComp] : allComps;
  const validCompIds = new Set(allComps.map((c) => c.id));
  const taxonomy = db.taxonomy.all();
  const validTaxCodes = new Set(taxonomy.map((t) => t.code));
  const typesCycle = item_type === 'mixed'
    ? ['multiple_choice', 'multiple_choice', 'true_false', 'fill_blank']
    : [(['multiple_choice', 'true_false', 'fill_blank'].includes(item_type) ? item_type : 'multiple_choice')];

  const safeAttachments = Array.isArray(attachments)
    ? attachments.filter((a) => a && typeof a.mimeType === 'string' && typeof a.data === 'string').slice(0, 2)
    : [];
  const safeSourceText = typeof source_text === 'string' ? source_text.trim().slice(0, 12000) : '';

  let items = [];
  let source = 'mock';

  if (aiMode === 'gemini' && config.gemini.key) {
    try {
      const prompt = [
        `Generate exactly ${n} Grade 8 Mathematics assessment items on Systems of Linear Equations in Two Variables.`,
        (safeSourceText || safeAttachments.length)
          ? 'Base the generated questions directly on the attached/provided reference material while keeping them aligned to the competencies below.'
          : '',
        `Requested item_type(s): ${typesCycle.join(', ')}.`,
        topic_hint ? `Teacher instructions: ${String(topic_hint).trim().slice(0, 200)}` : '',
        safeSourceText ? `Reference material:\n${safeSourceText}` : '',
        'Allowed competencies (use exact id):',
        ...targetComps.map((c) => `  - id: "${c.id}", code: "${c.code}", title: "${c.title}"`),
        'Allowed misconception codes for wrong options (use exact code or null):',
        ...taxonomy.map((t) => `  - "${t.code}": ${t.label} — ${t.description}`),
        'Rules:',
        '- Write all math in plain text (NO $...$ LaTeX delimiters, NO Markdown **bold**).',
        '- For multiple_choice: provide 4 distinct options, exactly 1 with correct: true and code: null, and 3 wrong options with a matching misconception code.',
        '- For true_false: provide 2 options ("True" and "False"), exactly 1 correct.',
        '- For fill_blank: provide correct_answer (e.g. "(4, 2)").',
        '- Ensure every system of equations is mathematically accurate and has the exact solution.',
        'Return ONLY a JSON array of objects with fields: competency_id, item_type, stem, system (array of equation strings), options (for MC/TF), correct_answer (for fill_blank).',
      ].filter(Boolean).join('\n');

      const raw = await withTimeout(
        callGemini(prompt, {
          maxOutputTokens: 2048,
          temperature: 0.4,
          responseMimeType: 'application/json',
          attachments: safeAttachments,
        }),
        Math.max(config.aiTimeoutMs, 25000),
      );
      const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
      if (Array.isArray(parsed)) {
        items = parsed
          .map((it, idx) => normalizeGeneratedItem(it, {
            competencies: allComps,
            validCompIds,
            validTaxCodes,
            fallbackComp: targetComps[idx % targetComps.length],
          }))
          .filter(Boolean)
          .slice(0, n);
        if (items.length > 0) source = 'gemini';
      }
    } catch {
      source = 'fallback';
    }
  }

  while (items.length < n) {
    const idx = items.length;
    const comp = targetComps[idx % targetComps.length];
    const t = typesCycle[idx % typesCycle.length];
    items.push(buildFallbackQuizItem({ comp, itemType: t }));
  }

  return { ok: true, items, source };
}

module.exports = { explain, enrichFlags, status, resetBreaker, buildPrompt, suggestMisconceptionTags, generateQuizItems };
