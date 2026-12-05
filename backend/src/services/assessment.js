// Student side of UC-2.1 Take Assessment (SDD 2.1).
// Order inside submit(): score -> save -> diagnose -> recommend -> RESPOND -> (async) AI enrichment.
// The student's result never depends on the AI service (SRS Reliability).
const db = require('../db');
const config = require('../config');
const audit = require('./audit');
const ai = require('./ai');
const { HttpError } = require('../http');
const { scoreAttempt } = require('./scoring');
const { diagnose } = require('./diagnostic');
const { typeOf } = require('./answers');
const recommendations = require('./recommendations');

const itemsOf = (assessmentId) => db.items.filter((i) => i.assessment_id === assessmentId).sort((a, b) => a.position - b.position);
const classOf = (studentId) => {
  const e = db.enrollments.find((x) => x.student_id === studentId);
  return e ? e.class_id : null;
};

function listForStudent(student) {
  const classId = classOf(student.id);
  return db.assessments.filter((a) => a.class_id === classId && a.is_published).map((a) => {
    const attempt = db.attempts.find((t) => t.assessment_id === a.id && t.student_id === student.id);
    return {
      id: a.id, title: a.title, type: a.type, description: a.description, is_open: a.is_open,
      item_count: itemsOf(a.id).length,
      attempt: attempt ? { id: attempt.id, status: attempt.status, percentage: attempt.percentage, submitted_at: attempt.submitted_at } : null,
    };
  });
}

/** Questions go to the browser WITHOUT correct flags or misconception tags. */
function start(student, assessmentId) {
  const a = db.assessments.get(assessmentId);
  if (!a || a.class_id !== classOf(student.id) || !a.is_published)
    throw new HttpError(404, 'This assessment is closed or not assigned to you.'); // UC-2.1 E3
  if (!a.is_open) throw new HttpError(409, 'This assessment is closed or not assigned to you.');
  const items = itemsOf(a.id);
  if (!items.length) throw new HttpError(409, 'This assessment does not have any questions yet.');
  let attempt = db.attempts.find((t) => t.assessment_id === a.id && t.student_id === student.id);
  if (attempt && attempt.status !== 'in_progress') throw new HttpError(409, 'You have already submitted this assessment.');
  if (!attempt) {
    attempt = db.attempts.insert({
      assessment_id: a.id, student_id: student.id, raw_score: 0, total_possible: 0, percentage: 0,
      status: 'in_progress', started_at: new Date().toISOString(), submitted_at: null,
    });
    audit.log('attempt_started', { userId: student.id, targetId: attempt.id });
  }
  return {
    attempt_id: attempt.id, started_at: attempt.started_at,
    assessment: { id: a.id, title: a.title, type: a.type, instructions: a.instructions },
    items: items.map((i) => ({
      id: i.id, position: i.position, stem: i.stem, system: i.system, type: typeOf(i),
      // fill-in-the-blank: never send the accepted answers to the browser
      options: typeOf(i) === 'fill_blank' ? [] : i.options.map((o) => ({ id: o.id, text: o.text })),
    })),
  };
}

/** Shared by the live submit route and the seeder. */
function finalize(attempt, answers, { submittedAt } = {}) {
  const items = itemsOf(attempt.assessment_id);
  const result = scoreAttempt(items, answers);
  for (const r of result.responses) db.responses.insert({ attempt_id: attempt.id, ...r });
  db.attempts.update(attempt.id, {
    raw_score: result.raw_score, total_possible: result.total_possible, percentage: result.percentage,
    status: 'submitted', submitted_at: submittedAt || new Date().toISOString(),
  });

  const flagIds = diagnose(items, result.responses).map((f) => {
    const t = db.taxonomy.find((x) => x.code === f.category);
    return db.flags.insert({
      attempt_id: attempt.id, item_id: f.item_id, category: f.category,
      evidence_count: f.evidence_count, confidence: f.confidence,
      ai_explanation: t.hint,          // static fallback text; replaced if the AI answers
      ai_status: 'pending',            // pending | ai | fallback
      status: 'advisory',              // advisory | confirmed | overridden  (Human-in-the-Loop)
      teacher_notes: null,
    }).id;
  });
  recommendations.generate(attempt, result.competencies);
  db.attempts.update(attempt.id, { status: 'evaluated' });
  audit.log('attempt_submitted', { userId: attempt.student_id, targetId: attempt.id, details: { pct: result.percentage, flags: flagIds.length } });
  return { result, flagIds };
}

