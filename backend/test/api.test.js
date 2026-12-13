// End-to-end checks of SRS/SDD rules against a real server process with a throwaway database.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qm-')), 'db.json');
let server;

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body) {
    const res = await fetch(BASE + url, {
      method, headers: { 'Content-Type': 'application/json', Cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }
  get(u) { return this.call('GET', u); }
  post(u, b) { return this.call('POST', u, b || {}); }
  patch(u, b) { return this.call('PATCH', u, b); }
  del(u) { return this.call('DELETE', u); }
  async login(username, password) { return this.post('/api/auth/login', { username, password }); }
}
const as = async (u, p) => { const c = new Client(); const r = await c.login(u, p); assert.equal(r.status, 200, `login ${u}`); return c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function enrollViaAdmin(admin, username, classId) {
  const u = (await admin.get('/api/admin/users')).body.users.find((x) => x.username === username);
  assert.ok(u, `user ${username} exists`);
  const r = await admin.patch(`/api/admin/users/${u.id}`, { class_id: classId });
  assert.equal(r.status, 200);
}

test.before(async () => {
  server = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE: DB, LOGIN_RATE_LIMIT: '1000' }, stdio: 'pipe' });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('running at') && resolve());
    server.on('error', reject);
    setTimeout(() => reject(new Error('server did not start')), 20000);
  });
});
test.after(() => server && server.kill());

// ---------------- pure logic ----------------
test('item generators: exactly one correct answer, and it satisfies the equations', () => {
  const F = require('../src/data/itemFactory');
  let n = 0;
  for (const form of ['PRE_FORM', 'POST_FORM', 'PRACTICE_FORM']) for (const [fn, p] of F[form]) {
    const it = F[fn](p); n++;
    assert.equal(it.options.filter((o) => o.correct).length, 1);
    const s = it.solution;
    (s.eqs || []).forEach(([a, b, c]) => assert.ok(Math.abs(a * s.x + b * s.y - c) < 1e-9, `${fn} ${JSON.stringify(p)}`));
    (s.lines || []).forEach(([m, c]) => assert.ok(Math.abs(m * s.x + c - s.y) < 1e-9));
  }
  assert.equal(n, 28);
});

test('Hake gain: (post-pre)/(100-pre); undefined at pre=100', () => {
  const { hakeGain, gainCategory } = require('../src/services/analytics');
  assert.equal(hakeGain(40, 70), 0.5);
  assert.equal(hakeGain(50, 40), -0.2);
  assert.equal(hakeGain(100, 100), null);
  assert.deepEqual([0.7, 0.5, 0.29, null].map(gainCategory), ['high', 'medium', 'low', 'n/a']);
});

test('diagnostic engine: one wrong answer = "single" (weak); repeated tag = "pattern"', () => {
  const { diagnose } = require('../src/services/diagnostic');
  const items = ['a', 'b', 'c'].map((id) => ({ id, options: [{ id: 'A', correct: true }, { id: 'B', correct: false, misconception_code: 'ORDER_SWAP' }] }));
  const one = diagnose(items, [{ item_id: 'a', selected_option_id: 'B', is_correct: false }, { item_id: 'b', selected_option_id: 'A', is_correct: true }]);
  assert.equal(one.length, 1); assert.equal(one[0].confidence, 'single');
  const two = diagnose(items, [{ item_id: 'a', selected_option_id: 'B', is_correct: false }, { item_id: 'c', selected_option_id: 'B', is_correct: false }]);
  assert.ok(two.every((f) => f.confidence === 'pattern' && f.evidence_count === 2));
  assert.equal(diagnose(items, [{ item_id: 'a', selected_option_id: null, is_correct: false }]).length, 0, 'blank answers never flag');
});

test('AI prompt contains no student identity', () => {
  const { buildPrompt } = require('../src/services/ai');
  const p = buildPrompt({ item: { stem: 'Solve.', system: ['x + y = 3'] }, chosenText: '(1, 2)', taxonomy: { label: 'L', description: 'D' } });
  assert.ok(!/student\d|Juan|username|class/i.test(p));
});

