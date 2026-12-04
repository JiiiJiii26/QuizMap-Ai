import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post } from '../api';
import { PasswordInput } from '../components/PasswordInput';

export function LoginView() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('student');
  const [classId, setClassId] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [forgotMsg, setForgotMsg] = useState('');
  const [showForgot, setShowForgot] = useState(false);

  useEffect(() => {
    if (mode !== 'register' || classes.length > 0) return;
    get('/api/auth/classes')
      .then((res) => {
        const list = res.classes || [];
        setClasses(list);
        if (list.length > 0) setClassId((cur) => cur || list[0].id);
      })
      .catch(() => {});
  }, [mode, classes.length]);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setFieldErrors({});
    setForgotMsg('');
    setShowForgot(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});

    if (mode === 'register') {
      const nextErrs = {};
      if (!fullName.trim() || fullName.trim().length < 2) {
        nextErrs.full_name = 'Enter your full name (2-100 characters).';
      } else if (/\d/.test(fullName)) {
        nextErrs.full_name = 'Full name cannot contain numbers.';
      }
      if (password.length < 6) {
        nextErrs.password = 'Password must be at least 6 characters.';
      }
      if (password !== confirmPassword) {
        nextErrs.confirmPassword = 'Passwords do not match.';
      }
      if (Object.keys(nextErrs).length > 0) {
        setError('Please fix the highlighted fields.');
        setFieldErrors(nextErrs);
        return;
      }
      setLoading(true);
      try {
        await register({
          full_name: fullName,
          username,
          email,
          role,
          class_id: role === 'student' ? classId : null,
          password,
        });
      } catch (err) {
        setError(err.message || 'Registration failed.');
        if (err.details) setFieldErrors(err.details);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const fill = (u, p) => {
    switchMode('login');
    setUsername(u);
    setPassword(p);
  };

  const handleForgot = async () => {
    if (!username) {
      setForgotMsg('Please enter your username above first.');
      return;
    }
    try {
      const res = await post('/api/auth/forgot', { username });
      setForgotMsg(res.message);
    } catch (err) {
      setForgotMsg(err.message);
    }
  };

  return (
    <div className="login-wrap">
      <section className="login-art">
        <div className="brand" style={{ color: '#fff' }}>
          <span className="logo" style={{ background: 'rgba(255,255,255,.2)' }}>
            <svg width="18" height="18" viewBox="0 0 32 32" fill="none">
              <path d="M5 23 L13 11 L19 18 L27 7" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>{' '}
          QuizMap AI
        </div>
        <h1>
          Find the gap.
          <br />
          Fix the misconception.
        </h1>
        <p>
          Competency-based Grade 8 Mathematics assessment on systems of linear equations in two
          variables, with teacher-reviewed AI feedback.
        </p>
        <ul>
          <li>Instant, rule-based scoring that never waits for AI</li>
          <li>Misconception flags stay advisory until a teacher confirms</li>
          <li>Pre-test vs post-test growth with Hake's normalized gain</li>
        </ul>
      </section>

      <section className="login-form">
        <form className="login-card card stack" onSubmit={handleSubmit} noValidate>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div>
              <h2>{mode === 'login' ? 'Log in' : 'Create account'}</h2>
              <div className="muted small">
                {mode === 'login'
                  ? 'Sign in with your QuizMap AI account.'
                  : 'Register as a student or teacher in QuizMap AI.'}
              </div>
            </div>
            <button
              type="button"
              className="btn sm"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? 'Register' : 'Back to login'}
            </button>
          </div>

          {error && (
            <div className="banner bad" role="alert">
              {error}
            </div>
          )}

          {mode === 'register' && (
            <>
              <div className="field">
                <label htmlFor="fullName">Full name</label>
                <input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFullName(val);
                    if (/\d/.test(val)) {
                      setFieldErrors((prev) => ({ ...prev, full_name: 'Full name cannot contain numbers.' }));
                    } else if (fieldErrors.full_name) {
                      setFieldErrors((prev) => ({ ...prev, full_name: '' }));
                    }
                  }}
                  autoComplete="name"
                  required
                  autoFocus
                />
                {fieldErrors.full_name && <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.full_name}</div>}
              </div>

              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
                {fieldErrors.email && <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.email}</div>}
              </div>

              <div className="field">
                <label htmlFor="regRole">Account Role</label>
                <select
                  id="regRole"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="student">Student</option>
                  <option value="teacher">Teacher</option>
                </select>
              </div>

              {role === 'student' && (
                <div className="field">
                  <label htmlFor="classId">Class section</label>
                  <select
                    id="classId"
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                  >
                    {classes.length === 0 ? (
                      <option value="">Default class</option>
                    ) : (
                      classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))
                    )}
                  </select>
                  {fieldErrors.class_id && <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.class_id}</div>}
                </div>
              )}
            </>
          )}

          <div className="field">
            <label htmlFor="username">{mode === 'login' ? 'Username or email' : 'Username'}</label>
            <input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              autoFocus={mode === 'login'}
            />
            {fieldErrors.username && <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.username}</div>}
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <PasswordInput
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
            {fieldErrors.password && <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.password}</div>}
            {mode === 'register' && <PasswordStrength password={password} />}
          </div>

          {mode === 'register' && (
            <div className="field">
              <label htmlFor="confirmPassword">Confirm password</label>
              <PasswordInput
                id="confirmPassword"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              {fieldErrors.confirmPassword && (
                <div className="small" style={{ color: 'var(--bad)' }}>{fieldErrors.confirmPassword}</div>
              )}
            </div>
          )}

          <button className="btn primary" type="submit" disabled={loading} style={{ width: '100%' }}>
            {loading ? <span className="spinner" /> : mode === 'login' ? 'Log In' : 'Create Account'}
          </button>

          {mode === 'login' && (
            <div className="small">
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setShowForgot(!showForgot);
                  setForgotMsg('');
                }}
              >
                Forgot password?
              </a>
            </div>
          )}

          {mode === 'login' && showForgot && (
            <div className="banner info stack">
              <div>Enter your username above, then click request to notify your Administrator.</div>
              {forgotMsg && <div className="muted small"><b>{forgotMsg}</b></div>}
              <button type="button" className="btn sm" onClick={handleForgot}>
                Request reset
              </button>
            </div>
          )}

          <div className="small muted" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <b>Demo accounts</b> (click to fill)
            <div className="demo-accts">
              <button type="button" className="chip" onClick={() => fill('admin', 'admin123')}>
                admin
              </button>
              <button type="button" className="chip" onClick={() => fill('teacher1', 'teacher123')}>
                teacher1
              </button>
              <button type="button" className="chip" onClick={() => fill('student1', 'student123')}>
                student1
              </button>
              <button type="button" className="chip" onClick={() => fill('student2', 'student123')}>
                student2
              </button>
              <button type="button" className="chip" onClick={() => fill('student3', 'student123')}>
                student3
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

