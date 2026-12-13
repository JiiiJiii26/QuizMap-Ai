// UserService + ClassEnrollmentService (SDD 1.2): account lifecycle for the Administrator.
const crypto = require('crypto');
const db = require('../db');
const audit = require('./audit');
const { HttpError } = require('../http');
const { hashPassword, randomPassword } = require('../security');
const { publicUser, validateUserFields, assertUniqueUser, assignUserClass } = require('./auth');

const list = () => db.users.all().map(publicUser);

async function create(admin, body) {
  const f = validateUserFields(body, { requireRole: true });
  assertUniqueUser(f.username, f.email);
  const temp = randomPassword();
  const user = db.users.insert({
    ...f, password_hash: await hashPassword(temp), is_active: true, failed_attempts: 0, locked_until: null,
    must_change_password: true, token_version: 0, created_at: new Date().toISOString(),
  });
  assignUserClass(user, body.class_id);
  audit.log('user_created', { userId: admin.id, targetId: user.id, details: { role: f.role, username: f.username } });
  return { user: publicUser(user), temp_password: temp };
}

function update(admin, id, body) {
  const user = db.users.get(id);
  if (!user) throw new HttpError(404, 'User not found.');
  const f = validateUserFields(body, { partial: true, requireRole: true });
  assertUniqueUser(f.username, f.email, id);
  db.users.update(id, f);
  if (body.class_id !== undefined) assignUserClass(db.users.get(id), body.class_id);
  audit.log('user_updated', { userId: admin.id, targetId: id, details: { fields: Object.keys(f) } });
  return publicUser(db.users.get(id));
}

function setActive(admin, id, active) {
  const user = db.users.get(id);
  if (!user) throw new HttpError(404, 'User not found.');
  if (user.id === admin.id && !active) throw new HttpError(400, 'You cannot deactivate your own account.');
  db.users.update(id, { is_active: !!active, failed_attempts: 0, locked_until: null });
  audit.log(active ? 'user_reactivated' : 'user_deactivated', { userId: admin.id, targetId: id });
  return publicUser(db.users.get(id));
}

async function resetPassword(admin, id) {
  const user = db.users.get(id);
  if (!user) throw new HttpError(404, 'User not found.');
  const temp = randomPassword();
  // The temporary password must be replaced at next login; old sessions are signed out.
  db.users.update(id, {
    password_hash: await hashPassword(temp), failed_attempts: 0, locked_until: null,
    must_change_password: true, token_version: (user.token_version || 0) + 1,
  });
  audit.log('password_reset', { userId: admin.id, targetId: id });
  return { temp_password: temp };
}

function remove(user, targetId) {
  const target = db.users.get(targetId);
  if (!target) throw new HttpError(404, 'User not found.');
  if (user.id === targetId) throw new HttpError(400, 'You cannot delete your own admin account.');
  if (db.attempts.filter((a) => a.student_id === targetId).length > 0) {
    throw new HttpError(400, 'Cannot delete a user who has submitted assessments. Deactivate their account instead to preserve data integrity.');
  }
  db.enrollments.filter((e) => e.student_id === targetId).forEach((e) => db.enrollments.remove(e.id));
  db.classes.filter((c) => c.teacher_id === targetId).forEach((c) => db.classes.update(c.id, { teacher_id: null }));
  const joinReqs = getJoinRequests();
  if (joinReqs.some((r) => r.student_id === targetId)) {
    db.saveSetting('join_requests', joinReqs.filter((r) => r.student_id !== targetId));
  }
  db.users.remove(targetId);
  audit.log('user_deleted', { userId: user.id, targetId, details: { username: target.username, role: target.role } });
  return { ok: true };
}

function createClass(actor, body = {}) {
  const errors = {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 80) errors.name = 'Enter a section name (2-80 characters).';
  else if (db.classes.all().some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'A class section with this name already exists.';
  }
  const gradeLevel = Number(body.grade_level ?? 8);
  if (!Number.isInteger(gradeLevel) || gradeLevel < 1 || gradeLevel > 12) {
    errors.grade_level = 'Grade level must be 1-12.';
  }
  const schoolYear = typeof body.school_year === 'string' && body.school_year.trim()
    ? body.school_year.trim().slice(0, 20)
    : '2026-2027';

  let teacherId = actor.role === 'teacher' ? actor.id : (body.teacher_id || null);
  if (actor.role === 'admin' && teacherId) {
    const t = db.users.get(teacherId);
    if (!t || t.role !== 'teacher') errors.teacher_id = 'Choose a valid teacher.';
  }
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);

  const cls = db.classes.insert({
    name,
    grade_level: gradeLevel,
    school_year: schoolYear,
    teacher_id: teacherId,
  });
  audit.log('class_created', { userId: actor.id, targetId: cls.id, details: { name, school_year: schoolYear } });
  const joinCode = getClassCode(cls.id);
  return { class: { id: cls.id, name: cls.name, grade_level: cls.grade_level, school_year: cls.school_year, teacher_id: cls.teacher_id, join_code: joinCode } };
}

