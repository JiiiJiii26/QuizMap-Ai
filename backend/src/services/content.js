// ItemManagementService + CompetencyService (SDD 3.1): item bank CRUD with validation.
const db = require('../db');
const audit = require('./audit');
const { HttpError } = require('../http');
const { TYPES, normalize, sameAnswer } = require('./answers');

function allowedClasses(user) {
  if (user.role === 'admin') return db.classes.all();
  return db.classes.filter((c) => c.teacher_id === user.id);
}

function allowedAssessments(user) {
  if (user.role === 'admin') return db.assessments.all();
  const mine = allowedClasses(user).map((c) => c.id);
  return db.assessments.filter((a) => mine.includes(a.class_id));
}

function presentAssessment(a) {
  const cls = db.classes.get(a.class_id);
  return {
    id: a.id,
    title: a.title,
    type: a.type,
    description: a.description,
    is_open: a.is_open,
    class_id: a.class_id,
    class_name: cls ? cls.name : '',
    item_count: db.items.filter((i) => i.assessment_id === a.id).length,
    locked: !!db.attempts.find((t) => t.assessment_id === a.id),
  };
}

function present(item) {
  const a = db.assessments.get(item.assessment_id);
  const c = db.competencies.get(item.competency_id);
  return { ...item, type: item.type || 'multiple_choice', class_name: (db.classes.get(a.class_id) || {}).name || null, assessment_title: a.title, competency_short: c.short, competency_code: c.code,
    locked: !!db.attempts.find((t) => t.assessment_id === item.assessment_id) };
}

function listItems(user, { competency_id, assessment_id } = {}) {
  const ok = new Set(allowedAssessments(user).map((a) => a.id));
  return db.items.filter((i) => ok.has(i.assessment_id) && (!competency_id || i.competency_id === competency_id) && (!assessment_id || i.assessment_id === assessment_id))
    .sort((a, b) => a.assessment_id.localeCompare(b.assessment_id) || a.position - b.position).map(present);
}

function validate(p) {
  const errors = {};
  const stem = typeof p.stem === 'string' ? p.stem.trim() : '';
  if (stem.length < 10 || stem.length > 400) errors.stem = 'Write the question (10-400 characters).';
  const system = Array.isArray(p.system) ? p.system.map((s) => String(s).trim()).filter(Boolean) : [];
  if (system.length > 4 || system.some((s) => s.length > 80)) errors.system = 'Up to 4 equations, 80 characters each.';
  if (!db.competencies.get(p.competency_id)) errors.competency_id = 'Choose a competency.';
  if (!db.assessments.get(p.assessment_id)) errors.assessment_id = 'Choose an assessment.';
  const points = Number(p.points ?? 1);
  if (!Number.isInteger(points) || points < 1 || points > 5) errors.points = 'Points must be 1-5.';
  const raw = Array.isArray(p.options) ? p.options : [];
  const opts = raw.map((o) => ({ text: String(o.text || '').trim(), correct: !!o.correct, code: o.code || null })).filter((o) => o.text);
  const type = p.type === undefined ? 'multiple_choice' : p.type;
  if (!TYPES.includes(type)) errors.type = 'Choose multiple choice, true/false, or fill in the blank.';
  const distinct = opts.every((o, i) => opts.findIndex((x) => sameAnswer(x.text, o.text)) === i);
  if (type === 'multiple_choice' && (opts.length < 3 || opts.length > 5)) errors.options = 'Provide 3-5 answer options.';
  else if (type === 'true_false' && (opts.length !== 2 || opts.map((o) => normalize(o.text)).sort().join() !== 'false,true')) errors.options = 'True/false items need exactly the options True and False.';
  else if (type === 'fill_blank' && (opts.filter((o) => o.correct).length < 1 || opts.length > 8)) errors.options = 'Give at least one accepted answer (and at most 8 answers in total).';
  else if (type === 'fill_blank' && opts.some((o) => !o.correct && !o.code)) errors.options = 'A known wrong answer needs a misconception tag (or remove it).';
  else if (type !== 'fill_blank' && opts.filter((o) => o.correct).length !== 1) errors.options = 'Mark exactly one option as correct.';
  else if (!distinct) errors.options = 'Answers must be different from each other.';
  else if (opts.some((o) => o.correct && o.code)) errors.options = 'The correct answer cannot carry a misconception tag.';
  else if (opts.some((o) => o.code && !db.taxonomy.find((t) => t.code === o.code))) errors.options = 'Unknown misconception tag.';
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
  return { type, stem, system, competency_id: p.competency_id, assessment_id: p.assessment_id, points,
    options: opts.map((o, i) => ({ id: 'ABCDEFGH'[i], text: o.text, correct: o.correct, misconception_code: o.code })) };
}

