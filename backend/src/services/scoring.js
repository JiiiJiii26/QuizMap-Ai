// ScoringEngineService (SDD 2.1): DETERMINISTIC. No network, no AI. Always works.
const { typeOf, matchTyped } = require('./answers');
const round2 = (n) => Math.round(n * 100) / 100;
const normalizeAnswer = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/−/g, '-');
const FIB_PREFIX = '__fib__:';
const getResponseText = (r) => (r?.selected_option_id?.startsWith(FIB_PREFIX) ? r.selected_option_id.slice(FIB_PREFIX.length) : null);
const isFillBlankItem = (item) => item?.item_type === 'fill_blank' || (Array.isArray(item?.options) && item.options.length === 1 && item.options[0]?.id === '__fib__');
const getFillBlankAnswer = (item) => (item?.correct_answer ?? item?.options?.[0]?.text ?? '');

/** answers: { [itemId]: optionId | text } . Unanswered items score 0 and never create a misconception flag. */
function scoreAttempt(items, answers) {
  const responses = [];
  const competencies = {};
  let raw = 0, total = 0;
  for (const item of items) {
    let correct = false;
    let selectedOptionId = null;

    if (isFillBlankItem(item)) {
      const txt = typeof answers[item.id] === 'string' ? answers[item.id].trim() : '';
      selectedOptionId = txt ? FIB_PREFIX + txt : null;
      correct = !!txt && normalizeAnswer(txt) === normalizeAnswer(getFillBlankAnswer(item));
    } else {
      const chosen = item.options.find((o) => o.id === answers[item.id]);
      selectedOptionId = chosen ? chosen.id : null;
      correct = !!chosen && chosen.correct;
    }

    const pts = correct ? item.points : 0;
    raw += pts; total += item.points;
    const c = (competencies[item.competency_id] ||= { earned: 0, possible: 0 });
    c.earned += pts; c.possible += item.points;
    responses.push({ item_id: item.id, selected_option_id: selectedOptionId, is_correct: correct, points_awarded: pts });
  }
  for (const c of Object.values(competencies)) c.pct = round2((c.earned / c.possible) * 100);
  return { responses, raw_score: raw, total_possible: total, percentage: total ? round2((raw / total) * 100) : 0, competencies };
}

module.exports = { scoreAttempt, round2, normalizeAnswer, getResponseText, isFillBlankItem, getFillBlankAnswer };
