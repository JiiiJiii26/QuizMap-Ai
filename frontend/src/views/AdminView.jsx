import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post, patch, when } from '../api';
import { Modal } from '../components/Modal';

export function AdminView({ activeSubTab = 'users' }) {
  const { user, showToast, logout } = useAuth();

  // Users state
  const [users, setUsers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [usersLoading, setUsersLoading] = useState(false);

  // User form modal
  const [editingUser, setEditingUser] = useState(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [tempPasswordReveal, setTempPasswordReveal] = useState(null);

  // Audit state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // System state
  const [systemInfo, setSystemInfo] = useState(null);
  const [systemLoading, setSystemLoading] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  // Load Users
  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await get('/api/admin/users');
      setUsers(res.users || []);
      setClasses(res.classes || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setUsersLoading(false);
    }
  };

  // Load Audit
  const loadAudit = async () => {
    setAuditLoading(true);
    try {
      const res = await get('/api/admin/audit');
      setAuditLogs(res.logs || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setAuditLoading(false);
    }
  };

  // Load System
  const loadSystem = async () => {
    setSystemLoading(true);
    try {
      const res = await get('/api/admin/system');
      setSystemInfo(res);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSystemLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'users') loadUsers();
    else if (activeSubTab === 'audit') loadAudit();
    else if (activeSubTab === 'system') loadSystem();
  }, [activeSubTab]);

  const handleToggleStatus = async (targetUser) => {
    try {
      await post(`/api/admin/users/${targetUser.id}/status`, {
        active: !targetUser.is_active,
      });
      showToast(targetUser.is_active ? 'User deactivated.' : 'User reactivated.');
      loadUsers();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleResetPassword = async (targetUser) => {
    try {
      const res = await post(`/api/admin/users/${targetUser.id}/reset-password`);
      setTempPasswordReveal({
        name: targetUser.full_name,
        password: res.temp_password,
      });
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleUpdateAiMode = async (mode) => {
    try {
      await post('/api/admin/system/ai-mode', { mode });
      showToast('AI mode updated.');
      loadSystem();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleResetDemoData = async () => {
    try {
      await post('/api/admin/reset-demo');
      showToast('Demo data restored. Redirecting to login...');
      setIsResetConfirmOpen(false);
      setTimeout(() => {
        logout();
      }, 800);
    } catch (err) {
      showToast(err.message);
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesRole = !roleFilter || u.role === roleFilter;
    const userStatus = !u.is_active ? 'deactivated' : u.locked ? 'locked' : 'active';
    const matchesStatus = !statusFilter || userStatus === statusFilter;
    const term = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      `${u.full_name} ${u.username} ${u.email}`.toLowerCase().includes(term);
    return matchesRole && matchesStatus && matchesSearch;
  });

  return (
    <div className="stack">
      {/* ---------------- SUB-TAB: USER MANAGEMENT ---------------- */}
      {activeSubTab === 'users' && (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>User Management</h1>
              <div className="muted">
                Create, update, deactivate accounts and assign class sections. All actions are audited.
              </div>
            </div>
            <div>
              <label htmlFor="user-q">Search</label>
              <input
                id="user-q"
                placeholder="Name, username, email"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: 220 }}
              />
            </div>
            <div>
              <label htmlFor="user-role">Role</label>
              <select
                id="user-role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="">All Roles</option>
                <option value="student">Students</option>
                <option value="teacher">Teachers</option>
                <option value="admin">Admins</option>
              </select>
            </div>
            <div>
              <label htmlFor="user-status">Status</label>
              <select
                id="user-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="locked">Locked</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </div>
            <button
              className="btn"
              onClick={() => setIsClassModalOpen(true)}
            >
              New Class Section
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setEditingUser(null);
                setIsUserModalOpen(true);
              }}
            >
              Add User
            </button>
          </div>

          {usersLoading ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : (
            <div className="card" style={{ overflowX: 'auto', padding: '8px 14px' }}>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Username</th>
                    <th>Role</th>
                    <th>Class</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <b>{u.full_name}</b>
                        <div className="small muted">{u.email}</div>
                      </td>
                      <td>{u.username}</td>
                      <td>
                        <span
                          className={`chip ${
                            u.role === 'admin'
                              ? 'ai'
                              : u.role === 'teacher'
                              ? 'warn'
                              : ''
                          }`}
                        >
                          {u.role.toUpperCase()}
                        </span>
                      </td>
                      <td>{u.class_name || '—'}</td>
                      <td>
                        {!u.is_active ? (
                          <span className="chip bad">Deactivated</span>
                        ) : u.locked ? (
                          <span className="chip warn">Locked</span>
                        ) : (
                          <span className="chip ok">Active</span>
                        )}
                      </td>
                      <td className="right" style={{ whiteSpace: 'nowrap' }}>
                        <button
                          className="btn sm"
                          onClick={() => {
                            setEditingUser(u);
                            setIsUserModalOpen(true);
                          }}
                        >
                          Edit
                        </button>{' '}
                        <button className="btn sm" onClick={() => handleResetPassword(u)}>
                          Reset Password
                        </button>{' '}
                        <button
                          className={`btn sm ${u.is_active ? 'danger' : ''}`}
                          disabled={u.id === user.id}
                          onClick={() => handleToggleStatus(u)}
                        >
                          {u.is_active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredUsers.length === 0 && <div className="empty">No users match your criteria.</div>}
            </div>
          )}
        </>
      )}

      {/* ---------------- SUB-TAB: AUDIT LOG ---------------- */}
      {activeSubTab === 'audit' && (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>Audit Trail</h1>
              <div className="muted">
                Immutable security logs of logins, lockouts, account changes, and teacher oversight decisions.
              </div>
            </div>
          </div>

          {auditLoading ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : (
            <div
              className="card"
              style={{
                overflowX: 'auto',
                overflowY: 'auto',
                maxHeight: 520,
                padding: '0 14px 12px',
              }}
            >
              <table>
                <thead style={{ position: 'sticky', top: 0, background: 'var(--card)', zIndex: 1 }}>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>User</th>
                    <th>IP</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((l, idx) => {
                    const isFailure = /failed|locked|denied|blocked/.test(l.action);
                    const isReview = /review|override|confirm/.test(l.action);
                    return (
                      <tr key={l.id || idx}>
                        <td className="small" style={{ whiteSpace: 'nowrap' }}>{when(l.created_at)}</td>
                        <td>
                          <span className={`chip ${isFailure ? 'bad' : isReview ? 'warn' : ''}`}>
                            {l.action}
                          </span>
                        </td>
                        <td>{l.user || '—'}</td>
                        <td className="small muted">{l.ip || '—'}</td>
                        <td className="small muted">{formatAuditDetails(l)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {auditLogs.length === 0 && <div className="empty">No audit logs recorded yet.</div>}
            </div>
          )}
        </>
      )}

      {/* ---------------- SUB-TAB: SYSTEM HEALTH ---------------- */}
      {activeSubTab === 'system' && (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>System Health & Settings</h1>
              <div className="muted">
                Circuit breaker status, external AI service toggle, and demonstration dataset reset.
              </div>
            </div>
          </div>

          {systemLoading || !systemInfo ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : (
            <div className="grid g2" style={{ alignItems: 'start' }}>
              <div className="card stack">
                <h2>AI Diagnostic Explanation Service</h2>
                <div className="row">
                  <span>Circuit Breaker State:</span>
                  <span
                    className={`chip ${
                      systemInfo.ai.state === 'closed'
                        ? 'ok'
                        : systemInfo.ai.state === 'open'
                        ? 'bad'
                        : 'warn'
                    }`}
                  >
                    {systemInfo.ai.state.toUpperCase()}
                  </span>
                  <span className="muted small">
                    Consecutive failures: {systemInfo.ai.failures}
                    {systemInfo.ai.lastError ? ` (Last: ${systemInfo.ai.lastError})` : ''}
                  </span>
                </div>

                <div className="field">
                  <label htmlFor="sys-ai-mode">AI Mode</label>
                  <select
                    id="sys-ai-mode"
                    value={systemInfo.ai.mode}
                    onChange={(e) => handleUpdateAiMode(e.target.value)}
                  >
                    <option value="mock">Normal (Mock AI - Deterministic explanations)</option>
                    <option value="outage">Simulate AI Outage (Tests Asynchronous Fallback)</option>
                    <option value="gemini">Real Google Gemini API (Requires GEMINI_API_KEY)</option>
                  </select>
                </div>

                <div className="banner info small">
                  <b>Architecture Verification Tip:</b> Switch to <i>Simulate AI Outage</i>, log in as a student, and submit a test. Scoring remains 100% instant and error tips still appear. After 3 failures, the circuit breaker opens for 30s to shield the application.
                </div>
              </div>

              <div className="card stack">
                <h2>Database Status</h2>
                <div className="row small">
                  {Object.entries(systemInfo.counts).map(([k, v]) => (
                    <span key={k} className="chip gray">
                      {k}: {v}
                    </span>
                  ))}
                </div>
                <div className="muted small">
                  Data entities strictly match the 12 relational tables documented in SDD Section 3.
                </div>
                <button
                  className="btn danger"
                  onClick={() => setIsResetConfirmOpen(true)}
                  style={{ width: 'fit-content' }}
                >
                  Reset Demo Data
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Class Section Modal */}
      <ClassSectionModal
        isOpen={isClassModalOpen}
        teachers={users.filter((u) => u.role === 'teacher')}
        onClose={() => setIsClassModalOpen(false)}
        onSaved={() => {
          setIsClassModalOpen(false);
          loadUsers();
          showToast('Class section created.');
        }}
      />

      {/* User Form Modal */}
      <UserFormModal
        isOpen={isUserModalOpen}
        user={editingUser}
        classes={classes}
        onClose={() => setIsUserModalOpen(false)}
        onSaved={(createdInfo) => {
          setIsUserModalOpen(false);
          loadUsers();
          if (createdInfo?.temp_password) {
            setTempPasswordReveal({
              name: createdInfo.user.full_name,
              password: createdInfo.temp_password,
            });
          }
        }}
      />

      {/* Password Reveal Modal */}
      <Modal
        isOpen={Boolean(tempPasswordReveal)}
        onClose={() => setTempPasswordReveal(null)}
        title="Temporary Credentials"
      >
        <p>
          Generated temporary password for <b>{tempPasswordReveal?.name}</b>. Share it securely with the user:
        </p>
        <div
          className="card"
          style={{
            textAlign: 'center',
            fontSize: '1.4rem',
            fontFamily: 'ui-monospace, monospace',
            letterSpacing: '0.06em',
            margin: '14px 0',
          }}
        >
          {tempPasswordReveal?.password}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary" onClick={() => setTempPasswordReveal(null)}>
            Done
          </button>
        </div>
      </Modal>

      {/* Reset Demo Data Confirm Modal */}
      <Modal
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        title="Reset Demo Data?"
      >
        <p>
          This will restore all student accounts, attempts, teacher reviews, and assessments to the original demo state. You will be logged out.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => setIsResetConfirmOpen(false)}>
            Cancel
          </button>
          <button className="btn danger" onClick={handleResetDemoData}>
            Confirm Reset
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ---------------- User Form Modal Component ----------------
function UserFormModal({ isOpen, user, classes, onClose, onSaved }) {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('student');
  const [classId, setClassId] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || '');
      setUsername(user.username || '');
      setEmail(user.email || '');
      setRole(user.role || 'student');
      setClassId(user.class_id || '');
    } else {
      setFullName('');
      setUsername('');
      setEmail('');
      setRole('student');
      setClassId('');
    }
    setErrors({});
  }, [user, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);

    const payload = {
      full_name: fullName,
      username,
      email,
      role,
      class_id: role === 'admin' ? null : classId || null,
    };

    try {
      let res;
      if (user) {
        res = await patch(`/api/admin/users/${user.id}`, payload);
      } else {
        res = await post('/api/admin/users', payload);
      }
      onSaved(res);
    } catch (err) {
      if (err.details) {
        setErrors(err.details);
      } else {
        setErrors({ form: err.message });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={user ? 'Edit Account' : 'Add User Account'}>
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        <div className={`field ${errors.full_name ? 'bad' : ''}`}>
          <label>Full Name</label>
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Juan Dela Cruz"
          />
          {errors.full_name && <div className="err">{errors.full_name}</div>}
        </div>

        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className={`field grow ${errors.username ? 'bad' : ''}`}>
            <label>Username</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. jdelacruz"
              autoCapitalize="off"
            />
            {errors.username && <div className="err">{errors.username}</div>}
          </div>

          <div className="field grow">
            <label>Role</label>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
        </div>

        <div className={`field ${errors.email ? 'bad' : ''}`}>
          <label>Email Address</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="e.g. student@school.ph"
          />
          {errors.email && <div className="err">{errors.email}</div>}
        </div>

        {role !== 'admin' && (
          <div className="field">
            <label>
              Class Section{' '}
              <span className="muted small">
                ({role === 'student' ? 'Student enrolls in section' : 'Teacher assigned to teach section'})
              </span>
            </label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">(None)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Save Account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function formatAuditDetails(log) {
  const parts = [];
  if (log.target_label) parts.push(log.target_label);
  const d = log.details;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    for (const [k, v] of Object.entries(d)) {
      if (v === null || v === undefined || v === '') continue;
      const val = Array.isArray(v) ? v.join(', ') : String(v);
      parts.push(`${k.replace(/_/g, ' ')}: ${val}`);
    }
  }
  return parts.length > 0 ? parts.join(' • ') : '—';
}

function ClassSectionModal({ isOpen, teachers, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [schoolYear, setSchoolYear] = useState('2026-2027');
  const [teacherId, setTeacherId] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setSchoolYear('2026-2027');
      setTeacherId('');
      setErrors({});
    }
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);
    try {
      await post('/api/classes', {
        name,
        grade_level: 8,
        school_year: schoolYear,
        teacher_id: teacherId || null,
      });
      onSaved();
    } catch (err) {
      if (err.details) setErrors(err.details);
      else setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New Class Section">
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        <div className={`field ${errors.name ? 'bad' : ''}`}>
          <label>Section Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Grade 8 - St. Mark"
            required
          />
          {errors.name && <div className="err">{errors.name}</div>}
        </div>

        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="field grow">
            <label>School Year</label>
            <input
              value={schoolYear}
              onChange={(e) => setSchoolYear(e.target.value)}
              placeholder="2026-2027"
            />
          </div>

          <div className={`field grow ${errors.teacher_id ? 'bad' : ''}`}>
            <label>Assigned Teacher</label>
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">(Unassigned)</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name} ({t.username})
                </option>
              ))}
            </select>
            {errors.teacher_id && <div className="err">{errors.teacher_id}</div>}
          </div>
        </div>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Create Section'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
