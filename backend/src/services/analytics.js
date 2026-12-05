// AnalyticsAggregationService + ComparativeAnalyticsService + HakeGainCalculator (SDD 2.2, 3.2).
const db = require('../db');
const { HttpError } = require('../http');
const { round2, getResponseText } = require('./scoring');
const { typeOf } = require('./answers');
const { itemsOf } = require('./assessment');
const { assertTeacherOwnsAttempt } = require('./review');
const { getClassCode, getJoinRequests } = require('./users');

/** Hake normalized gain <g> = (post% - pre%) / (100 - pre%). null when pre = 100 (undefined). */
function hakeGain(pre, post) {
  if (pre >= 100) return null;
  return Math.round(((post - pre) / (100 - pre)) * 1000) / 1000;
}
const gainCategory = (g) => (g === null ? 'n/a' : g >= 0.7 ? 'high' : g >= 0.3 ? 'medium' : 'low');

function ownClass(teacher, classId) {
  const cls = db.classes.get(classId);
  if (!cls || cls.teacher_id !== teacher.id) throw new HttpError(403, 'You can only view classes assigned to you.');
  return cls;
}
function classAssessment(cls, assessmentId) {
  const a = db.assessments.get(assessmentId);
  if (!a || a.class_id !== cls.id) throw new HttpError(404, 'Assessment not found for this class.');
  return a;
}
const roster = (classId) => db.enrollments.filter((e) => e.class_id === classId).map((e) => db.users.get(e.student_id)).filter(Boolean);
const evaluatedAttempt = (assessmentId, studentId) =>
  db.attempts.find((t) => t.assessment_id === assessmentId && t.student_id === studentId && t.status === 'evaluated');

function competencyPcts(attempt) {
  const items = itemsOf(attempt.assessment_id);
  const resp = db.responses.filter((r) => r.attempt_id === attempt.id);
  const out = {};
  for (const c of db.competencies.all()) {
    const its = items.filter((i) => i.competency_id === c.id);
    if (!its.length) continue;
    const earned = its.reduce((s, i) => s + (resp.find((r) => r.item_id === i.id)?.points_awarded || 0), 0);
    out[c.id] = Math.round((earned / its.reduce((s, i) => s + i.points, 0)) * 100);
  }
  return out;
}
const activeFlags = (attemptId) => db.flags.filter((f) => f.attempt_id === attemptId && f.status !== 'overridden');

function teacherClasses(teacher) {
  const reqs = getJoinRequests();
  return db.classes.filter((c) => c.teacher_id === teacher.id).map((c) => ({
    id: c.id, name: c.name, school_year: c.school_year, student_count: roster(c.id).length,
    join_code: getClassCode(c.id),
    pending_requests: reqs.filter((r) => r.class_id === c.id && r.status === 'pending').length,
    assessments: db.assessments.filter((a) => a.class_id === c.id && a.is_published)
      .map((a) => ({ id: a.id, title: a.title, type: a.type, is_open: a.is_open })),
  }));
}