// ---------------- UC-1.1 login / security ----------------
test('UC-1.1: wrong password, then role-based dashboards, then logout', async () => {
  const c = new Client();
  assert.equal((await c.login('student1', 'nope')).status, 401);
  const ok = await c.login('student1', 'student123');
  assert.equal(ok.status, 200); assert.equal(ok.body.user.role, 'student');
  assert.equal((await c.get('/api/auth/me')).body.user.username, 'student1');
  assert.equal(JSON.stringify(ok.body).includes('password_hash'), false, 'no password data leaks');
  await c.post('/api/auth/logout'); c.cookie = '';
  assert.equal((await c.get('/api/auth/me')).status, 401);
});

test('student registration creates a student account, rejects duplicates, and enforces student role', async () => {
  const c = new Client();

  const badPass = await c.post('/api/auth/register', { full_name: 'Reg Student', username: 'regstudent', email: 'reg@school.edu', password: '123' });
  assert.equal(badPass.status, 400);

  const reg = await c.post('/api/auth/register', {
    full_name: 'Reg Student', username: 'regstudent', email: 'reg@school.edu',
    password: 'regpass123', role: 'admin',
  });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.user.role, 'student');
  assert.equal(reg.body.user.class_id, null);
  assert.deepEqual(reg.body.user.classes, []);

  const me = await c.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, 'regstudent');

  const assRes = await c.get('/api/student/assessments');
  assert.equal(assRes.status, 200);
  assert.deepEqual(assRes.body.assessments, []);

  const dup = await new Client().post('/api/auth/register', {
    full_name: 'Dup Student', username: 'regstudent', email: 'other@school.edu', password: 'regpass123',
  });
  assert.equal(dup.status, 409);
});

test('UC-1.1 E3: 5 failed attempts lock the account (even for the right password)', async () => {
  const c = new Client();
  for (let i = 0; i < 4; i++) assert.equal((await c.login('regstudent', 'bad')).status, 401);
  assert.equal((await c.login('regstudent', 'bad')).status, 423);
  assert.equal((await c.login('regstudent', 'regpass123')).status, 423);
});

test('UC-1.2: admin manages accounts; duplicates rejected; deactivated users are blocked (E2)', async () => {
  const admin = await as('admin', 'admin123');
  const created = await admin.post('/api/admin/users', { full_name: 'Test Student', username: 'tester1', email: 'tester1@demo.school.ph', role: 'student' });
  assert.equal(created.status, 200); assert.ok(created.body.temp_password);
  const dup = await admin.post('/api/admin/users', { full_name: 'Other', username: 'TESTER1', email: 'other@demo.school.ph', role: 'student' });
  assert.equal(dup.status, 409);
  assert.equal((await admin.post('/api/admin/users', { full_name: '', username: 'x', email: 'bad', role: 'student' })).status, 400);
  const id = created.body.user.id;
  assert.equal((await new Client().login('tester1', created.body.temp_password)).status, 200);
  await admin.post(`/api/admin/users/${id}/status`, { active: false });
  assert.equal((await new Client().login('tester1', created.body.temp_password)).status, 403);
  assert.equal((await admin.post(`/api/admin/users/${admin.userId || id}/status`, { active: true })).status, 200);
});

test('RBAC: each role is limited to its own functions', async () => {
  const student = await as('student2', 'student123');
  const teacher = await as('teacher1', 'teacher123');
  assert.equal((await student.get('/api/admin/users')).status, 403);
  assert.equal((await student.get('/api/teacher/classes')).status, 403);
  assert.equal((await teacher.get('/api/admin/users')).status, 403);
  assert.equal((await teacher.get('/api/student/assessments')).status, 403);
  assert.equal((await new Client().get('/api/student/assessments')).status, 401);
});

