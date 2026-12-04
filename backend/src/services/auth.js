// AuthService (SDD 1.1): credential check, lockout, role-based token.
const db = require('../db');
const config = require('../config');
const audit = require('./audit');
const { HttpError } = require('../http');
const { verifyPassword, hashPassword, signToken } = require('../security');

const ROLES = ['student', 'teacher', 'admin'];
const DUMMY_HASH = 'scrypt$00000000000000000000000000000000$' + '00'.repeat(64);

function validateUserFields(p = {}, { partial = false, requireRole = false, requirePassword = false } = {}) {
  const errors = {};
  const out = {};
  const need = (k, test, msg) => {
    if (partial && p[k] === undefined) return;
    if (!test(p[k])) errors[k] = msg;
    else out[k] = k === 'password' || typeof p[k] !== 'string' ? p[k] : p[k].trim();
  };
  need(
    'full_name',
    (v) =>
      typeof v === 'string' &&
      v.trim().length >= 2 &&
      v.trim().length <= 100 &&
      !/\d/.test(v) &&
      /^[\p{L}\s'.-]+$/u.test(v.trim()),
    'Full name must be 2-100 letters and cannot contain numbers.',
  );
  need('username', (v) => typeof v === 'string' && /^[a-zA-Z0-9._-]{3,50}$/.test(v.trim()), 'Username: 3-50 letters, numbers, . _ -');
  need('email', (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) && v.length <= 100, 'Enter a valid email address.');
  if (requireRole) need('role', (v) => ROLES.includes(v), 'Choose a role.');
  if (requirePassword) need('password', (v) => typeof v === 'string' && v.length >= 6 && v.length <= 100, 'Password must be 6-100 characters.');
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
  return out;
}

function assertUniqueUser(username, email, exceptId) {
  const dup = db.users.all().find((u) => u.id !== exceptId &&
    (u.username.toLowerCase() === username?.toLowerCase() || u.email.toLowerCase() === email?.toLowerCase()));
  if (dup) {
    const field = dup.username.toLowerCase() === username?.toLowerCase() ? 'username' : 'email';
    throw new HttpError(409, 'That username or email is already in use.', { [field]: 'Already in use. Try a different one.' });
  }
}

function assignUserClass(user, classId) {
  if (user.role === 'student') {
    db.enrollments.all().filter((e) => e.student_id === user.id).forEach((e) => db.enrollments.remove(e.id));
    if (classId) {
      if (!db.classes.get(classId)) throw new HttpError(400, 'Unknown class.', { class_id: 'Unknown class.' });
      db.enrollments.insert({ class_id: classId, student_id: user.id });
    }
  } else if (user.role === 'teacher' && classId) {
    const cls = db.classes.get(classId);
    if (!cls) throw new HttpError(400, 'Unknown class.', { class_id: 'Unknown class.' });
    db.classes.update(classId, { teacher_id: user.id });
  }
}

function publicUser(u) {
  if (!u) return null;
  const studentClasses = db.enrollments.filter((e) => e.student_id === u.id).map((e) => db.classes.get(e.class_id)).filter(Boolean);
  const teacherClasses = db.classes.filter((c) => c.teacher_id === u.id);
  const allClasses = u.role === 'student' ? studentClasses : u.role === 'teacher' ? teacherClasses : [];
  const cls = allClasses[0] || null;
  return {
    id: u.id, full_name: u.full_name, username: u.username, email: u.email, role: u.role,
    is_active: u.is_active, class_id: cls ? cls.id : null, class_name: cls ? cls.name : null,
    classes: allClasses.map((c) => ({ id: c.id, name: c.name })),
    locked: !!(u.locked_until && new Date(u.locked_until) > new Date()),
  };
}

async function login({ username, password, ip }) {
  const key = String(username || '').trim().toLowerCase();
  const user = db.users.find((u) => u.username.toLowerCase() === key || u.email.toLowerCase() === key);

  if (!user) { // same timing and message as a wrong password: do not reveal which accounts exist
    await verifyPassword(String(password || ''), DUMMY_HASH).catch(() => {});
    audit.log('login_failed', { details: { username: key }, ip });
    throw new HttpError(401, 'Invalid username or password.');
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const secs = Math.ceil((new Date(user.locked_until) - Date.now()) / 1000);
    audit.log('login_blocked_locked', { userId: user.id, ip });
    throw new HttpError(423, `Too many failed attempts. Try again in ${secs} seconds.`);
  }

  const good = await verifyPassword(String(password || ''), user.password_hash);
  if (!good) {
    const failed = user.failed_attempts + 1;
    if (failed >= config.maxFailedAttempts) {
      db.users.update(user.id, { failed_attempts: 0, locked_until: new Date(Date.now() + config.lockMs).toISOString() });
      audit.log('account_locked', { userId: user.id, ip });
      throw new HttpError(423, `Too many failed attempts. Account locked for ${config.lockMs / 1000} seconds.`);
    }
    db.users.update(user.id, { failed_attempts: failed });
    audit.log('login_failed', { userId: user.id, ip });
    throw new HttpError(401, `Invalid username or password. ${config.maxFailedAttempts - failed} attempt(s) left.`);
  }
  if (!user.is_active) { // UC-1.1 E2
    audit.log('login_denied_inactive', { userId: user.id, ip });
    throw new HttpError(403, 'Your account is disabled. Please contact the Administrator.');
  }

  db.users.update(user.id, { failed_attempts: 0, locked_until: null });
  audit.log('login_success', { userId: user.id, ip });
  const token = signToken({ sub: user.id, role: user.role }, config.jwtSecret, config.tokenTtlSec);
  return { token, user: publicUser(user) };
}

/** Public self-registration: allows 'student' or 'teacher' (never 'admin'). */
async function register({ full_name, username, email, password, role, class_id, ip }) {
  const assignedRole = role === 'teacher' ? 'teacher' : 'student';
  const f = validateUserFields({ full_name, username, email, password }, { requirePassword: true });
  assertUniqueUser(f.username, f.email);

  const classes = db.classes.all();
  const chosenClassId = assignedRole === 'student' ? (class_id || (classes[0] && classes[0].id) || null) : null;
  if (chosenClassId && !db.classes.get(chosenClassId)) {
    throw new HttpError(400, 'Please fix the highlighted fields.', { class_id: 'Choose a valid class.' });
  }

  const user = db.users.insert({
    full_name: f.full_name,
    username: f.username,
    email: f.email,
    role: assignedRole,
    password_hash: await hashPassword(f.password),
    is_active: true,
    failed_attempts: 0,
    locked_until: null,
    created_at: new Date().toISOString(),
  });
  if (chosenClassId) assignUserClass(user, chosenClassId);
  audit.log('user_registered', { userId: user.id, targetId: user.id, details: { username: f.username, role: assignedRole, class_id: chosenClassId }, ip });
  const token = signToken({ sub: user.id, role: user.role }, config.jwtSecret, config.tokenTtlSec);
  return { token, user: publicUser(user) };
}

async function updateProfile(user, body = {}) {
  const f = validateUserFields(
    { full_name: body.full_name, email: body.email },
    { partial: true },
  );
  if (f.email) assertUniqueUser(null, f.email, user.id);

  const patch = {};
  if (f.full_name !== undefined) patch.full_name = f.full_name;
  if (f.email !== undefined) patch.email = f.email;

  if (body.new_password) {
    const cur = String(body.current_password || '');
    const ok = await verifyPassword(cur, user.password_hash);
    if (!ok) {
      throw new HttpError(400, 'Please fix the highlighted fields.', {
        current_password: 'Current password is incorrect.',
      });
    }
    const np = String(body.new_password);
    if (np.length < 6 || np.length > 100) {
      throw new HttpError(400, 'Please fix the highlighted fields.', {
        new_password: 'New password must be 6-100 characters.',
      });
    }
    patch.password_hash = await hashPassword(np);
  }

  if (Object.keys(patch).length > 0) {
    db.users.update(user.id, patch);
    audit.log('profile_updated', {
      userId: user.id,
      targetId: user.id,
      details: { fields: Object.keys(patch).map((k) => (k === 'password_hash' ? 'password' : k)) },
    });
  }
  return { user: publicUser(db.users.get(user.id)) };
}

/** UC-1.1 A1: Forgot password. Always answers the same way; the Administrator performs the reset. */
function forgotPassword({ username, ip }) {
  const key = String(username || '').trim().toLowerCase();
  const user = db.users.find((u) => u.username.toLowerCase() === key || u.email.toLowerCase() === key);
  audit.log('password_reset_requested', { userId: user ? user.id : null, details: { username: key }, ip });
  return { message: 'If the account exists, the Administrator has been notified and will reset your password.' };
}

module.exports = { login, register, updateProfile, forgotPassword, publicUser, validateUserFields, assertUniqueUser, assignUserClass };
