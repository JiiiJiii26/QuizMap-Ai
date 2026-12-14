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

async function callGemini(prompt, { maxOutputTokens = 256, temperature = 0.2, responseMimeType } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent?key=${config.gemini.key}`;
  const generationConfig = {
    maxOutputTokens,
    temperature,
    ...(responseMimeType ? { responseMimeType } : {}),
    ...(config.gemini.model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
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

module.exports = { explain, enrichFlags, status, resetBreaker, buildPrompt, suggestMisconceptionTags };
