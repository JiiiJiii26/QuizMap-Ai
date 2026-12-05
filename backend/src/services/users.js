// UserService + ClassEnrollmentService (SDD 1.2): account lifecycle for the Administrator.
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
  assignUserClass(user, body.class_id, body.class_ids);
  audit.log('user_created', { userId: admin.id, targetId: user.id, details: { role: f.role, username: f.username } });
  return { user: publicUser(user), temp_password: temp };
}

function update(admin, id, body) {
  const user = db.users.get(id);
  if (!user) throw new HttpError(404, 'User not found.');
  const f = validateUserFields(body, { partial: true, requireRole: true });
  assertUniqueUser(f.username, f.email, id);
  db.users.update(id, f);
  if (body.class_id !== undefined || body.class_ids !== undefined) assignUserClass(db.users.get(id), body.class_id, body.class_ids);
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

module.exports = { list, create, update, setActive, resetPassword };