function submit(student, attemptId, answers) {
  const attempt = db.attempts.get(attemptId);
  if (!attempt || attempt.student_id !== student.id) throw new HttpError(404, 'Attempt not found.');
  if (attempt.status !== 'in_progress') return resultFor(student, attemptId); // idempotent retry (UC-2.1 E2)
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new HttpError(400, 'answers must be an object.');
  const items = itemsOf(attempt.assessment_id);
  const clean = {};
  for (const [iid, val] of Object.entries(answers)) {
    const item = items.find((i) => i.id === iid);
    if (!item) continue;
    if (typeOf(item) === 'fill_blank') {
      if (typeof val === 'string' && val.trim()) clean[iid] = val.trim().slice(0, 100);
    } else if (item.options.some((o) => o.id === val)) clean[iid] = val;
  }
  const { flagIds } = finalize(attempt, clean);
  ai.enrichFlags(flagIds).catch(() => {}); // fire and forget: never blocks the student
  return resultFor(student, attemptId);
}

function resultFor(student, attemptId) {
  const attempt = db.attempts.get(attemptId);
  if (!attempt || attempt.student_id !== student.id) throw new HttpError(404, 'Attempt not found.');
  if (attempt.status === 'in_progress') throw new HttpError(409, 'This attempt is not submitted yet.');
  const a = db.assessments.get(attempt.assessment_id);
  const items = itemsOf(a.id);
  const flags = db.flags.filter((f) => f.attempt_id === attemptId);
  const responses = db.responses.filter((r) => r.attempt_id === attemptId);

  const competencies = db.competencies.all().map((c) => {
    const its = items.filter((i) => i.competency_id === c.id);
    if (!its.length) return null;
    const earned = its.reduce((s, i) => s + (responses.find((r) => r.item_id === i.id)?.points_awarded || 0), 0);
    const possible = its.reduce((s, i) => s + i.points, 0);
    const pct = Math.round((earned / possible) * 100);
    return { id: c.id, title: c.title, short: c.short, pct, mastered: pct >= c.mastery_threshold * 100 };
  }).filter(Boolean);

  const review = items.map((i) => {
    const r = responses.find((x) => x.item_id === i.id);
    const fill = typeOf(i) === 'fill_blank';
    const chosen = fill ? (r?.answer_text ? { text: r.answer_text } : null) : i.options.find((o) => o.id === r?.selected_option_id);
    const flag = flags.find((f) => f.item_id === i.id);
    const tax = flag && db.taxonomy.find((t) => t.code === flag.category);
    const visible = flag && flag.status !== 'overridden';           // teacher override hides the flag from the student
    return {
      item_id: i.id, position: i.position, stem: i.stem, system: i.system, type: typeOf(i),
      chosen: chosen ? chosen.text : null, correct_answer: i.options.find((o) => o.correct).text, accepted_answers: fill ? i.options.filter((o) => o.correct).map((o) => o.text) : undefined, is_correct: !!r?.is_correct,
      hint: !r?.is_correct ? (tax ? tax.hint : 'Check your work by substituting your answer into the equations.') : null,
      ai_explanation: visible && flag.ai_status === 'ai' ? flag.ai_explanation : null,
      confirmed_misconception: flag && flag.status === 'confirmed' ? tax.label : null,
    };
  });

  const approved = db.recommendations.filter((r) => r.attempt_id === attemptId && r.status !== 'draft')
    .map((r) => ({ id: r.id, text: r.edited_text || r.text, competency: db.competencies.get(r.competency_id).short }));

  return {
    attempt: { id: attempt.id, status: attempt.status, percentage: attempt.percentage, raw_score: attempt.raw_score, total_possible: attempt.total_possible, submitted_at: attempt.submitted_at },
    assessment: { id: a.id, title: a.title, type: a.type },
    competencies, review,
    recommendations: approved,
    pending_recommendations: db.recommendations.filter((r) => r.attempt_id === attemptId && r.status === 'draft').length,
    ai: {
      pending: flags.some((f) => f.ai_status === 'pending'),
      unavailable: flags.some((f) => f.ai_status === 'fallback'),
      notice: 'AI-generated explanations are temporarily not available. Showing standard feedback.',
    },
  };
}

/** Student learning profile: latest mastery per competency + teacher-approved practice. */
function profile(student) {
  const attempts = db.attempts.filter((t) => t.student_id === student.id && t.status === 'evaluated')
    .sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at));
  const history = attempts.map((t) => ({ id: t.id, title: db.assessments.get(t.assessment_id).title, percentage: t.percentage, submitted_at: t.submitted_at }));
  const latest = attempts[attempts.length - 1];
  const res = latest ? resultFor(student, latest.id) : null;
  const approved = attempts.flatMap((t) => resultFor(student, t.id).recommendations);
  return { history, latest: res && { title: res.assessment.title, competencies: res.competencies }, recommendations: approved.slice(-8) };
}

module.exports = { listForStudent, start, submit, resultFor, profile, finalize, itemsOf, classOf };
