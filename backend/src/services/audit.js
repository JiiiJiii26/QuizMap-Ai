// AuditLogger (SDD 1.1): timestamped security and review events.
const db = require('../db');

function log(action, { userId = null, targetId = null, details = {}, ip = null } = {}) {
  return db.audit.insert({ action, user_id: userId, target_id: targetId, details, ip, created_at: new Date().toISOString() });
}

module.exports = { log };