// ---------------- UC-2.1 take assessment ----------------
let post, attemptId, items;
test('UC-2.1: student starts unenrolled with seeded join request; teacher approval unlocks assessments; answer key never sent', async () => {
  const s = await as('student1', 'student123');
  assert.equal((await s.get('/api/student/assessments')).body.assessments.length, 0, 'unenrolled initially');

  const t = await as('teacher1', 'teacher123');
  const cls = (await t.get('/api/teacher/classes')).body.classes[0];
  const reqs = (await t.get(`/api/teacher/classes/${cls.id}/join-requests`)).body.requests;
  const pending = reqs.find((r) => r.student_username === 'student1' && r.status === 'pending');
  assert.ok(pending, 'seeded pending join request exists for student1');
  assert.equal((await t.patch(`/api/teacher/join-requests/${pending.id}`, { action: 'approve' })).status, 200);

  const list = (await s.get('/api/student/assessments')).body.assessments;
  assert.equal(list.length, 3);
  const closed = list.find((a) => !a.is_open);
  assert.equal((await s.post(`/api/assessments/${closed.id}/start`)).status, 409);
  post = list.find((a) => a.type === 'posttest');
  assert.equal(post.attempt, null);
  const started = await s.post(`/api/assessments/${post.id}/start`);
  assert.equal(started.status, 200);
  const raw = JSON.stringify(started.body);
  assert.ok(!/"correct"\s*:|misconception_code|"solution"\s*:/.test(raw), 'key leaked to the browser');
  attemptId = started.body.attempt_id; items = started.body.items;
  assert.equal(items.length, 12);
});

test('UC-2.1 + SRS Reliability: AI outage never blocks scoring; fallback feedback is shown; retry is idempotent', async () => {
  const admin = await as('admin', 'admin123');
  assert.equal((await admin.post('/api/admin/system/ai-mode', { mode: 'outage' })).status, 200);
  const s = await as('student1', 'student123');
  const answers = {}; items.forEach((it, i) => { answers[it.id] = it.options[i % 2].id; }); // arbitrary picks
  const first = await s.post(`/api/attempts/${attemptId}/submit`, { answers });
  assert.equal(first.status, 200);
  assert.equal(first.body.attempt.status, 'evaluated');
  assert.equal(first.body.attempt.total_possible, 12);
  await sleep(500);
  const again = await s.post(`/api/attempts/${attemptId}/submit`, { answers: {} }); // E2: client retries
  assert.equal(again.status, 200);
  assert.equal(again.body.attempt.percentage, first.body.attempt.percentage, 'retry must not rescore');
  const result = (await s.get(`/api/student/attempts/${attemptId}`)).body;
  assert.equal(result.ai.unavailable, true);
  assert.ok(result.review.every((r) => r.ai_explanation === null), 'no AI text during outage');
  assert.ok(result.review.filter((r) => !r.is_correct).every((r) => r.hint), 'static hint always present');
  assert.equal((await s.post(`/api/assessments/${post.id}/start`)).status, 409, 'cannot retake');
  await admin.post('/api/admin/system/ai-mode', { mode: 'mock' });
});

test('Students see only their own attempts', async () => {
  const other = await as('student3', 'student123');
  assert.equal((await other.get(`/api/student/attempts/${attemptId}`)).status, 404);
});

test('UC-1.2: admin can delete an empty user, but cannot delete a user with attempts or themselves', async () => {
  const admin = await as('admin', 'admin123');
  const dummy = await admin.post('/api/admin/users', { full_name: 'Dummy User', username: 'dummydelete', email: 'dummydelete@demo.school.ph', role: 'student' });
  assert.equal(dummy.status, 200);
  const delDummy = await admin.del(`/api/admin/users/${dummy.body.user.id}`);
  assert.equal(delDummy.status, 200);

  const me = (await admin.get('/api/auth/me')).body.user;
  const delSelf = await admin.del(`/api/admin/users/${me.id}`);
  assert.equal(delSelf.status, 400);

  const allUsers = (await admin.get('/api/admin/users')).body.users;
  const s1 = allUsers.find((u) => u.username === 'student1');
  const delS1 = await admin.del(`/api/admin/users/${s1.id}`);
  assert.equal(delS1.status, 400);
  assert.match(delS1.body.error, /submitted assessments/i);
});

// ---------------- UC-2.2 review class results ----------------
test('UC-2.2: teacher sees own class only; student detail, flags, and AI-vs-rule-based data', async () => {
  const t = await as('teacher1', 'teacher123');
  const classes = (await t.get('/api/teacher/classes')).body.classes;
  assert.equal(classes.length, 1);
  const cls = classes[0];
  const pre = cls.assessments.find((a) => a.type === 'pretest');
  const s1 = await as('student1', 'student123');
  const startedPre = (await s1.post(`/api/assessments/${pre.id}/start`)).body;
  await s1.post(`/api/attempts/${startedPre.attempt_id}/submit`, { answers: {} });
  const res = (await t.get(`/api/teacher/classes/${cls.id}/results?assessmentId=${pre.id}`)).body;
  assert.equal(res.summary.completed, 1);
  assert.ok(res.least_learned.length >= 0 && res.competencies.length === 4);

  const t2 = await as('teacher2', 'teacher123');
  assert.equal((await t2.get(`/api/teacher/classes/${cls.id}/results?assessmentId=${pre.id}`)).status, 403, 'other teacher blocked');
  const clsB = (await t2.get('/api/teacher/classes')).body.classes[0];
  assert.notEqual(clsB.id, cls.id);
});

