// Controllers (SDD "Route Handlers"). Thin: authenticate, authorize, call a service.
const db = require('../db');
const config = require('../config');
const { route, auth, rateLimitLogin, HttpError } = require('../http');
const { verifyToken } = require('../security');
const { seed } = require('../seed');
const authSvc = require('../services/auth');
const classesSvc = require('../services/classes');
const users = require('../services/users');
const assessment = require('../services/assessment');
const analytics = require('../services/analytics');
const review = require('../services/review');
const content = require('../services/content');
const ai = require('../services/ai');
const audit = require('../services/audit');

const cookie = (value, maxAge) =>
  `qm_token=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${config.secureCookies ? '; Secure' : ''}`;

// ---------- Module 1: authentication ----------
route('GET', '/api/auth/classes', () => ({ classes: db.classes.all().map((c) => ({ id: c.id, name: c.name })) }));
route('POST', '/api/auth/register', async (ctx) => {
  rateLimitLogin(ctx.ip);
  const { token, user } = await authSvc.register({ ...ctx.body, ip: ctx.ip });
  ctx.setCookie.push(cookie(token, config.tokenTtlSec));
  return { user };
});
route('POST', '/api/auth/login', async (ctx) => {
  rateLimitLogin(ctx.ip);
  const { token, user } = await authSvc.login({ ...ctx.body, ip: ctx.ip });
  ctx.setCookie.push(cookie(token, config.tokenTtlSec));
  return { user };
});
route('POST', '/api/auth/logout', (ctx) => {
  const payload = verifyToken(ctx.cookies.qm_token, config.jwtSecret);
  if (payload) {
    const user = db.users.get(payload.sub);
    if (user) audit.log('logout', { userId: user.id, ip: ctx.ip });
  }
  ctx.setCookie.push(cookie('', 0));
  return { ok: true };
});
route('GET', '/api/auth/me', auth.allowTemp(), (ctx) => ({ user: authSvc.publicUser(ctx.user) }));
route('PATCH', '/api/auth/profile', auth(), (ctx) => ({ user: authSvc.updateProfile(ctx.user, ctx.body) }));
route('POST', '/api/auth/change-password', auth.allowTemp(), async (ctx) => {
  const { token, user } = await authSvc.changePassword(ctx.user, ctx.body, ctx.ip);
  ctx.setCookie.push(cookie(token, config.tokenTtlSec));
  return { user };
});
route('POST', '/api/auth/forgot', (ctx) => authSvc.forgotPassword({ username: ctx.body.username, ip: ctx.ip }));

// ---------- Module 1: administrator ----------
route('GET', '/api/admin/users', auth('admin'), () => ({
  users: users.list(), classes: classesSvc.list(),
  teachers: db.users.filter((u) => u.role === 'teacher' && u.is_active).map((u) => ({ id: u.id, full_name: u.full_name })),
}));
route('POST', '/api/classes', auth('admin', 'teacher'), (ctx) => ({ class: classesSvc.create(ctx.user, ctx.body) }));
route('DELETE', '/api/classes/:id', auth('teacher', 'admin'), (ctx) => classesSvc.delete(ctx.user, ctx.params.id));
route('POST', '/api/admin/users', auth('admin'), (ctx) => users.create(ctx.user, ctx.body));
route('PATCH', '/api/admin/users/:id', auth('admin'), (ctx) => ({ user: users.update(ctx.user, ctx.params.id, ctx.body) }));
route('POST', '/api/admin/users/:id/status', auth('admin'), (ctx) => ({ user: users.setActive(ctx.user, ctx.params.id, !!ctx.body.active) }));
route('POST', '/api/admin/users/:id/reset-password', auth('admin'), (ctx) => users.resetPassword(ctx.user, ctx.params.id));
route('DELETE', '/api/admin/users/:id', auth('admin'), (ctx) => users.remove(ctx.user, ctx.params.id));
route('GET', '/api/admin/audit', auth('admin'), () => ({
  logs: db.audit.all().slice(-300).reverse().map(audit.describe),
}));
// POST /api/classes is handled by classesSvc.create above
route('GET', '/api/admin/system', auth('admin'), () => ({
  ai: ai.status(),
  counts: { users: db.users.all().length, attempts: db.attempts.all().length, flags: db.flags.all().length, audit: db.audit.all().length },
}));
route('POST', '/api/admin/system/ai-mode', auth('admin'), (ctx) => {
  const mode = ctx.body.mode;
  if (!['mock', 'outage', 'gemini'].includes(mode)) throw new HttpError(400, 'Unknown AI mode.');
  if (mode === 'gemini' && !config.gemini.key) throw new HttpError(400, 'Set GEMINI_API_KEY on the server to use the real AI.');
  db.settings().aiMode = mode;
  db.save();
  ai.resetBreaker();
  audit.log('ai_mode_changed', { userId: ctx.user.id, details: { mode } });
  return { ai: ai.status() };
});
route('POST', '/api/admin/reset-demo', auth('admin'), async (ctx) => {
  await seed();
  audit.log('demo_data_reset', { userId: ctx.user.id, ip: ctx.ip });
  return { ok: true, message: 'Demo data restored. Please log in again.' };
});

// ---------- Module 2: student ----------
route('GET', '/api/student/assessments', auth('student'), (ctx) => ({ assessments: assessment.listForStudent(ctx.user, ctx.query.classId) }));
route('POST', '/api/assessments/:id/start', auth('student'), (ctx) => assessment.start(ctx.user, ctx.params.id));
route('POST', '/api/attempts/:id/submit', auth('student'), (ctx) => assessment.submit(ctx.user, ctx.params.id, ctx.body.answers));
route('GET', '/api/student/attempts/:id', auth('student'), (ctx) => assessment.resultFor(ctx.user, ctx.params.id));
route('GET', '/api/student/profile', auth('student'), (ctx) => assessment.profile(ctx.user));
route('GET', '/api/student/join-requests', auth('student'), (ctx) => ({ requests: users.listStudentJoinRequests(ctx.user) }));
route('POST', '/api/student/join-requests', auth('student'), (ctx) => users.requestJoinClass(ctx.user, ctx.body.code));

