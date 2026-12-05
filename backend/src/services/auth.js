// AuthService (SDD 1.1): credential check, lockout, role-based token.
const db = require('../db');
const config = require('../config');
const audit = require('./audit');
const { HttpError } = require('../http');
const { verifyPassword, hashPassword, signToken, passwordProblems } = require('../security');

const ROLES = ['student', 'teacher', 'admin'];
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s'\u2019.\-]*$/u;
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
    (v) => typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 100 && NAME_RE.test(v.trim()),
    'Names can only contain letters, spaces, apostrophes, hyphens and periods (no numbers).',
  );
  need('username', (v) => typeof v === 'string' && /^[a-zA-Z0-9._-]{3,50}$/.test(v.trim()), 'Username: 3-50 letters, numbers, . _ -');
  need('email', (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) && v.length <= 100, 'Enter a valid email address.');
  if (requireRole) need('role', (v) => ROLES.includes(v), 'Choose a role.');
  if (requirePassword) {
    const bad = passwordProblems(p.password);
    if (bad.length) errors.password = `Password needs ${bad.join(', ')}.`;
    else out.password = p.password;
  }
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

/** Students enroll in ONE class (classId). Teachers can teach SEVERAL (classIds = the full list they should teach). */
function assignUserClass(user, classId, classIds) {
  if (user.role === 'student') {
    db.enrollments.all().filter((e) => e.student_id === user.id).forEach((e) => db.enrollments.remove(e.id));
    if (classId) {
      if (!db.classes.get(classId)) throw new HttpError(400, 'Unknown class.', { class_id: 'Unknown class.' });
      db.enrollments.insert({ class_id: classId, student_id: user.id });
    }
  } else if (user.role === 'teacher') {
    if (Array.isArray(classIds)) {
      const wanted = [...new Set(classIds.filter(Boolean))];
      if (wanted.some((id) => !db.classes.get(id))) throw new HttpError(400, 'Unknown class.', { class_ids: 'Unknown class.' });
      // classes dropped from the list lose this teacher; classes in the list gain them
      db.classes.filter((c) => c.teacher_id === user.id && !wanted.includes(c.id)).forEach((c) => db.classes.update(c.id, { teacher_id: null }));
      wanted.forEach((id) => db.classes.update(id, { teacher_id: user.id }));
    } else if (classId) {
      const cls = db.classes.get(classId);
      if (!cls) throw new HttpError(400, 'Unknown class.', { class_id: 'Unknown class.' });
      db.classes.update(classId, { teacher_id: user.id });
    }
  }
}

function publicUser(u) {
  if (!u) return null;
  const enr = db.enrollments.find((e) => e.student_id === u.id);
  const studentClasses = db.enrollments.filter((e) => e.student_id === u.id)
    .map((e) => db.classes.get(e.class_id)).filter(Boolean);
  const taught = u.role === 'teacher' ? db.classes.filter((c) => c.teacher_id === u.id) : [];
  const cls = enr ? db.classes.get(enr.class_id) : (u.role === 'teacher' ? taught[0] : null);
  const allClasses = u.role === 'student' ? studentClasses : taught;
  return {
    id: u.id, full_name: u.full_name, username: u.username, email: u.email, role: u.role,
    is_active: u.is_active, class_id: cls ? cls.id : null,
    class_name: taught.length ? taught.map((c) => c.name).join(', ') : cls ? cls.name : null,
    classes: allClasses.map((c) => ({ id: c.id, name: c.name })),
    locked: !!(u.locked_until && new Date(u.locked_until) > new Date()),
    must_change_password: !!u.must_change_password,
  };
}

const tokenFor = (user) => signToken({ sub: user.id, role: user.role, tv: user.token_version || 0 }, config.jwtSecret, config.tokenTtlSec);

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
  return { token: tokenFor(user), user: publicUser(user) };
}

/** Public student self-registration: always assigns role 'student'. */
async function register({ full_name, username, email, password, class_id, ip }) {
  const assignedRole = 'student';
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
    must_change_password: false,
    token_version: 0,
    created_at: new Date().toISOString(),
  });
  if (chosenClassId) assignUserClass(user, chosenClassId);
  audit.log('user_registered', { userId: user.id, targetId: user.id, details: { username: f.username, class_id: chosenClassId }, ip });
  return { token: tokenFor(user), user: publicUser(user) };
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

/** Self-service: the signed-in user changes their own password (also used to replace an admin-issued temporary one). */
async function changePassword(user, { current_password, new_password }, ip) {
  const errors = {};
  if (!(await verifyPassword(String(current_password || ''), user.password_hash).catch(() => false))) {
    audit.log('password_change_failed', { userId: user.id, ip });
    errors.current_password = 'Current password is incorrect.';
    throw new HttpError(400, 'Please fix the highlighted fields.', errors);
  }
  const bad = passwordProblems(new_password);
  if (bad.length) errors.new_password = `Password needs ${bad.join(', ')}.`;
  else if (new_password === current_password) errors.new_password = 'Choose a password different from the current one.';
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);

  db.users.update(user.id, {
    password_hash: await hashPassword(new_password),
    must_change_password: false,
    token_version: (user.token_version || 0) + 1, // signs out all other sessions
    failed_attempts: 0, locked_until: null,
  });
  audit.log('password_changed', { userId: user.id, targetId: user.id, ip });
  const fresh = db.users.get(user.id);
  return { token: tokenFor(fresh), user: publicUser(fresh) };
}

/** Self-service: edit own name and email. Username, role and class stay admin-managed. */
function updateProfile(user, body) {
  const f = validateUserFields({ full_name: body.full_name, email: body.email }, { partial: true });
  if (!Object.keys(f).length) throw new HttpError(400, 'Nothing to update.');
  if (f.email) assertUniqueUser(user.username, f.email, user.id);
  db.users.update(user.id, f);
  audit.log('profile_updated', { userId: user.id, targetId: user.id, details: { fields: Object.keys(f) } });
  return publicUser(db.users.get(user.id));
}

module.exports = { changePassword, updateProfile, tokenFor, login, register, forgotPassword, publicUser, validateUserFields, assertUniqueUser, assignUserClass };
