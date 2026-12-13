// AuditLogger (SDD 1.1): timestamped security and review events.
const db = require('../db');

function log(action, { userId = null, targetId = null, details = {}, ip = null } = {}) {
  return db.audit.insert({ action, user_id: userId, target_id: targetId, details, ip, created_at: new Date().toISOString() });
}

// ---- readable view for the Admin "Audit Log" screen ----
const LABELS = {
  login_success: 'Logged in', login_failed: 'Failed login attempt', login_blocked_locked: 'Login blocked (account locked)',
  login_denied_inactive: 'Login denied (account deactivated)', account_locked: 'Account locked after failed attempts', logout: 'Logged out',
  user_registered: 'Registered a new account', user_created: 'Created an account', user_updated: 'Updated an account',
  user_deactivated: 'Deactivated an account', user_reactivated: 'Reactivated an account', user_deleted: 'Deleted an account',
  password_reset: 'Reset a password', password_reset_requested: 'Requested a password reset', password_changed: 'Changed own password',
  password_change_failed: 'Failed password change (wrong current password)', profile_updated: 'Updated own profile',
  class_created: 'Created a class section', class_deleted: 'Deleted a class section',
  item_created: 'Created an item', item_updated: 'Edited an item', item_deleted: 'Deleted an item',
  assessment_created: 'Created an assessment', assessment_status_changed: 'Opened/closed an assessment',
  attempt_started: 'Started an assessment', attempt_submitted: 'Submitted an assessment',
  flag_reviewed: 'Reviewed a misconception flag', recommendation_reviewed: 'Reviewed a recommendation',
  ai_mode_changed: 'Changed the AI mode', demo_data_reset: 'Reset the demo data',
};

const person = (u) => (u ? `${u.full_name} (${u.username})` : null);
const clip = (s, n = 70) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Resolve ids stored in an audit row into names, so the UI never shows raw UUIDs. */
function describe(l) {
  const actor = l.user_id ? db.users.get(l.user_id) : null;
  const d = l.details || {};
  let target = null;
  const user = () => { const u = db.users.get(l.target_id); return u ? person(u) : '(deleted user)'; };
  const a = l.action;
  if (/^(user_|password_reset$|profile_|password_chang)/.test(a)) target = l.target_id && l.target_id === l.user_id ? null : l.target_id ? user() : null;
  else if (a === 'class_created' || a === 'class_deleted') target = d.name || null;
  else if (a.startsWith('item_')) { const it = db.items.get(l.target_id); target = it ? clip(it.stem) : d.stem ? clip(d.stem) : '(deleted item)'; }
  else if (a.startsWith('assessment_')) { const x = db.assessments.get(l.target_id); target = x ? x.title : d.title || '(deleted assessment)'; }
  else if (a.startsWith('attempt_')) { const t = db.attempts.get(l.target_id); const x = t && db.assessments.get(t.assessment_id); target = x ? x.title : null; }
  else if (a === 'flag_reviewed') { const f = db.flags.get(l.target_id); const s = f && db.users.get(f.student_id); target = s ? `Flag for ${s.full_name}` : 'Misconception flag'; }
  else if (a === 'recommendation_reviewed') target = 'Practice recommendation';

  const facts = [];
  if (d.role) facts.push(`role: ${d.role}`);
  if (d.fields) facts.push(`changed: ${d.fields.join(', ').replace(/_/g, ' ')}`);
  if (d.username && !target) facts.push(`username: ${d.username}`);
  if (d.status) facts.push(`decision: ${d.status}`);
  if (d.category) facts.push(`category: ${d.category}`);
  if (d.pct !== undefined) facts.push(`score: ${Math.round(d.pct)}%`);
  if (d.flags) facts.push(`${d.flags} flag(s) raised`);
  if (d.is_open !== undefined) facts.push(d.is_open ? 'now open' : 'now closed');
  if (d.mode) facts.push(`mode: ${d.mode}`);
  if (d.type) facts.push(`type: ${d.type}`);
  if (d.class_id) { const c = db.classes.get(d.class_id); if (c) facts.push(`class: ${c.name}`); }
  return {
    id: l.id, created_at: l.created_at, action: a, ip: l.ip || null,
    label: LABELS[a] || a.replace(/_/g, ' '),
    actor: actor ? { name: actor.full_name, username: actor.username, role: actor.role } : null,
    target, detail: facts.join(' · '),
  };
}

module.exports = { log, describe };