function classResults(teacher, classId, assessmentId) {
  const cls = ownClass(teacher, classId);
  const assessment = classAssessment(cls, assessmentId);
  const students = roster(cls.id);
  const attempts = students.map((s) => ({ s, t: evaluatedAttempt(assessment.id, s.id) }));
  const done = attempts.filter((x) => x.t);
  const competencies = db.competencies.all().filter((c) => itemsOf(assessment.id).some((i) => i.competency_id === c.id));

  if (!done.length) // UC-2.2 E1
    return { empty: true, message: 'No student has completed this assessment yet.', assessment: { id: assessment.id, title: assessment.title }, competencies: competencies.map((c) => ({ id: c.id, short: c.short })) };

  const perAttempt = new Map(done.map((x) => [x.t.id, competencyPcts(x.t)]));
  const compStats = competencies.map((c) => {
    const vals = done.map((x) => perAttempt.get(x.t.id)[c.id]);
    const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    return { id: c.id, short: c.short, title: c.title, avg, threshold: c.mastery_threshold * 100, below: avg < c.mastery_threshold * 100, mastered_count: vals.filter((v) => v >= c.mastery_threshold * 100).length };
  });

  const misconceptionCounts = {};
  done.forEach((x) => activeFlags(x.t.id).forEach((f) => (misconceptionCounts[f.category] = (misconceptionCounts[f.category] || 0) + 1)));

  return {
    empty: false,
    assessment: { id: assessment.id, title: assessment.title, type: assessment.type },
    summary: {
      enrolled: students.length, completed: done.length,
      average: round2(done.reduce((s, x) => s + x.t.percentage, 0) / done.length),
      open_flags: done.reduce((s, x) => s + db.flags.filter((f) => f.attempt_id === x.t.id && f.status === 'advisory').length, 0),
    },
    competencies: compStats,
    least_learned: [...compStats].sort((a, b) => a.avg - b.avg).slice(0, 2).filter((c) => c.below),
    top_misconceptions: Object.entries(misconceptionCounts).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([code, count]) => ({ code, label: db.taxonomy.find((t) => t.code === code).label, count })),
    students: attempts.map(({ s, t }) => ({
      id: s.id, name: s.full_name, status: t ? 'completed' : 'not_started',
      percentage: t ? t.percentage : null, competencies: t ? perAttempt.get(t.id) : null,
      open_flags: t ? db.flags.filter((f) => f.attempt_id === t.id && f.status === 'advisory').length : 0,
      total_flags: t ? activeFlags(t.id).length : 0,
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function studentDetail(teacher, classId, studentId, assessmentId) {
  const cls = ownClass(teacher, classId);
  const assessment = classAssessment(cls, assessmentId);
  const student = roster(cls.id).find((s) => s.id === studentId);
  if (!student) throw new HttpError(404, 'Student not found in this class.');
  const attempt = evaluatedAttempt(assessment.id, studentId);
  if (!attempt) throw new HttpError(404, 'This student has not completed the assessment.');
  assertTeacherOwnsAttempt(teacher, attempt.id);

  const items = itemsOf(assessment.id);
  const responses = db.responses.filter((r) => r.attempt_id === attempt.id);
  const pcts = competencyPcts(attempt);
  const flags = db.flags.filter((f) => f.attempt_id === attempt.id).map((f) => {
    const item = items.find((i) => i.id === f.item_id);
    const resp = responses.find((r) => r.item_id === f.item_id);
    const tax = db.taxonomy.find((t) => t.code === f.category);
    const fill = typeOf(item) === 'fill_blank';
    const chosenOpt = !fill && resp?.selected_option_id ? item.options.find((o) => o.id === resp.selected_option_id) : null;
    const correctOpt = (item.options || []).find((o) => o.correct);
    return {
      id: f.id, category: f.category, label: tax.label, confidence: f.confidence, evidence_count: f.evidence_count,
      status: f.status, ai_status: f.ai_status, ai_explanation: f.ai_explanation, teacher_notes: f.teacher_notes,
      item: { position: item.position, stem: item.stem, system: item.system },
      chosen: fill ? (resp?.answer_text ?? getResponseText(resp) ?? '') : (chosenOpt ? chosenOpt.text : ''),
      correct_answer: fill ? (correctOpt ? correctOpt.text : item.correct_answer || '') : (correctOpt ? correctOpt.text : ''),
    };
  }).sort((a, b) => a.item.position - b.item.position);

  const review = items.map((item) => {
    const resp = responses.find((r) => r.item_id === item.id);
    const isBlank = typeOf(item) === 'fill_blank';
    const chosenOpt = !isBlank && resp?.selected_option_id ? item.options.find((o) => o.id === resp.selected_option_id) : null;
    const chosen = isBlank ? (resp?.answer_text ?? getResponseText(resp)) : (chosenOpt ? chosenOpt.text : null);
    const correctOptions = (item.options || []).filter((o) => o.correct).map((o) => o.text);
    const correct_answer = isBlank ? (correctOptions[0] || item.correct_answer || '') : (correctOptions[0] || '');
    const unanswered = !chosen;
    return {
      item_id: item.id,
      position: item.position,
      stem: item.stem,
      system: item.system,
      item_type: typeOf(item),
      type: typeOf(item),
      chosen,
      correct_answer,
      is_correct: !!resp?.is_correct,
      unanswered,
      points: item.points,
      points_awarded: resp?.points_awarded || 0,
    };
  });
  // Every question, including the ones left blank (flags only exist for wrong answers that were picked).
  const questions = items.map((item) => {
    const resp = responses.find((r) => r.item_id === item.id);
    const fill = typeOf(item) === 'fill_blank';
    const option = !fill && resp?.selected_option_id
      ? (item.options || []).find((o) => o.id === resp.selected_option_id)
      : null;
    const picked = fill ? (resp?.answer_text ?? getResponseText(resp) ?? null) : (option?.text ?? null);
    const correctAnswers = (item.options || []).filter((o) => o.correct).map((o) => o.text);
    const status = picked === null ? 'unanswered' : resp?.is_correct ? 'correct' : 'wrong';
    const flag = db.flags.find((f) => f.attempt_id === attempt.id && f.item_id === item.id);
    return {
      item_id: item.id, position: item.position, type: typeOf(item), item_type: typeOf(item), stem: item.stem, system: item.system,
      status, chosen: picked, correct_answer: correctAnswers[0] || item.correct_answer || '', points: item.points || 1,
      flag_label: flag ? (db.taxonomy.find((t) => t.code === flag.category) || {}).label || null : null,
    };
  });
  const summary = {
    correct: questions.filter((q) => q.status === 'correct').length,
    wrong: questions.filter((q) => q.status === 'wrong').length,
    unanswered: questions.filter((q) => q.status === 'unanswered').length,
  };

  return {
    student: { id: student.id, name: student.full_name },
    questions, summary,
    attempt: { id: attempt.id, percentage: attempt.percentage, raw_score: attempt.raw_score, total_possible: attempt.total_possible, submitted_at: attempt.submitted_at },
    competencies: db.competencies.all().filter((c) => pcts[c.id] !== undefined).map((c) => ({ id: c.id, short: c.short, pct: pcts[c.id], mastered: pcts[c.id] >= c.mastery_threshold * 100 })),
    flags,
    review,
    recommendations: db.recommendations.filter((r) => r.attempt_id === attempt.id).map((r) => ({ id: r.id, status: r.status, text: r.text, edited_text: r.edited_text, competency: db.competencies.get(r.competency_id).short })),
    history: db.reviews.filter((r) => flags.some((f) => f.id === r.target_id) || db.recommendations.filter((x) => x.attempt_id === attempt.id).some((x) => x.id === r.target_id))
      .map((r) => ({ action: r.action, notes: r.notes, created_at: r.created_at, target_type: r.target_type })),
  };
}

/** Pre-test vs post-test (UC-2.2 A1 + SDD 3.2). Only students with BOTH attempts are compared. */
function compare(teacher, classId, preId, postId) {
  const cls = ownClass(teacher, classId);
  const pre = classAssessment(cls, preId), post = classAssessment(cls, postId);
  if (pre.id === post.id) throw new HttpError(400, 'Choose two different assessments.');
  const students = roster(cls.id);
  const rows = [];
  let missing = 0;
  for (const s of students) {
    const a = evaluatedAttempt(pre.id, s.id), b = evaluatedAttempt(post.id, s.id);
    if (!a || !b) { missing++; continue; }
    const g = hakeGain(a.percentage, b.percentage);
    rows.push({ student_id: s.id, name: s.full_name, pre: a.percentage, post: b.percentage, gain: g, category: gainCategory(g), pre_attempt: a.id, post_attempt: b.id });
  }
  if (!rows.length) return { empty: true, message: 'No student has completed both assessments yet.' };
  rows.sort((x, y) => x.name.localeCompare(y.name));

  const avg = (k) => round2(rows.reduce((s, r) => s + r[k], 0) / rows.length);
  const preAvg = avg('pre'), postAvg = avg('post');
  const classGain = hakeGain(preAvg, postAvg);

  const competencies = db.competencies.all().filter((c) => itemsOf(pre.id).some((i) => i.competency_id === c.id)).map((c) => {
    const mean = (key) => Math.round(rows.reduce((s, r) => s + competencyPcts(db.attempts.get(r[key]))[c.id], 0) / rows.length);
    const p = mean('pre_attempt'), q = mean('post_attempt');
    return { id: c.id, short: c.short, pre: p, post: q, delta: q - p };
  });

  const countByTag = (key) => {
    const out = {};
    rows.forEach((r) => activeFlags(r[key]).forEach((f) => (out[f.category] = (out[f.category] || 0) + 1)));
    return out;
  };
  const preTags = countByTag('pre_attempt'), postTags = countByTag('post_attempt');
  const misconceptions = db.taxonomy.all().filter((t) => preTags[t.code] || postTags[t.code]).map((t) => {
    const a = preTags[t.code] || 0, b = postTags[t.code] || 0;
    return { code: t.code, label: t.label, pre: a, post: b, reduction_pct: a ? Math.round(((a - b) / a) * 100) : null };
  }).sort((x, y) => y.pre - x.pre);

  const dist = { high: 0, medium: 0, low: 0, 'n/a': 0 };
  rows.forEach((r) => dist[r.category]++);

  return {
    empty: false,
    pre: { id: pre.id, title: pre.title }, post: { id: post.id, title: post.title },
    summary: { paired: rows.length, not_paired: missing, pre_avg: preAvg, post_avg: postAvg, class_gain: classGain, class_category: gainCategory(classGain) },
    distribution: dist, students: rows, competencies, misconceptions,
  };
}

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // block spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function exportCsv(teacher, classId, preId, postId) {
  const c = compare(teacher, classId, preId, postId);
  if (c.empty) throw new HttpError(404, c.message);
  const lines = [['Student', 'Pre-test %', 'Post-test %', 'Hake gain <g>', 'Category']];
  c.students.forEach((r) => lines.push([r.name, r.pre, r.post, r.gain === null ? 'n/a' : r.gain, r.category]));
  lines.push([]);
  lines.push(['Class average', c.summary.pre_avg, c.summary.post_avg, c.summary.class_gain === null ? 'n/a' : c.summary.class_gain, c.summary.class_category]);
  return lines.map((l) => l.map(csvCell).join(',')).join('\n');
}

module.exports = { teacherClasses, classResults, studentDetail, compare, exportCsv, hakeGain, gainCategory, competencyPcts };