function getClassCode(classId) {
  const cls = db.classes.get(classId);
  if (!cls) return null;
  const map = { ...(db.settings().class_codes || {}) };
  if (map[classId]) return map[classId];
  const code = crypto.createHash('sha1').update(String(classId)).digest('hex').slice(0, 6).toUpperCase();
  map[classId] = code;
  db.saveSetting('class_codes', map);
  return code;
}

function getJoinRequests() {
  const list = db.settings().join_requests;
  return Array.isArray(list) ? list : [];
}

function requestJoinClass(student, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) throw new HttpError(400, 'Enter a class join code.', { code: 'Enter a join code.' });

  const allClasses = db.classes.all();
  const target = allClasses.find((c) => getClassCode(c.id) === code);
  if (!target) throw new HttpError(404, 'No class section found with that join code.');

  if (db.enrollments.find((e) => e.class_id === target.id && e.student_id === student.id)) {
    throw new HttpError(409, 'You are already enrolled in this class section.');
  }

  const list = [...getJoinRequests()];
  if (list.some((r) => r.class_id === target.id && r.student_id === student.id && r.status === 'pending')) {
    throw new HttpError(409, 'You already have a pending request for this class section.');
  }

  const req = {
    id: crypto.randomUUID(),
    class_id: target.id,
    student_id: student.id,
    code,
    status: 'pending',
    created_at: new Date().toISOString(),
  };
  list.push(req);
  db.saveSetting('join_requests', list);
  audit.log('class_join_requested', { userId: student.id, targetId: target.id, details: { class_name: target.name, code } });
  return { request: { ...req, class_name: target.name } };
}

function listStudentJoinRequests(student) {
  return getJoinRequests()
    .filter((r) => r.student_id === student.id)
    .map((r) => {
      const cls = db.classes.get(r.class_id);
      return { ...r, class_name: cls ? cls.name : 'Unknown class' };
    })
    .reverse();
}

function listClassJoinRequests(teacher, classId) {
  const cls = db.classes.get(classId);
  if (!cls || cls.teacher_id !== teacher.id) throw new HttpError(403, 'You can only view requests for your own classes.');
  return getJoinRequests()
    .filter((r) => r.class_id === classId)
    .map((r) => {
      const stu = db.users.get(r.student_id);
      return {
        ...r,
        student_name: stu ? stu.full_name : 'Unknown student',
        student_username: stu ? stu.username : '',
      };
    })
    .reverse();
}

function respondJoinRequest(teacher, requestId, action) {
  if (!['approve', 'decline'].includes(action)) throw new HttpError(400, 'Action must be approve or decline.');
  const list = [...getJoinRequests()];
  const idx = list.findIndex((r) => r.id === requestId);
  if (idx < 0) throw new HttpError(404, 'Join request not found.');
  const req = list[idx];
  const cls = db.classes.get(req.class_id);
  if (!cls || cls.teacher_id !== teacher.id) throw new HttpError(403, 'You can only manage requests for your own classes.');
  if (req.status !== 'pending') throw new HttpError(409, 'This request has already been processed.');

  const nextStatus = action === 'approve' ? 'approved' : 'declined';
  list[idx] = { ...req, status: nextStatus, reviewed_at: new Date().toISOString() };
  if (action === 'approve') {
    if (!db.enrollments.find((e) => e.class_id === req.class_id && e.student_id === req.student_id)) {
      db.enrollments.insert({ class_id: req.class_id, student_id: req.student_id });
    }
  }
  db.saveSetting('join_requests', list);
  audit.log('class_join_responded', { userId: teacher.id, targetId: req.student_id, details: { class_id: req.class_id, action: nextStatus } });
  return { request: list[idx] };
}

module.exports = {
  list, create, update, setActive, resetPassword, remove, createClass,
  getClassCode, getJoinRequests, requestJoinClass, listStudentJoinRequests, listClassJoinRequests, respondJoinRequest,
};