test('Human-in-the-loop: override needs a reason, hides the flag from the student; recommendations need approval', async () => {
  const t = await as('teacher1', 'teacher123');
  const cls = (await t.get('/api/teacher/classes')).body.classes[0];
  const postA = cls.assessments.find((a) => a.type === 'posttest');
  const s1 = (await t.get(`/api/teacher/classes/${cls.id}/results?assessmentId=${postA.id}`)).body.students.find((x) => x.name === 'Juan Dela Cruz');
  assert.equal(s1.status, 'completed', 'live submission appears on the teacher dashboard');
  const d = (await t.get(`/api/teacher/classes/${cls.id}/students/${s1.id}?assessmentId=${postA.id}`)).body;

  const student = await as('student1', 'student123');
  const before = (await student.get(`/api/student/attempts/${attemptId}`)).body;
  assert.equal(before.recommendations.length, 0, 'drafts are hidden from the student');

  assert.ok(d.flags.length > 0 && d.recommendations.length > 0, 'precondition: flags + draft recommendations exist');
  {
    const f = d.flags[0];
    assert.equal(f.status, 'advisory');
    assert.equal((await t.patch(`/api/teacher/flags/${f.id}`, { status: 'overridden', notes: '' })).status, 400);
    assert.equal((await t.patch(`/api/teacher/flags/${f.id}`, { status: 'overridden', notes: 'Careless slip' })).status, 200);
    const after = (await student.get(`/api/student/attempts/${attemptId}`)).body;
    const row = after.review.find((r) => r.stem === f.item.stem);
    assert.equal(row.ai_explanation, null); assert.equal(row.confirmed_misconception, null);
  }
  {
    const rec = d.recommendations[0];
    assert.equal((await t.patch(`/api/teacher/recommendations/${rec.id}`, { action: 'edit', text: 'Redo problems 1-3 on graphing.' })).status, 200);
    const after = (await student.get(`/api/student/attempts/${attemptId}`)).body;
    assert.ok(after.recommendations.some((r) => r.text === 'Redo problems 1-3 on graphing.'));
  }
  // student cannot call teacher review endpoints
  assert.equal((await student.patch('/api/teacher/flags/x', { status: 'confirmed' })).status, 403);
});

test('Review decisions and sessions are recorded in the audit log', async () => {
  const admin = await as('admin', 'admin123');
  const logs = (await admin.get('/api/admin/audit')).body.logs.map((l) => l.action);
  for (const a of ['login_success', 'login_failed', 'account_locked', 'user_created', 'attempt_submitted', 'ai_mode_changed', 'logout']) assert.ok(logs.includes(a), a);
});

test('Student learning profile returns history and competency progress', async () => {
  const s = await as('student1', 'student123');
  const prof = await s.get('/api/student/profile');
  assert.equal(prof.status, 200);
  assert.ok(Array.isArray(prof.body.history));
  assert.ok(prof.body.latest);
  assert.ok(Array.isArray(prof.body.latest.competencies));
  assert.equal(prof.body.latest.competencies.length, 4);
});

test('Admin can reset demo data via /api/admin/reset-demo', async () => {
  const admin = await as('admin', 'admin123');
  const reset = await admin.post('/api/admin/reset-demo');
  assert.equal(reset.status, 200);
  assert.equal(reset.body.ok, true);
  // Database was reset with fresh IDs, so re-authenticating is expected (per UI design)
  const newAdmin = await as('admin', 'admin123');
  const logs = (await newAdmin.get('/api/admin/audit')).body.logs.map((l) => l.action);
  assert.ok(logs.includes('demo_data_reset'));
});

