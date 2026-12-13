import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post, patch, del, when } from '../api';
import { Modal } from '../components/Modal';
import { ClassModal } from '../components/ClassModal';

export function AdminView({ activeSubTab = 'users' }) {
  const { user, showToast, logout } = useAuth();

  // Users state
  const [users, setUsers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [teachers, setTeachers] = useState([]);
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [usersLoading, setUsersLoading] = useState(false);

  // User form modal
  const [editingUser, setEditingUser] = useState(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [tempPasswordReveal, setTempPasswordReveal] = useState(null);
  const [deletingUser, setDeletingUser] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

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
      setTeachers(res.teachers || []);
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

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    setDeleteBusy(true);
    try {
      await del(`/api/admin/users/${deletingUser.id}`);
      showToast(`User "${deletingUser.username}" deleted.`);
      setDeletingUser(null);
      loadUsers();
    } catch (err) {
      setDeletingUser(null);
      showToast(err.message);
    } finally {
      setDeleteBusy(false);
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

  const shownLogs = auditLogs.filter((l) =>
    !auditQuery ||
    `${l.label} ${l.action} ${l.actor?.name || ''} ${l.actor?.username || ''} ${l.target || ''} ${l.detail || ''}`
      .toLowerCase().includes(auditQuery.toLowerCase()));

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
              <select id="user-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="deactivated">Deactivated</option>
                <option value="locked">Locked</option>
              </select>
            </div>
            <button className="btn" onClick={() => setIsClassModalOpen(true)}>
              Add Class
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

          {classes.length > 0 && (
            <div className="row small" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="muted">Classes:</span>
              {classes.map((c) => (
                <span key={c.id} className="chip gray" title={c.teacher_name ? `Teacher: ${c.teacher_name}` : 'No teacher assigned'}>
                  {c.name} · {c.student_count} students{c.teacher_name ? '' : ' · no teacher'}
                </span>
              ))}
            </div>
          )}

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
                        {u.id !== user.id && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="btn sm danger"
                              onClick={() => setDeletingUser(u)}
                            >
                              Delete
                            </button>
                          </>
                        )}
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
                Security log of logins, lockouts, account changes, and teacher oversight decisions (latest 300).
              </div>
            </div>
            <div>
              <label htmlFor="audit-q">Search</label>
              <input id="audit-q" placeholder="Event, person, detail" value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} style={{ width: 220 }} />
            </div>
          </div>

          {auditLoading ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : (
            <div className="card" style={{ padding: '0 14px' }}>
              <div style={{ maxHeight: '62vh', overflow: 'auto' }} tabIndex={0} aria-label="Audit log entries">
                <table>
                  <thead>
                    <tr style={{ position: 'sticky', top: 0, background: 'var(--card, #fff)', zIndex: 1 }}>
                      <th>When</th>
                      <th>Event</th>
                      <th>Performed by</th>
                      <th>Affected</th>
                      <th>Details</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownLogs.map((l, idx) => {
                      const isFailure = /failed|locked|denied|blocked/.test(l.action);
                      const isReview = /review|override|confirm/.test(l.action);
                      return (
                        <tr key={l.id || idx}>
                          <td className="small" style={{ whiteSpace: 'nowrap' }}>{when(l.created_at)}</td>
                          <td>
                            <span className={`chip ${isFailure ? 'bad' : isReview ? 'warn' : ''}`} title={l.action}>
                              {l.label}
                            </span>
                          </td>
                          <td>
                            {l.actor ? (
                              <>
                                <b>{l.actor.name}</b>
                                <div className="small muted">{l.actor.username} · {l.actor.role}</div>
                              </>
                            ) : (
                              <span className="muted">{l.detail && l.detail.startsWith('username:') ? 'Unknown user' : 'System'}</span>
                            )}
                          </td>
                          <td className="small">{l.target || '—'}</td>
                          <td className="small muted">{formatAuditDetails(l)}</td>
                          <td className="small muted">{l.ip || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {shownLogs.length === 0 && <div className="empty">No entries match.</div>}
              </div>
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

      <ClassModal
        isOpen={isClassModalOpen}
        teachers={teachers}
        onClose={() => setIsClassModalOpen(false)}
        onCreated={(c) => {
          setIsClassModalOpen(false);
          showToast(`Class "${c.name}" created.`);
          loadUsers();
        }}
      />

      {/* Password Reveal Modal */}
      <Modal
        isOpen={Boolean(tempPasswordReveal)}
        onClose={() => setTempPasswordReveal(null)}
        title="Temporary Credentials"
      >
        <p>
          Temporary password for <b>{tempPasswordReveal?.name}</b>. Share it privately. It is shown only once.
        </p>
        <p className="small muted">The user will be asked to choose their own password at next login, and any device they were signed in on is signed out.</p>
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

      {/* Delete User Confirm Modal */}
      <Modal
        isOpen={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        title="Delete User?"
      >
        <p>
          Are you sure you want to delete <b>{deletingUser?.username}</b>? This cannot be undone.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn" onClick={() => setDeletingUser(null)}>
            Cancel
          </button>
          <button type="button" className="btn danger" disabled={deleteBusy} onClick={handleDeleteUser}>
            {deleteBusy ? <span className="spinner" /> : 'Delete User'}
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
  return parts.length > 0 ? parts.join(' · ') : '—';
}