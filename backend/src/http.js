// Tiny router + request helpers. Stands in for Next.js Route Handlers (SDD Tier 2).
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { verifyToken } = require('./security');
const db = require('./db');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const routes = [];
function route(method, pattern, ...fns) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, fns });
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]),
  );
}

/**
 * Authentication + RBAC middleware (SDD Tier 2).
 * - `tv` (token version) in the JWT must match the user's token_version, so a password reset/change
 *   signs out every older session.
 * - Accounts with a temporary password (must_change_password) can only reach routes built with
 *   auth.allowTemp(...), i.e. "who am I" and "change my password".
 */
function makeAuth(allowTemp, roles) {
  return (ctx) => {
    const payload = verifyToken(ctx.cookies.qm_token, config.jwtSecret);
    if (!payload) throw new HttpError(401, 'Please log in.');
    const user = db.users.get(payload.sub);
    if (!user || !user.is_active) throw new HttpError(401, 'Your session is no longer valid.');
    if ((payload.tv || 0) !== (user.token_version || 0)) throw new HttpError(401, 'Your session has expired. Please log in again.');
    if (roles.length && !roles.includes(user.role)) throw new HttpError(403, 'You do not have access to this function.');
    if (user.must_change_password && !allowTemp)
      throw new HttpError(403, 'Please set a new password before continuing.', { must_change_password: true });
    ctx.user = user;
  };
}
const auth = (...roles) => makeAuth(false, roles);
auth.allowTemp = (...roles) => makeAuth(true, roles);

const ipHits = new Map();
function rateLimitLogin(ip) {
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter((t) => now - t < 60_000);
  hits.push(now);
  ipHits.set(ip, hits);
  if (hits.length > config.loginRequestsPerMinutePerIp) throw new HttpError(429, 'Too many requests. Please wait a minute.');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) { reject(new HttpError(413, 'Request too large.')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch { reject(new HttpError(400, 'Invalid JSON.')); }
    });
    req.on('error', reject);
  });
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Cookie',
    'Vary': 'Origin',
  };
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string';
  res.writeHead(status, {
    'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isBuf ? body : JSON.stringify(body));
}

async function handleApi(req, res, url) {
  const matches = routes.filter((r) => r.re.test(url.pathname));
  if (!matches.length) throw new HttpError(404, 'Not found.');
  const r = matches.find((m) => m.method === req.method);
  if (!r) throw new HttpError(405, 'Method not allowed.');
  const m = url.pathname.match(r.re);
  const ctx = {
    req, res, url,
    params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
    query: Object.fromEntries(url.searchParams),
    cookies: parseCookies(req.headers.cookie),
    ip: req.socket.remoteAddress,
    body: {},
    user: null,
    setCookie: [],
  };
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    // Requiring JSON blocks cross-site <form> posts (extra CSRF layer on top of SameSite=Strict).
    if (!String(req.headers['content-type'] || '').includes('application/json'))
      throw new HttpError(415, 'Content-Type must be application/json.');
    ctx.body = await readBody(req);
  }
  await db.syncIfStale();
  let out;
  try {
    for (const fn of r.fns) out = await fn(ctx);
  } finally {
    if (db.useSupabase() && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      await db.flush();
    }
  }
  const extra = {
    ...corsHeaders(req),
    ...(ctx.setCookie.length ? { 'Set-Cookie': ctx.setCookie } : {}),
  };
  if (out && out.__raw) return send(res, 200, out.body, { 'Content-Type': out.type, ...extra, ...(out.headers || {}) });
  send(res, 200, out ?? { ok: true }, extra);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const PUBLIC = path.join(__dirname, '..', 'public');

function serveStatic(req, res, url) {
  let rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (rel === '/' || rel === '\\') rel = '/index.html';
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    return send(res, 404, 'Not found');
  res.writeHead(200, {
    'Content-Type': (MIME[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

async function dispatch(req, res) {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    const cors = corsHeaders(req);
    if (e instanceof HttpError) return send(res, e.status, { error: e.message, details: e.details }, cors);
    console.error(e);
    if (e && e.code === 'DB_WRITE_FAILED')
      return send(res, 503, { error: 'Your changes could not be saved to the database. Please try again.' }, cors);
    send(res, 500, { error: 'Something went wrong. Please try again.' }, cors);
  }
}

module.exports = { HttpError, route, auth, dispatch, rateLimitLogin };