// ---------- Module 2: teacher ----------
route('GET', '/api/teacher/classes', auth('teacher'), (ctx) => ({ classes: analytics.teacherClasses(ctx.user) }));
route('GET', '/api/teacher/classes/:id/join-requests', auth('teacher'), (ctx) => ({
  requests: users.listClassJoinRequests(ctx.user, ctx.params.id),
  join_code: users.getClassCode(ctx.params.id),
}));
route('PATCH', '/api/teacher/join-requests/:id', auth('teacher'), (ctx) => users.respondJoinRequest(ctx.user, ctx.params.id, ctx.body.action));
route('GET', '/api/teacher/classes/:id/results', auth('teacher'), (ctx) => analytics.classResults(ctx.user, ctx.params.id, ctx.query.assessmentId));
route('GET', '/api/teacher/classes/:id/students/:sid', auth('teacher'), (ctx) => analytics.studentDetail(ctx.user, ctx.params.id, ctx.params.sid, ctx.query.assessmentId));
route('PATCH', '/api/teacher/flags/:id', auth('teacher'), (ctx) => ({ flag: review.reviewFlag(ctx.user, ctx.params.id, ctx.body) }));
route('PATCH', '/api/teacher/recommendations/:id', auth('teacher'), (ctx) => ({ recommendation: review.reviewRecommendation(ctx.user, ctx.params.id, ctx.body) }));
route('GET', '/api/teacher/classes/:id/compare', auth('teacher'), (ctx) => analytics.compare(ctx.user, ctx.params.id, ctx.query.pre, ctx.query.post));
route('GET', '/api/teacher/classes/:id/export.csv', auth('teacher'), (ctx) => ({
  __raw: true, type: 'text/csv; charset=utf-8',
  headers: { 'Content-Disposition': 'attachment; filename="quizmap-pre-post-report.csv"' },
  body: analytics.exportCsv(ctx.user, ctx.params.id, ctx.query.pre, ctx.query.post),
}));

// ---------- Module 3: content ----------
route('GET', '/api/competencies', auth(), () => ({ competencies: db.competencies.all(), taxonomy: db.taxonomy.all() }));
route('GET', '/api/items', auth('teacher', 'admin'), (ctx) => ({
  items: content.listItems(ctx.user, { competency_id: ctx.query.competency, assessment_id: ctx.query.assessment }),
  assessments: content.allowedAssessments(ctx.user).map(content.presentAssessment),
  classes: content.allowedClasses(ctx.user).map((c) => ({ id: c.id, name: c.name })),
}));
route('POST', '/api/items/suggest-tags', auth('teacher', 'admin'), async (ctx) => {
  const result = await ai.suggestMisconceptionTags(ctx.body || {});
  if (!result.ok) throw new HttpError(503, result.reason || 'AI tag suggestion unavailable.');
  return result;
});
route('POST', '/api/items', auth('teacher', 'admin'), (ctx) => ({ item: content.createItem(ctx.user, ctx.body) }));
route('PUT', '/api/items/:id', auth('teacher', 'admin'), (ctx) => ({ item: content.updateItem(ctx.user, ctx.params.id, ctx.body) }));
route('DELETE', '/api/items/:id', auth('teacher', 'admin'), (ctx) => content.deleteItem(ctx.user, ctx.params.id));
route('POST', '/api/assessments', auth('teacher', 'admin'), (ctx) => ({ assessment: content.createAssessment(ctx.user, ctx.body) }));
route('POST', '/api/assessments/generate-ai', auth('teacher', 'admin'), async (ctx) => {
  const b = ctx.body || {};
  const generated = await ai.generateQuizItems({
    competency_id: b.competency_id,
    count: b.count,
    item_type: b.item_type,
    topic_hint: b.topic_hint,
    source_text: b.source_text,
    attachments: b.attachments,
  });
  if (!generated.ok) throw new HttpError(503, generated.reason || 'AI quiz generation unavailable.');
  const assessment = content.createAssessment(ctx.user, {
    title: b.title,
    type: b.type || 'practice',
    class_id: b.class_id,
    description: b.description || (b.topic_hint ? `AI-generated quiz: ${String(b.topic_hint).trim().slice(0, 200)}` : 'AI-generated quiz'),
    is_open: b.is_open === true,
    show_results: b.show_results !== false,
  });
  const createdItems = [];
  for (const item of generated.items) {
    createdItems.push(content.createItem(ctx.user, { ...item, assessment_id: assessment.id }));
  }
  return { assessment: content.presentAssessment(db.assessments.get(assessment.id)), items: createdItems, source: generated.source };
});
route('GET', '/api/assessments/:id/details', auth('teacher', 'admin'), (ctx) => content.assessmentDetails(ctx.user, ctx.params.id));
route('PATCH', '/api/assessments/:id', auth('teacher', 'admin'), (ctx) => ({ assessment: content.updateAssessment(ctx.user, ctx.params.id, ctx.body) }));
route('PATCH', '/api/assessments/:id/status', auth('teacher', 'admin'), (ctx) => ({ assessment: content.setAssessmentOpen(ctx.user, ctx.params.id, ctx.body.is_open) }));
route('PATCH', '/api/assessments/:id/results-visibility', auth('teacher', 'admin'), (ctx) => ({ assessment: content.setAssessmentResultsVisible(ctx.user, ctx.params.id, ctx.body.show_results) }));
