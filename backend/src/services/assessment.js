// Student side of UC-2.1 Take Assessment (SDD 2.1).
// Order inside submit(): score -> save -> diagnose -> recommend -> RESPOND -> (async) AI enrichment.
// The student's result never depends on the AI service (SRS Reliability).
const db = require('../db');
const config = require('../config');
const audit = require('./audit');
const ai = require('./ai');
const { HttpError } = require('../http');
const { scoreAttempt, getResponseText, isFillBlankItem, getFillBlankAnswer } = require('./scoring');
const { diagnose } = require('./diagnostic');
const recommendations = require('./recommendations');
const { getAssessmentShowResults, unpackItem } = require('./content');

const itemsOf = (assessmentId) => db.items.filter((i) => i.assessment_id === assessmentId).sort((a, b) => a.position - b.position).map(unpackItem);
const classesOf = (studentId) => db.enrollments.filter((x) => x.student_id === studentId).map((x) => x.class_id);
const classOf = (studentId) => classesOf(studentId)[0] || null;

function listForStudent(student, filterClassId) {
  const classIds = new Set(classesOf(student.id));
  return db.assessments.filter((a) => 
    classIds.has(a.class_id) && 
    a.is_published && 
    (!filterClassId || a.class_id === filterClassId)
  ).map((a) => {
    const attempt = db.attempts.find((t) => t.assessment_id === a.id && t.student_id === student.id);
    const showResults = getAssessmentShowResults(a.id);
    const cls = db.classes.get(a.class_id);
    return {
      id: a.id, title: a.title, type: a.type, description: a.description, is_open: a.is_open,
      show_results: showResults,
      class_id: a.class_id,
      class_name: cls ? cls.name : '',
      item_count: itemsOf(a.id).length,
      attempt: attempt ? {
        id: attempt.id, status: attempt.status,
        percentage: showResults ? attempt.percentage : null,
        submitted_at: attempt.submitted_at,
      } : null,
    };
  });
}

/** Questions go to the browser WITHOUT correct flags or misconception tags. */
function start(student, assessmentId) {
  const a = db.assessments.get(assessmentId);
  if (!a || !classesOf(student.id).includes(a.class_id) || !a.is_published)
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
      id: i.id, position: i.position, type: i.item_type || 'multiple_choice', item_type: i.item_type || 'multiple_choice', stem: i.stem, system: i.system,
      competency_method: db.competencies.get(i.competency_id)?.method || null,
      options: isFillBlankItem(i) ? [] : (i.options || []).map((o) => ({ id: o.id, text: o.text })),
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
    if (isFillBlankItem(item)) {
      if (typeof val === 'string' && val.trim()) clean[iid] = val.trim().slice(0, 120);
    } else if (item.options.some((o) => o.id === val)) {
      clean[iid] = val;
    }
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
  if (!getAssessmentShowResults(a.id)) {
    return {
      results_hidden: true,
      message: 'Your assessment has been submitted. Results are currently hidden by your teacher.',
      attempt: { id: attempt.id, status: attempt.status, submitted_at: attempt.submitted_at },
      assessment: { id: a.id, title: a.title, type: a.type },
    };
  }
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
    const isBlank = isFillBlankItem(i);
    const chosenOpt = !isBlank ? i.options.find((o) => o.id === r?.selected_option_id) : null;
    const chosenText = isBlank ? getResponseText(r) : (chosenOpt ? chosenOpt.text : null);
    const correctText = isBlank ? getFillBlankAnswer(i) : i.options.find((o) => o.correct).text;
    const flag = flags.find((f) => f.item_id === i.id);
    const tax = flag && db.taxonomy.find((t) => t.code === flag.category);
    const visible = flag && flag.status !== 'overridden';           // teacher override hides the flag from the student
    return {
      item_id: i.id, position: i.position, type: i.item_type || 'multiple_choice', item_type: i.item_type || 'multiple_choice', stem: i.stem, system: i.system,
      competency_method: db.competencies.get(i.competency_id)?.method || null,
      chosen: chosenText, correct_answer: correctText, is_correct: !!r?.is_correct,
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
  const resList = attempts.map((t) => ({ t, res: resultFor(student, t.id) }));
  const history = resList.filter((x) => !x.res.results_hidden).map(({ t, res }) => ({ id: t.id, title: res.assessment.title, percentage: t.percentage, submitted_at: t.submitted_at }));
  const visibleLatest = [...resList].reverse().find((x) => !x.res.results_hidden);
  const latestRes = visibleLatest ? visibleLatest.res : null;
  const approved = resList.filter((x) => !x.res.results_hidden).flatMap((x) => x.res.recommendations || []);
  return { history, latest: latestRes && { title: latestRes.assessment.title, competencies: latestRes.competencies }, recommendations: approved.slice(-8) };
}

module.exports = { listForStudent, start, submit, resultFor, profile, finalize, itemsOf, classOf };