// ---------------- Module 3 ----------------
test('3.2: pre/post comparison uses Hake gain and exports CSV', async () => {
  const admin = await as('admin', 'admin123');
  const t = await as('teacher1', 'teacher123');
  const cls = (await t.get('/api/teacher/classes')).body.classes[0];
  await enrollViaAdmin(admin, 'student1', cls.id);
  const pre = cls.assessments.find((a) => a.type === 'pretest'), post = cls.assessments.find((a) => a.type === 'posttest');
  const s1 = await as('student1', 'student123');
  const stPre = (await s1.post(`/api/assessments/${pre.id}/start`)).body;
  await s1.post(`/api/attempts/${stPre.attempt_id}/submit`, { answers: {} });
  const postItems = (await t.get(`/api/items?assessment=${post.id}`)).body.items;
  const stPost = (await s1.post(`/api/assessments/${post.id}/start`)).body;
  const postAns = Object.fromEntries(postItems.map((it) => [it.id, it.options.find((o) => o.correct).id]));
  await s1.post(`/api/attempts/${stPost.attempt_id}/submit`, { answers: postAns });

  const c = (await t.get(`/api/teacher/classes/${cls.id}/compare?pre=${pre.id}&post=${post.id}`)).body;
  assert.equal(c.empty, false);
  assert.ok(c.summary.paired >= 1);
  const r = c.students[0];
  assert.equal(r.gain, Math.round(((r.post - r.pre) / (100 - r.pre)) * 1000) / 1000);
  assert.ok(c.summary.post_avg > c.summary.pre_avg, 'seeded class improves');
  const csv = await fetch(`${BASE}/api/teacher/classes/${cls.id}/export.csv?pre=${pre.id}&post=${post.id}`, { headers: { Cookie: t.cookie } });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(await csv.text(), /Hake gain/);
});

test('3.1: item bank validation + items are locked once attempts exist', async () => {
  const t = await as('teacher1', 'teacher123');
  const { items, assessments, classes } = (await t.get('/api/items')).body;
  assert.equal(items.length, 28, 'teacher1 sees only their own class items');
  const comp = (await t.get('/api/competencies')).body.competencies[0];
  const bad = await t.call('POST', '/api/items', { assessment_id: assessments[0].id, competency_id: comp.id, stem: 'Short', options: [] });
  assert.equal(bad.status, 400);
  const good = { assessment_id: assessments[0].id, competency_id: comp.id, stem: 'Where do y = x and y = -x + 4 intersect?', system: ['y = x', 'y = -x + 4'], points: 1,
    options: [{ text: '(2, 2)', correct: true }, { text: '(4, 0)', code: 'INTERCEPT_AS_SOLUTION' }, { text: '(0, 4)', code: 'INTERCEPT_AS_SOLUTION' }] };
  assert.equal((await t.call('POST', '/api/items', good)).status, 409, 'assessment already has attempts');
  const lockedItem = items.find((i) => i.assessment_id === assessments[0].id);
  assert.equal((await t.call('DELETE', `/api/items/${lockedItem.id}`)).status, 409, 'cannot delete item from locked assessment');

  const emptyAsm = await t.call('POST', '/api/assessments', { title: 'Empty Practice Set', type: 'practice', class_id: classes[0].id });
  assert.equal(emptyAsm.status, 200);
  const student = await as('student1', 'student123');
  assert.equal((await student.post(`/api/assessments/${emptyAsm.body.assessment.id}/start`)).status, 409, 'cannot start an assessment with no items');

  // Teacher can create a new assessment, add & delete an item, and toggle open/closed
  const createdAsm = await t.call('POST', '/api/assessments', { title: 'Practice Set 2', type: 'practice', class_id: classes[0].id, is_open: false });
  assert.equal(createdAsm.status, 200);
  const asmId = createdAsm.body.assessment.id;
  const addedItem = await t.call('POST', '/api/items', { ...good, assessment_id: asmId });
  assert.equal(addedItem.status, 200);
  assert.equal((await t.call('PATCH', `/api/assessments/${asmId}/status`, { is_open: true })).body.assessment.is_open, true);
  assert.equal((await t.call('DELETE', `/api/items/${addedItem.body.item.id}`)).status, 200);
});

