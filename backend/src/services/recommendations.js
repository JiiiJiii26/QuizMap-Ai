// Rule-based practice recommendations. They start as 'draft' and only reach the student
// after a teacher approves (or edits) them: the Human-in-the-Loop invariant of the SDD.
const db = require('../db');
const competencyData = require('../data/competencies');

function generate(attempt, competencyStats) {
  for (const [competencyId, stat] of Object.entries(competencyStats)) {
    const c = db.competencies.get(competencyId);
    if (stat.pct >= c.mastery_threshold * 100) continue; // mastered: nothing to recommend
    const template = competencyData.find((x) => x.code === c.code);
    db.recommendations.insert({
      attempt_id: attempt.id, student_id: attempt.student_id, competency_id: competencyId,
      text: `${template.practice} (Your score on this skill: ${stat.pct}%.)`,
      edited_text: null, status: 'draft', // draft | approved | edited
    });
  }
}

module.exports = { generate };
