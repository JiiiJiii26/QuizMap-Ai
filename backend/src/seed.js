// Demo data. Run with `npm run seed` (also called automatically on first start).
// Seeded attempts go through the REAL scoring + diagnostic services, so the dashboard
// shows exactly what live submissions would produce.
const db = require('./db');
const factory = require('./data/itemFactory');
const taxonomyData = require('./data/taxonomy');
const competencyData = require('./data/competencies');
const config = require('./config');
const { hashPassword } = require('./security');
const assessment = require('./services/assessment');
const review = require('./services/review');
const ai = require('./services/ai');

function rng(seed) { // deterministic, so every teammate sees the same demo class
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLASS_A = ['Juan Dela Cruz', 'Maria Santos', 'Jose Reyes'];
const CLASS_B = [];
const FAVORITES = ['ORDER_SWAP', 'SIGN_TRANSPOSE', 'ONE_EQ_ONLY', 'SUBST_ERROR', 'ELIM_WRONG_OPERATION', 'WP_REVERSED_RELATION', 'ONE_VAR_ONLY', 'ELIM_PARTIAL_SCALE'];

async function seed() {
  db.reset();
  const hash = {
    admin: await hashPassword('admin123'),
    teacher: await hashPassword('teacher123'),
    student: await hashPassword('student123'),
  };
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();

  await db.batch(async () => {
    taxonomyData.forEach((t) => db.taxonomy.insert(t));
    competencyData.forEach((c) => db.competencies.insert({ code: c.code, title: c.title, short: c.short, method: c.method, mastery_threshold: config.masteryThreshold }));
    const comp = (method) => db.competencies.find((c) => c.method === method).id;

    const mkUser = (full_name, username, role, h) => db.users.insert({
      full_name, username, email: `${username}@demo.school.ph`, role, password_hash: h,
      is_active: true, failed_attempts: 0, locked_until: null, must_change_password: false, token_version: 0, created_at: iso(now - 30 * 864e5),
    });
    mkUser('System Administrator', 'admin', 'admin', hash.admin);
    const t1 = mkUser('Ms. Elena Reyes', 'teacher1', 'teacher', hash.teacher);
    const t2 = mkUser('Mr. Paolo Lim', 'teacher2', 'teacher', hash.teacher);
    const clsA = db.classes.insert({ name: 'Grade 8 - St. Matthew', grade_level: 8, school_year: '2026-2027', teacher_id: t1.id });
    const clsB = db.classes.insert({ name: 'Grade 8 - St. Luke', grade_level: 8, school_year: '2026-2027', teacher_id: t2.id });

    const students = [];
    CLASS_A.forEach((n, i) => students.push({ u: mkUser(n, `student${i + 1}`, 'student', hash.student), cls: clsA }));
    CLASS_B.forEach((n, i) => students.push({ u: mkUser(n, `student${CLASS_A.length + i + 1}`, 'student', hash.student), cls: clsB }));
    students.forEach(({ u, cls }) => db.enrollments.insert({ class_id: cls.id, student_id: u.id }));

    // Assessments + items (pre/post are parallel forms of the same blueprint)
    const makeAssessment = (cls, title, type, description, form, open, daysAgo) => {
      const a = db.assessments.insert({
        class_id: cls.id, title, type, description, is_open: open, is_published: true,
        instructions: 'Choose the best answer for each item. You may go back and change answers before you submit.',
        created_at: iso(now - daysAgo * 864e5),
      });
      form.forEach(([fn, params], idx) => {
        const it = factory[fn](params);
        const opts = it.options.map((o) => ({ text: o.text, correct: !!o.correct, misconception_code: o.code || null }));
        const r = rng(idx * 97 + title.length);
        for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
        db.items.insert({
          assessment_id: a.id, position: idx + 1, competency_id: comp(it.competency), stem: it.stem, system: it.system, points: 1, type: 'multiple_choice',
          options: opts.map((o, k) => ({ id: 'ABCD'[k], ...o })),
        });
      });
      return a;
    };
    const pairs = [clsA, clsB].map((cls) => ({
      cls,
      pre: makeAssessment(cls, 'Diagnostic Pre-Test: Systems of Linear Equations', 'pretest', 'Diagnostic test before the unit.', factory.PRE_FORM, true, 22),
      post: makeAssessment(cls, 'Post-Test: Systems of Linear Equations', 'posttest', 'Follow-up test after the unit (parallel form of the pre-test).', factory.POST_FORM, true, 3),
      practice: makeAssessment(cls, 'Practice Set 1 (closed)', 'practice', 'Closed practice set, kept to demonstrate the "closed" state.', factory.PRACTICE_FORM, false, 10),
    }));

    // Simulate students
    const seededFlags = [];
    students.forEach(({ u, cls }, idx) => {
      const r = rng(1000 + idx * 31);
      const set = pairs.find((p) => p.cls.id === cls.id);
      const profile = {};
      db.competencies.all().forEach((c) => { profile[c.id] = 0.28 + r() * 0.4; });
      const favs = [FAVORITES[Math.floor(r() * 4)], FAVORITES[4 + Math.floor(r() * 4)]];
      const gain = 0.18 + r() * 0.3;

      const take = (a, pBoost, when) => {
        const items = assessment.itemsOf(a.id);
        const answers = {};
        for (const it of items) {
          if (r() < 0.03) continue; // occasionally left blank
          const p = Math.min(0.96, profile[it.competency_id] + pBoost);
          if (r() < p) { answers[it.id] = it.options.find((o) => o.correct).id; continue; }
          const wrong = it.options.filter((o) => !o.correct);
          const fav = wrong.find((o) => favs.includes(o.misconception_code));
          answers[it.id] = (fav && r() < 0.7 ? fav : wrong[Math.floor(r() * wrong.length)]).id;
        }
        const attempt = db.attempts.insert({
          assessment_id: a.id, student_id: u.id, raw_score: 0, total_possible: 0, percentage: 0,
          status: 'in_progress', started_at: iso(when - 18 * 60e3), submitted_at: null,
        });
        const { flagIds } = assessment.finalize(attempt, answers, { submittedAt: iso(when) });
        flagIds.forEach((id) => {
          const f = db.flags.get(id);
          db.flags.update(id, { ai_explanation: db.taxonomy.find((t) => t.code === f.category).ai_mock, ai_status: 'ai' });
        });
        seededFlags.push(...flagIds);
      };

      take(set.pre, 0, now - 21 * 864e5 + r() * 36e5);
      // student1 and student2 (class A) are left WITHOUT a post-test so you can take it live in the demo
      const liveDemo = cls.id === clsA.id && (u.username === 'student1' || u.username === 'student2');
      if (!liveDemo) take(set.post, gain, now - 2 * 864e5 + r() * 36e5);
    });

    // A few already-reviewed flags so the three states (advisory / confirmed / overridden) are visible
    const aPre = pairs[0].pre.id;
    const confirmable = db.flags.filter((f) => db.attempts.get(f.attempt_id).assessment_id === aPre && f.confidence === 'pattern').slice(0, 3);
    confirmable.forEach((f) => review.reviewFlag(t1, f.id, { status: 'confirmed', notes: 'Seen in class too.' }));
    const overridable = db.flags.filter((f) => db.attempts.get(f.attempt_id).assessment_id === aPre && f.status === 'advisory' && f.confidence === 'single')[0];
    if (overridable) review.reviewFlag(t1, overridable.id, { status: 'overridden', notes: 'Careless slip, not a misconception.' });
  });
  ai.resetBreaker();
}

module.exports = { seed };

if (require.main === module) {
  seed().then(async () => {
    await db.flush();
    const target = db.useSupabase() ? `Supabase (${config.supabase.url})` : config.dbFile;
    console.log(`Seeded demo data into ${target}`);
    console.log(`users=${db.users.all().length} attempts=${db.attempts.all().length} flags=${db.flags.all().length}`);
  });
}