// ---------------- Dec 2026 fixes ----------------
test('Register: name must not contain digits; password needs 8+ chars with a letter and a number', async () => {
  const c = new Client();
  const base = { full_name: 'Maria Clara', username: 'maria.c', email: 'maria.c@demo.school.ph', password: 'Sunshine42' };
  const n = await c.post('/api/auth/register', { ...base, full_name: 'Maria 123' });
  assert.equal(n.status, 400); assert.ok(n.body.details.full_name);
  const p = await c.post('/api/auth/register', { ...base, password: 'abcdefgh' });
  assert.equal(p.status, 400); assert.match(p.body.details.password, /number/);
  assert.equal((await c.post('/api/auth/register', { ...base, password: 'short1' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { ...base, full_name: "Jo-Ann O'Neil Jr." })).status, 200);
});

test('Admin reset forces a password change; old sessions die; profile + change-password work', async () => {
  const admin = await as('admin', 'admin123');
  const stu = await as('student2', 'student123');
  const users = (await admin.get('/api/admin/users')).body.users;
  const id = users.find((u) => u.username === 'student2').id;
  const temp = (await admin.post(`/api/admin/users/${id}/reset-password`)).body.temp_password;
  assert.equal((await stu.get('/api/auth/me')).status, 401, 'old session is signed out');

  const s = new Client();
  const r = await s.login('student2', temp);
  assert.equal(r.status, 200); assert.equal(r.body.user.must_change_password, true);
  assert.equal((await s.get('/api/student/assessments')).status, 403, 'gated until the password is changed');
  assert.equal((await s.get('/api/auth/me')).status, 200);
  assert.equal((await s.post('/api/auth/change-password', { current_password: 'wrong', new_password: 'Newpass123' })).status, 400);
  assert.equal((await s.post('/api/auth/change-password', { current_password: temp, new_password: 'weak' })).status, 400);
  const ok = await s.post('/api/auth/change-password', { current_password: temp, new_password: 'Newpass123' });
  assert.equal(ok.status, 200); assert.equal(ok.body.user.must_change_password, false);
  assert.equal((await s.get('/api/student/assessments')).status, 200);

  const prof = await s.patch('/api/auth/profile', { full_name: 'Student Two', email: 'student2.new@demo.school.ph' });
  assert.equal(prof.status, 200); assert.equal(prof.body.user.full_name, 'Student Two');
  assert.equal((await s.patch('/api/auth/profile', { full_name: 'Bad 9' })).status, 400);
  assert.equal((await new Client().login('student2', 'Newpass123')).status, 200);
});

test('Classes can be created by admin and by teacher; audit log is readable', async () => {
  const admin = await as('admin', 'admin123');
  const { teachers } = (await admin.get('/api/admin/users')).body;
  const a = await admin.post('/api/classes', { name: 'Grade 8 - St. Mark', teacher_id: teachers[0].id });
  assert.equal(a.status, 200); assert.equal(a.body.class.teacher_name, teachers[0].full_name);
  assert.equal((await admin.post('/api/classes', { name: 'grade 8 - st. mark' })).status, 400, 'duplicate name');
  const t = await as('teacher1', 'teacher123');
  const b = await t.post('/api/classes', { name: 'Grade 8 - St. John' });
  assert.equal(b.status, 200);
  assert.ok((await t.get('/api/teacher/classes')).body.classes.some((c) => c.name === 'Grade 8 - St. John'));
  assert.equal((await (await as('student1', 'student123')).post('/api/classes', { name: 'Nope Class' })).status, 403);

  const logs = (await admin.get('/api/admin/audit')).body.logs;
  const created = logs.find((l) => l.action === 'class_created');
  assert.equal(created.target, 'Grade 8 - St. John'); assert.ok(created.actor.name);
  assert.ok(logs.every((l) => !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(l.detail + (l.target || ''))), 'no raw ids shown');
});

test('True/False and fill-in-the-blank items are authored, scored and reviewed', async () => {
  const t = await as('teacher1', 'teacher123');
  const cls = (await t.get('/api/teacher/classes')).body.classes[0];
  const comp = (await t.get('/api/competencies')).body.competencies[0];
  const asm = (await t.post('/api/assessments', { title: 'Mixed Types Quiz', type: 'practice', class_id: cls.id })).body.assessment;
  const tf = await t.post('/api/items', { type: 'true_false', assessment_id: asm.id, competency_id: comp.id, stem: 'The point (2, 1) satisfies x + y = 3.', options: [{ text: 'True', correct: true }, { text: 'False' }] });
  assert.equal(tf.status, 200);
  assert.equal((await t.post('/api/items', { type: 'true_false', assessment_id: asm.id, competency_id: comp.id, stem: 'Bad true/false options here.', options: [{ text: 'Yes', correct: true }, { text: 'No' }] })).status, 400);
  const fb = await t.post('/api/items', { type: 'fill_blank', assessment_id: asm.id, competency_id: comp.id, stem: 'Solve x + y = 5 and x - y = 1. Give (x, y).', system: ['x + y = 5', 'x - y = 1'],
    options: [{ text: '(3, 2)', correct: true }, { text: 'x=3, y=2', correct: true }, { text: '(2, 3)', code: 'ORDER_SWAP' }] });
  assert.equal(fb.status, 200, JSON.stringify(fb.body));

  const s = await as('student1', 'student123');
  const started = (await s.post(`/api/assessments/${asm.id}/start`)).body;
  const sItems = started.items;
  assert.deepEqual(sItems.find((i) => i.type === 'fill_blank').options, [], 'accepted answers are not sent to the browser');
  const tfItem = sItems.find((i) => i.type === 'true_false'), fbItem = sItems.find((i) => i.type === 'fill_blank');
  const trueOpt = tfItem.options.find((o) => o.text === 'True').id;
  const sub = await s.post(`/api/attempts/${started.attempt_id}/submit`, { answers: { [tfItem.id]: trueOpt, [fbItem.id]: ' ( 2 , 3 ) ' } });
  assert.equal(sub.status, 200);
  assert.equal(sub.body.attempt.raw_score, 1, 'T/F correct, swapped pair wrong');
  const rv = sub.body.review.find((x) => x.position === 2);
  assert.equal(rv.chosen, '( 2 , 3 )'); assert.equal(rv.is_correct, false);

  // the same answer typed another way is accepted
  assert.equal(require('../src/services/answers').sameAnswer('( 3 , 2 )', '3,2'), true);
  assert.equal(require('../src/services/answers').sameAnswer('0.5', '1/2'), true);
  // flag raised from the known wrong pattern, and teacher sees the class result right away
  const res = (await t.get(`/api/teacher/classes/${cls.id}/results?assessmentId=${asm.id}`)).body;
  assert.ok(!res.empty, 'class results include the new attempt immediately');
});

test('bugfixes: full_name rejects numbers, class section creation, TF/FIB items, and unanswered review', async () => {
  const c = new Client();
  const clsRes = await c.get('/api/auth/classes');
  const chosenClass = clsRes.body.classes[0];

  // Full name with numbers rejected
  const badName = await c.post('/api/auth/register', {
    full_name: 'Student 123', username: 'numstudent', email: 'num@school.edu', password: 'Password1!', class_id: chosenClass.id,
  });
  assert.equal(badName.status, 400);
  assert.ok(badName.body.details.full_name);

  // Teacher & Admin can create class sections
  const teacher = await as('teacher1', 'teacher123');
  const teacherUser = (await teacher.get('/api/auth/me')).body.user;
  const tCls = await teacher.post('/api/classes', { name: 'Grade 8 - St. Andrew', school_year: '2026-2027' });
  assert.equal(tCls.status, 200);
  assert.equal(tCls.body.class.teacher_id, teacherUser.id);

  const admin = await as('admin', 'admin123');
  const aCls = await admin.post('/api/classes', { name: 'Grade 8 - St. Jude', teacher_id: teacherUser.id });
  assert.equal(aCls.status, 200);

  // True/False & Fill-in-the-Blank items + unanswered questions in teacher review
  const comp = (await teacher.get('/api/competencies')).body.competencies[0];
  const asm = (await teacher.post('/api/assessments', { title: 'Mixed Types Quiz', type: 'practice', class_id: chosenClass.id, is_open: true })).body.assessment;

  const tfItem = (await teacher.post('/api/items', {
    assessment_id: asm.id, competency_id: comp.id, item_type: 'true_false',
    stem: 'Two parallel lines have no intersection point.',
    options: [{ text: 'True', correct: true }, { text: 'False', correct: false }],
  })).body.item;
  assert.equal(tfItem.item_type, 'true_false');

  const fibItem = (await teacher.post('/api/items', {
    assessment_id: asm.id, competency_id: comp.id, item_type: 'fill_blank',
    stem: 'What is the intersection of x + y = 6 and x - y = 2?',
    correct_answer: '(4, 2)',
  })).body.item;
  assert.equal(fibItem.item_type, 'fill_blank');

  const unansItem = (await teacher.post('/api/items', {
    assessment_id: asm.id, competency_id: comp.id, item_type: 'fill_blank',
    stem: 'Leave this question blank to test unanswered review.',
    correct_answer: '5',
  })).body.item;

  const stu = await as('student1', 'student123');
  const stuUser = (await stu.get('/api/auth/me')).body.user;
  const started = (await stu.post(`/api/assessments/${asm.id}/start`)).body;
  assert.equal(started.items.length, 3);
  assert.equal(started.items[1].correct_answer, undefined, 'correct_answer is never sent to student');

  // Answer TF and FIB (with different spacing), leave 3rd unanswered
  const sub = (await stu.post(`/api/attempts/${started.attempt_id}/submit`, {
    answers: { [tfItem.id]: tfItem.options[0].id, [fibItem.id]: ' (4,2) ' },
  })).body;
  assert.equal(sub.attempt.raw_score, 2);
  assert.equal(sub.attempt.total_possible, 3);

  // Teacher review includes all 3 questions, including the unanswered one
  const detail = (await teacher.get(`/api/teacher/classes/${chosenClass.id}/students/${stuUser.id}?assessmentId=${asm.id}`)).body;
  assert.equal(detail.review.length, 3);
  const unansReview = detail.review.find((r) => r.item_id === unansItem.id);
  assert.equal(unansReview.unanswered, true);
  assert.equal(unansReview.chosen, null);

  // Register as teacher
  const regT = await new Client().post('/api/auth/register', {
    full_name: 'New Teacher', username: 'newteacher', email: 'newteacher@school.edu', password: 'Password1!', role: 'teacher',
  });
  assert.equal(regT.status, 200);
  assert.equal(regT.body.user.role, 'teacher');

  // Student profile update & password change
  const updProf = await stu.patch('/api/auth/profile', { full_name: 'Juan Updated' });
  assert.equal(updProf.status, 200);
  assert.equal(updProf.body.user.full_name, 'Juan Updated');

  // Teacher hides results for assessment -> student sees results_hidden
  const visRes = await teacher.patch(`/api/assessments/${asm.id}/results-visibility`, { show_results: false });
  assert.equal(visRes.status, 200);
  assert.equal(visRes.body.assessment.show_results, false);
  const hiddenView = await stu.get(`/api/student/attempts/${started.attempt_id}`);
  assert.equal(hiddenView.body.results_hidden, true);

  // Join another class via join code + teacher approval
  const joinInfo = await teacher.get(`/api/teacher/classes/${tCls.body.class.id}/join-requests`);
  const code = joinInfo.body.join_code;
  assert.ok(code);
  const reqJoin = await stu.post('/api/student/join-requests', { code });
  assert.equal(reqJoin.status, 200);
  const approveJoin = await teacher.patch(`/api/teacher/join-requests/${reqJoin.body.request.id}`, { action: 'approve' });
  assert.equal(approveJoin.status, 200);
  assert.equal(approveJoin.body.request.status, 'approved');
});

test('Teacher can delete an empty class, but cannot delete classes with enrolled students or owned by others', async () => {
  const admin = await as('admin', 'admin123');
  const t1 = await as('teacher1', 'teacher123');
  const t2 = await as('teacher2', 'teacher123');

  const populated = (await t1.get('/api/teacher/classes')).body.classes.find((c) => c.student_count > 0);
  const blocked = await t1.del(`/api/classes/${populated.id}`);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /enrolled students/i);

  const emptyCls = (await t1.post('/api/classes', { name: `Empty Section ${Date.now()}`, grade_level: 8, school_year: '2026-2027' })).body.class;
  assert.equal((await t2.del(`/api/classes/${emptyCls.id}`)).status, 403);

  const deleted = await t1.del(`/api/classes/${emptyCls.id}`);
  assert.equal(deleted.status, 200);

  const after = (await t1.get('/api/teacher/classes')).body.classes;
  assert.equal(after.some((c) => c.id === emptyCls.id), false);

  const logs = (await admin.get('/api/admin/audit')).body.logs;
  assert.ok(logs.some((l) => l.action === 'class_deleted' && l.target === emptyCls.name));
});