// AIFeedbackAdapter + Circuit Breaker (SDD 2.2 Tier 3).
// Rules this file enforces:
//  1. The prompt NEVER contains student identity (no name, id, username, class).
//  2. The AI is only asked for a bounded, on-topic explanation that does not reveal the answer.
//  3. If the AI fails or is slow, the breaker opens and callers fall back to static hints.
//  4. Scoring never waits for this module (it is called after the attempt is saved).
const db = require('../db');
const config = require('../config');

const breaker = { state: 'closed', failures: 0, openedAt: 0, lastError: null };

function status() {
  if (breaker.state === 'open' && Date.now() - breaker.openedAt >= config.breaker.cooldownMs) breaker.state = 'half-open';
  return { mode: db.settings().aiMode, state: breaker.state, failures: breaker.failures, lastError: breaker.lastError };
}

function resetBreaker() { Object.assign(breaker, { state: 'closed', failures: 0, openedAt: 0, lastError: null }); }

function buildPrompt({ item, chosenText, taxonomy }) {
  // Only item content + the chosen option text + the error pattern. Nothing about the student.
  return [
    'You are a Grade 8 Mathematics tutor. Topic: systems of linear equations in two variables.',
    `Problem: ${item.stem} ${item.system.join(' ; ')}`.trim(),
    `A student chose: ${chosenText}`,
    `Likely error pattern: ${taxonomy.label} - ${taxonomy.description}`,
    'In at most 60 words, explain the likely reasoning error and give one checking tip.',
    'Do NOT reveal the final answer. Stay strictly on this topic.',
  ].join('\n');
}

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('AI timeout')), ms))]);

async function callProvider(prompt, taxonomy) {
  const { aiMode } = db.settings();
  if (aiMode === 'outage') throw new Error('Simulated AI outage');
  if (aiMode === 'gemini' && config.gemini.key) {
    // Real call (needs GEMINI_API_KEY + network). Not exercised by the offline demo.
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 160, temperature: 0.2 } }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Empty AI response');
    return text.trim();
  }
  await new Promise((r) => setTimeout(r, 250)); // pretend network latency
  return taxonomy.ai_mock;
}

/** Returns { ok:true, text } or { ok:false, reason }. Never throws. */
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

/** Fill in AI explanations after the attempt is already saved and scored. */
async function enrichFlags(flagIds) {
  for (const id of flagIds) {
    const flag = db.flags.get(id);
    if (!flag) continue;
    const item = db.items.get(flag.item_id);
    const resp = db.responses.find((r) => r.attempt_id === flag.attempt_id && r.item_id === flag.item_id);
    const chosen = item.options.find((o) => o.id === resp.selected_option_id);
    const taxonomy = db.taxonomy.find((t) => t.code === flag.category);
    const r = await explain({ item, chosenText: chosen.text, taxonomy });
    db.flags.update(id, r.ok ? { ai_explanation: r.text, ai_status: 'ai' } : { ai_status: 'fallback' });
  }
}

module.exports = { explain, enrichFlags, status, resetBreaker, buildPrompt };
