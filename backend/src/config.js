// Central configuration. Every value here maps to an SRS "to be finalized by the team" item.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Load backend/.env when not running isolated file-based tests
const envFile = path.join(__dirname, '..', '.env');
if (!process.env.DB_FILE && fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const val = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  dbFile: process.env.DB_FILE || path.join(__dirname, '..', 'data', 'db.json'),

  supabase: {
    url: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  },

  // SDD 2.2 Tier 2: stateless JWT in an HttpOnly cookie
  jwtSecret: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
  tokenTtlSec: 8 * 3600,
  secureCookies: process.env.SECURE_COOKIES === '1', // set to 1 behind HTTPS

  // SRS UC-1.1 E3: lockout limit ("to be finalized") - we picked 5 failures / 60 s
  maxFailedAttempts: 5,
  lockMs: 60_000,
  loginRequestsPerMinutePerIp: Number(process.env.LOGIN_RATE_LIMIT) || 30,

  // SDD 3.2 competencies.mastery_threshold default
  masteryThreshold: 0.75,

  // SDD 2.2 Tier 3: AI Feedback Adapter + Circuit Breaker
  aiTimeoutMs: 8000,
  breaker: { threshold: 3, cooldownMs: 30_000 },
  gemini: {
    key: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  },
};
