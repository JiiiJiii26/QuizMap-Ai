// DiagnosticRuleEngine (SDD 2.1): maps the distractor a student picked to a taxonomy tag.
// Pure function (easy to unit test). Rules are teacher-validated, NOT AI.
//
// SRS constraint: "one wrong answer alone does not prove a misconception".
// So every flag carries evidence_count (how many times the SAME tag showed up in this attempt)
// and confidence: 'single' (1 occurrence, weak) or 'pattern' (2+ occurrences). All flags are advisory.
function diagnose(items, responses) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const hits = [];
  for (const r of responses) {
    if (r.is_correct || !r.selected_option_id || r.selected_option_id.startsWith('__fib__:')) continue;
    const opt = byId.get(r.item_id).options.find((o) => o.id === r.selected_option_id);
    if (opt && opt.misconception_code) hits.push({ item_id: r.item_id, category: opt.misconception_code });
  }
  const counts = {};
  hits.forEach((h) => (counts[h.category] = (counts[h.category] || 0) + 1));
  return hits.map((h) => ({
    ...h,
    evidence_count: counts[h.category],
    confidence: counts[h.category] >= 2 ? 'pattern' : 'single',
  }));
}

module.exports = { diagnose };