function assertEditable(user, assessmentId) {
  if (!allowedAssessments(user).some((a) => a.id === assessmentId)) throw new HttpError(403, 'You cannot edit items for this assessment.');
  if (db.attempts.find((t) => t.assessment_id === assessmentId)) // keep recorded results valid
    throw new HttpError(409, 'This assessment already has student attempts, so its items are locked. Create a new assessment instead.');
}

function createItem(user, payload) {
  const f = validate(payload);
  assertEditable(user, f.assessment_id);
  const position = db.items.filter((i) => i.assessment_id === f.assessment_id).length + 1;
  const item = db.items.insert({ ...f, position });
  audit.log('item_created', { userId: user.id, targetId: item.id });
  return present(item);
}

function updateItem(user, id, payload) {
  const existing = db.items.get(id);
  if (!existing) throw new HttpError(404, 'Item not found.');
  const f = validate({ ...payload, assessment_id: existing.assessment_id });
  assertEditable(user, existing.assessment_id);
  db.items.update(id, f);
  audit.log('item_updated', { userId: user.id, targetId: id });
  return present(db.items.get(id));
}

function deleteItem(user, id) {
  const existing = db.items.get(id);
  if (!existing) throw new HttpError(404, 'Item not found.');
  assertEditable(user, existing.assessment_id);
  db.items.remove(id);
  const rest = db.items.filter((i) => i.assessment_id === existing.assessment_id).sort((a, b) => a.position - b.position);
  rest.forEach((it, idx) => {
    if (it.position !== idx + 1) db.items.update(it.id, { position: idx + 1 });
  });
  audit.log('item_deleted', { userId: user.id, targetId: id });
  return { ok: true };
}

const ASSESSMENT_TYPES = ['pretest', 'posttest', 'practice'];

function createAssessment(user, p) {
  const errors = {};
  const title = typeof p.title === 'string' ? p.title.trim() : '';
  if (title.length < 3 || title.length > 120) errors.title = 'Enter a title (3-120 characters).';
  if (!ASSESSMENT_TYPES.includes(p.type)) errors.type = 'Choose pretest, posttest, or practice.';
  const cls = db.classes.get(p.class_id);
  if (!cls) errors.class_id = 'Choose a valid class.';
  else if (user.role !== 'admin' && cls.teacher_id !== user.id) {
    throw new HttpError(403, 'You can only create assessments for your assigned classes.');
  }
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);

  const description = typeof p.description === 'string' ? p.description.trim().slice(0, 300) : '';
  const instructions = typeof p.instructions === 'string' && p.instructions.trim()
    ? p.instructions.trim().slice(0, 400)
    : 'Choose the best answer for each item. You may go back and change answers before you submit.';

  const assessment = db.assessments.insert({
    class_id: cls.id,
    title,
    type: p.type,
    description,
    instructions,
    is_open: p.is_open !== false,
    is_published: true,
    created_at: new Date().toISOString(),
  });
  audit.log('assessment_created', { userId: user.id, targetId: assessment.id, details: { title, type: p.type, class_id: cls.id } });
  return presentAssessment(assessment);
}

function setAssessmentOpen(user, id, isOpen) {
  const existing = db.assessments.get(id);
  if (!existing) throw new HttpError(404, 'Assessment not found.');
  if (!allowedAssessments(user).some((a) => a.id === id)) {
    throw new HttpError(403, 'You cannot manage this assessment.');
  }
  db.assessments.update(id, { is_open: !!isOpen });
  audit.log('assessment_status_changed', { userId: user.id, targetId: id, details: { is_open: !!isOpen } });
  return presentAssessment(db.assessments.get(id));
}

module.exports = {
  listItems,
  createItem,
  updateItem,
  deleteItem,
  allowedAssessments,
  allowedClasses,
  presentAssessment,
  createAssessment,
  setAssessmentOpen,
};
