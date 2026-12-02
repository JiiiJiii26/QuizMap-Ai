// TeacherReviewService (SDD 2.2): confirm / override / correct AI flags, approve recommendations.
// Every decision appends an immutable teacher_reviews row (no update/delete API exists for it).
const db = require('../db');
const audit = require('./audit');
const { HttpError } = require('../http');

/** A teacher may only touch attempts that belong to a class assigned to them. */
function assertTeacherOwnsAttempt(teacher, attemptId) {
  const attempt = db.attempts.get(attemptId);
  const assessment = attempt && db.assessments.get(attempt.assessment_id);
  const cls = assessment && db.classes.get(assessment.class_id);
  if (!cls || cls.teacher_id !== teacher.id) throw new HttpError(403, 'This student is not in one of your classes.');
}

function reviewFlag(teacher, flagId, { status, notes, corrected_category }) {
  const flag = db.flags.get(flagId);
  if (!flag) throw new HttpError(404, 'Flag not found.');
  assertTeacherOwnsAttempt(teacher, flag.attempt_id);
  if (!['confirmed', 'overridden'].includes(status)) throw new HttpError(400, 'Choose confirm or override.');
  const note = typeof notes === 'string' ? notes.trim().slice(0, 500) : '';
  if (status === 'overridden' && note.length < 3) throw new HttpError(400, 'Please add a short reason for overriding.', { notes: 'A reason is required.' });
  let category = flag.category;
  if (corrected_category && corrected_category !== flag.category) {
    if (!db.taxonomy.find((t) => t.code === corrected_category)) throw new HttpError(400, 'Unknown category.');
    category = corrected_category;
  }
  db.reviews.insert({
    teacher_id: teacher.id, target_type: 'flag', target_id: flag.id, action: status === 'confirmed' && category !== flag.category ? 'corrected' : status,
    previous_status: flag.status, new_status: status, previous_category: flag.category, new_category: category, notes: note, created_at: new Date().toISOString(),
  });
  db.flags.update(flag.id, { status, category, teacher_notes: note || null });
  audit.log('flag_reviewed', { userId: teacher.id, targetId: flag.id, details: { status, category } });
  return db.flags.get(flag.id);
}

function reviewRecommendation(teacher, recId, { action, text }) {
  const rec = db.recommendations.get(recId);
  if (!rec) throw new HttpError(404, 'Recommendation not found.');
  assertTeacherOwnsAttempt(teacher, rec.attempt_id);
  if (!['approve', 'edit'].includes(action)) throw new HttpError(400, 'Choose approve or edit.');
  let edited = null;
  if (action === 'edit') {
    edited = typeof text === 'string' ? text.trim().slice(0, 400) : '';
    if (edited.length < 5) throw new HttpError(400, 'Enter the revised recommendation.', { text: 'Too short.' });
  }
  const next = action === 'edit' ? 'edited' : 'approved';
  db.reviews.insert({
    teacher_id: teacher.id, target_type: 'recommendation', target_id: rec.id, action: next,
    previous_status: rec.status, new_status: next, notes: edited || '', created_at: new Date().toISOString(),
  });
  db.recommendations.update(rec.id, { status: next, edited_text: edited });
  audit.log('recommendation_reviewed', { userId: teacher.id, targetId: rec.id, details: { status: next } });
  return db.recommendations.get(rec.id);
}

module.exports = { reviewFlag, reviewRecommendation, assertTeacherOwnsAttempt };