function PasswordStrength({ password }) {
  const checks = [
    { ok: password.length >= 8, label: 'At least 8 characters (min. 6)' },
    { ok: /[a-z]/.test(password) && /[A-Z]/.test(password), label: 'Uppercase & lowercase letters' },
    { ok: /\d/.test(password), label: 'At least one number' },
    { ok: /[^a-zA-Z0-9]/.test(password), label: 'Special character (e.g. !@#$)' },
  ];
  const score = checks.filter((c) => c.ok).length;
  const levels = [
    { label: 'Very Weak', color: 'var(--bad)' },
    { label: 'Weak', color: 'var(--bad)' },
    { label: 'Fair', color: 'var(--warn)' },
    { label: 'Good', color: 'var(--primary)' },
    { label: 'Strong', color: 'var(--ok)' },
  ];
  const level = password ? levels[score] : { label: 'Enter a password', color: 'var(--muted)' };

  return (
    <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--line)' }}>
      <div className="row small" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <span className="muted">Password strength</span>
        <b style={{ color: level.color }}>{level.label}</b>
      </div>
      <div className="meter" style={{ height: 6, marginBottom: 6 }}>
        <i style={{ width: `${password ? Math.max(15, (score / 4) * 100) : 0}%`, background: level.color }} />
      </div>
      <div style={{ display: 'grid', gap: 2, fontSize: '0.78rem' }}>
        {checks.map((c) => (
          <div key={c.label} style={{ color: c.ok ? 'var(--ok)' : 'var(--muted)' }}>
            {c.ok ? '✓' : '○'} {c.label}
          </div>
        ))}
      </div>
    </div>
  );
}
