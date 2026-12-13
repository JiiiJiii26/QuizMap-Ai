// ClassService: create class sections (Admin for any teacher, Teacher for themselves).
const db = require('../db');
const audit = require('./audit');
const { HttpError } = require('../http');

const defaultYear = () => { const y = new Date().getFullYear(); return `${y}-${y + 1}`; };

function present(c) {
  const t = c.teacher_id ? db.users.get(c.teacher_id) : null;
  return {
    id: c.id, name: c.name, grade_level: c.grade_level, school_year: c.school_year,
    teacher_id: c.teacher_id || null, teacher_name: t ? t.full_name : null,
    student_count: db.enrollments.filter((e) => e.class_id === c.id).length,
  };
}

function create(user, body = {}) {
  const errors = {};
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 60) errors.name = 'Enter a class name (2-60 characters), e.g. "Grade 8 - St. Mark".';
  else if (db.classes.all().some((c) => c.name.toLowerCase() === name.toLowerCase())) errors.name = 'A class with this name already exists.';
  const grade = body.grade_level === undefined || body.grade_level === '' ? 8 : Number(body.grade_level);
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) errors.grade_level = 'Grade level must be 1-12.';
  const year = body.school_year ? String(body.school_year).trim() : defaultYear();
  const ym = /^(\d{4})-(\d{4})$/.exec(year);
  if (!ym || Number(ym[2]) !== Number(ym[1]) + 1) errors.school_year = 'Use the format 2026-2027.';

  let teacherId = null;
  if (user.role === 'teacher') teacherId = user.id;
  else if (body.teacher_id) {
    const t = db.users.get(body.teacher_id);
    if (!t || t.role !== 'teacher') errors.teacher_id = 'Choose an existing teacher.';
    else teacherId = t.id;
  }
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);

  const cls = db.classes.insert({ name, grade_level: grade, school_year: year, teacher_id: teacherId });
  audit.log('class_created', { userId: user.id, targetId: cls.id, details: { name, teacher_id: teacherId } });
  return present(cls);
}

const list = () => db.classes.all().map(present);

function remove(user, classId) {
  const cls = db.classes.get(classId);
  if (!cls) throw new HttpError(404, 'Class not found.');
  if (user.role !== 'admin' && cls.teacher_id !== user.id) {
    throw new HttpError(403, 'You can only delete your own classes.');
  }
  if (db.enrollments.filter((e) => e.class_id === classId).length > 0) {
    throw new HttpError(400, 'Cannot delete a class with enrolled students.');
  }
  db.assessments.filter((a) => a.class_id === classId).forEach((a) => {
    db.items.filter((i) => i.assessment_id === a.id).forEach((i) => db.items.remove(i.id));
    db.assessments.remove(a.id);
  });
  db.classes.remove(classId);
  audit.log('class_deleted', { userId: user.id, targetId: classId, details: { name: cls.name } });
  return { ok: true };
}

module.exports = { create, list, present, remove, delete: remove };
