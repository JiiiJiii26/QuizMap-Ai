import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, patch, when, heatStyle } from '../api';
import { MathText, SystemDisplay } from '../components/MathDisplay';
import { CompetencyBar } from '../components/CompetencyBar';
import { Drawer } from '../components/Modal';
import { ClassModal } from '../components/ClassModal';

export function TeacherView({ activeSubTab = 'class-results' }) {
  const { taxonomy, showToast } = useAuth();
  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [resultsData, setResultsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [resultsError, setResultsError] = useState('');
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);

  // Review drawer state
  const [reviewStudentId, setReviewStudentId] = useState(null);
  const [drawerData, setDrawerData] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Comparative analytics state
  const [preId, setPreId] = useState('');
  const [postId, setPostId] = useState('');
  const [compareData, setCompareData] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);

  // Class section modal & join requests
  const [joinRequests, setJoinRequests] = useState([]);
  const [joinCode, setJoinCode] = useState('');

  // Load teacher classes
  // `selectId`: class to select afterwards (e.g. one just created); otherwise keep the current one.
  const fetchClasses = async (selectId) => {
    try {
      const res = await get('/api/teacher/classes');
      const clsList = res.classes || [];
      setClasses(clsList);
      if (clsList.length > 0) {
        const keep = clsList.find((c) => c.id === (selectId || selectedClassId)) || clsList[0];
        const changed = keep.id !== selectedClassId;
        setSelectedClassId(keep.id);
        // pick defaults on first load / class change; keep the user's choice if it is still valid
        if (changed || !keep.assessments.some((a) => a.id === selectedAssessmentId)) {
          const def = keep.assessments.find((a) => a.type === 'posttest') || keep.assessments[0];
          setSelectedAssessmentId(def ? def.id : '');
        }
        if (changed || !keep.assessments.some((a) => a.id === preId)) {
          setPreId(keep.assessments.find((a) => a.type === 'pretest')?.id || '');
        }
        if (changed || !keep.assessments.some((a) => a.id === postId)) {
          setPostId(keep.assessments.find((a) => a.type === 'posttest')?.id || '');
        }
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClasses();
  }, []);

  // Load class results when class or assessment changes
  // `quiet` = background refresh: no spinner, keep what is on screen while loading.
  const loadClassResults = async (quiet = false) => {
    if (!selectedClassId || !selectedAssessmentId) {
      setResultsData(null);
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const data = await get(
        `/api/teacher/classes/${selectedClassId}/results?assessmentId=${selectedAssessmentId}`
      );
      setResultsData(data);
      setResultsError('');
    } catch (err) {
      // never keep showing another assessment's numbers after a failed load
      if (!quiet) setResultsData(null);
      setResultsError(err.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  const loadJoinRequests = async (clsId = selectedClassId) => {
    if (!clsId) return;
    try {
      const res = await get(`/api/teacher/classes/${clsId}/join-requests`);
      setJoinRequests(res.requests || []);
      setJoinCode(res.join_code || '');
    } catch {
      // ignore
    }
  };

  const handleRespondJoin = async (reqId, action) => {
    try {
      await patch(`/api/teacher/join-requests/${reqId}`, { action });
      showToast(action === 'approve' ? 'Student added to class.' : 'Join request declined.');
      loadJoinRequests();
      loadClassResults();
      fetchClasses();
    } catch (err) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'class-results') {
      loadClassResults();
      loadJoinRequests();
    }
  }, [selectedClassId, selectedAssessmentId, activeSubTab]);

  // Keep results fresh: students may submit while this page is open (poll + refresh when the tab is shown again)
  useEffect(() => {
    if (activeSubTab !== 'class-results') return undefined;
    const refresh = () => { if (!document.hidden && !reviewStudentId) loadClassResults(true); };
    const timer = setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [selectedClassId, selectedAssessmentId, activeSubTab, reviewStudentId]);

  // Load student detail drawer
  const openReviewDrawer = async (studentId) => {
    setReviewStudentId(studentId);
    setDrawerLoading(true);
    try {
      const data = await get(
        `/api/teacher/classes/${selectedClassId}/students/${studentId}?assessmentId=${selectedAssessmentId}`
      );
      setDrawerData(data);
    } catch (err) {
      showToast(err.message);
    } finally {
      setDrawerLoading(false);
    }
  };

  const reloadDrawer = async () => {
    if (!reviewStudentId) return;
    try {
      const data = await get(
        `/api/teacher/classes/${selectedClassId}/students/${reviewStudentId}?assessmentId=${selectedAssessmentId}`
      );
      setDrawerData(data);
      loadClassResults();
    } catch (err) {
      console.error(err);
    }
  };

  // Load comparative analytics
  const loadComparison = async () => {
    if (!selectedClassId || !preId || !postId) return;
    setCompareLoading(true);
    try {
      const data = await get(
        `/api/teacher/classes/${selectedClassId}/compare?pre=${preId}&post=${postId}`
      );
      setCompareData(data);
    } catch (err) {
      showToast(err.message);
    } finally {
      setCompareLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'compare') {
      loadComparison();
    }
  }, [selectedClassId, preId, postId, activeSubTab]);

  const currentClass = classes.find((c) => c.id === selectedClassId);

  if (loading && classes.length === 0) {
    return (
      <div className="empty">
        <span className="spinner" />
      </div>
    );
  }

  const classModal = (
    <ClassModal
      isOpen={isClassModalOpen}
      onClose={() => setIsClassModalOpen(false)}
      onCreated={async (c) => {
        setIsClassModalOpen(false);
        showToast(`Class "${c.name}" created.`);
        await fetchClasses(c.id);
      }}
    />
  );

  if (classes.length === 0) {
    return (
      <div className="card empty stack">
        <div>You have no classes yet. Create a class section, or ask the Administrator to assign you to one.</div>
        <div><button className="btn primary" onClick={() => setIsClassModalOpen(true)}>Create class</button></div>
        {classModal}
      </div>
    );
  }

  return (
    <div className="stack">
      {classModal}
      {/* ---------------- SUB-TAB: CLASS RESULTS ---------------- */}
      {activeSubTab === 'class-results' && (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>Class Results</h1>
              <div className="muted">
                Where is the class strong, and where are the learning gaps?
                {(joinCode || currentClass?.join_code) && (
                  <>
                    {' '}• Join Code:{' '}
                    <code style={{ fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                      {joinCode || currentClass?.join_code}
                    </code>{' '}
                    <button
                      type="button"
                      className="btn sm"
                      style={{ padding: '2px 8px', fontSize: '0.78rem' }}
                      onClick={() => {
                        navigator.clipboard?.writeText(joinCode || currentClass?.join_code || '');
                        showToast('Join code copied!');
                      }}
                    >
                      Copy
                    </button>
                  </>
                )}
              </div>
            </div>
            <div>
              <label htmlFor="teacher-cls">Class</label>
              <select
                id="teacher-cls"
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  const cls = classes.find((c) => c.id === e.target.value);
                  // always reset: a class with no assessments must not keep the previous class's selection
                  setSelectedAssessmentId(cls?.assessments[0]?.id || '');
                  setPreId(cls?.assessments.find((a) => a.type === 'pretest')?.id || '');
                  setPostId(cls?.assessments.find((a) => a.type === 'posttest')?.id || '');
                  setResultsData(null);
                }}
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="teacher-asm">Assessment</label>
              <select
                id="teacher-asm"
                value={selectedAssessmentId}
                onChange={(e) => setSelectedAssessmentId(e.target.value)}
              >
                {currentClass?.assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                fetchClasses();
                loadClassResults();
              }}
            >
              Refresh
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setIsClassModalOpen(true)}
            >
              New Section
            </button>
          </div>

          {joinRequests.filter((r) => r.status === 'pending').length > 0 && (
            <div className="card stack">
              <h3>
                Pending Class Join Requests{' '}
                <span className="chip warn">{joinRequests.filter((r) => r.status === 'pending').length}</span>
              </h3>
              {joinRequests
                .filter((r) => r.status === 'pending')
                .map((r) => (
                  <div
                    key={r.id}
                    className="row"
                    style={{ justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line)' }}
                  >
                    <div>
                      <b>{r.student_name}</b>{' '}
                      <span className="muted small">(@{r.student_username})</span>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn sm ok"
                        onClick={() => handleRespondJoin(r.id, 'approve')}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="btn sm danger"
                        onClick={() => handleRespondJoin(r.id, 'decline')}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
              ))}
            </div>
          )}
          {resultsError && <div className="banner bad" role="alert">Could not load results: {resultsError}</div>}
          {!selectedAssessmentId && !loading && (
            <div className="card empty">This class has no assessments yet. Create one in the Item Bank.</div>
          )}

          {loading ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : resultsData?.empty ? (
            <div className="card empty">
              <h3>{resultsData.message}</h3>
              <div className="small">Results appear as soon as students submit.</div>
            </div>
          ) : resultsData ? (
            <div className="stack-gap">
              <div className="grid g4">
                <div className="card stat">
                  <b>
                    {resultsData.summary.completed}
                    <span style={{ fontSize: '1rem' }}> / {resultsData.summary.enrolled}</span>
                  </b>
                  <span>students completed</span>
                </div>
                <div className="card stat">
                  <b>{Math.round(resultsData.summary.average)}%</b>
                  <span>class average</span>
                </div>
                <div className="card stat">
                  <b>{resultsData.summary.open_flags}</b>
                  <span>AI flags awaiting your review</span>
                </div>
                <div className="card stat">
                  <b style={{ fontSize: '1.1rem', lineHeight: 1.4 }}>
                    {resultsData.least_learned.length > 0
                      ? resultsData.least_learned.map((c) => c.short).join(', ')
                      : 'None below 75%'}
                  </b>
                  <span>least-learned competencies</span>
                </div>
              </div>

              {/* Heatmap */}
              <div className="card" style={{ overflowX: 'auto' }}>
                <h2 style={{ marginBottom: 12 }}>Mastery Heatmap</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      {resultsData.competencies.map((c) => (
                        <th key={c.id} className="heat" style={{ background: 'none' }}>
                          {c.short}
                        </th>
                      ))}
                      <th className="heat" style={{ background: 'none' }}>
                        Overall
                      </th>
                      <th>Flags</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ background: 'var(--primary-soft)' }}>
                      <td>
                        <b>Class average</b>
                      </td>
                      {resultsData.competencies.map((c) => (
                        <td key={c.id} className="heat" style={heatStyle(c.avg)}>
                          {c.avg}%
                        </td>
                      ))}
                      <td className="heat" style={heatStyle(resultsData.summary.average)}>
                        {Math.round(resultsData.summary.average)}%
                      </td>
                      <td />
                      <td />
                    </tr>
                    {resultsData.students.map((st) => (
                      <tr key={st.id}>
                        <td>{st.name}</td>
                        {st.status === 'completed' ? (
                          <>
                            {resultsData.competencies.map((c) => (
                              <td
                                key={c.id}
                                className="heat"
                                style={heatStyle(st.competencies[c.id])}
                              >
                                {st.competencies[c.id]}%
                              </td>
                            ))}
                            <td className="heat" style={heatStyle(st.percentage)}>
                              {Math.round(st.percentage)}%
                            </td>
                            <td>
                              {st.open_flags > 0 ? (
                                <span className="chip warn">{st.open_flags} to review</span>
                              ) : st.total_flags > 0 ? (
                                <span className="chip ok">Reviewed</span>
                              ) : (
                                <span className="muted small">none</span>
                              )}
                            </td>
                            <td className="right">
                              <button
                                className="btn sm"
                                onClick={() => openReviewDrawer(st.id)}
                              >
                                Review
                              </button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td
                              colSpan={resultsData.competencies.length + 1}
                              className="muted small"
                              style={{ textAlign: 'center' }}
                            >
                              Not started
                            </td>
                            <td />
                            <td />
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Misconceptions & AI transparency info */}
              <div className="grid g2">
                <div className="card">
                  <h2 style={{ marginBottom: 10 }}>Most Common Flagged Misconceptions</h2>
                  {resultsData.top_misconceptions.length > 0 ? (
                    resultsData.top_misconceptions.map((m) => (
                      <div key={m.code} style={{ marginBottom: 10 }}>
                        <div
                          className="row small"
                          style={{ justifyContent: 'space-between', marginBottom: 4 }}
                        >
                          <span>{m.label}</span>
                          <b>{m.count}</b>
                        </div>
                        <div className="bar mid">
                          <i
                            style={{
                              width: `${(m.count / resultsData.top_misconceptions[0].count) * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="muted">No misconception flags in this assessment.</div>
                  )}
                  <div className="small muted" style={{ marginTop: 8 }}>
                    Flags are advisory. Overridden flags are excluded.
                  </div>
                </div>

                <div className="card">
                  <h2 style={{ marginBottom: 10 }}>Human-in-the-Loop Safeguards</h2>
                  <div className="small stack">
                    <div>
                      1. <b>Deterministic scoring</b>: Student scores come strictly from the official answer key.
                    </div>
                    <div>
                      2. <b>Teacher-validated rules</b>: Distractor tags are based on vetted pedagogical literature.
                    </div>
                    <div>
                      3. <b>Advisory AI explanations</b>: AI never makes final decisions or sees student PII.
                    </div>
                    <div>
                      4. <b>Teacher Authority</b>: You can confirm, correct, or override every flag. Practice recommendations require your approval before reaching students.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* ---------------- SUB-TAB: PRE/POST COMPARISON ---------------- */}
      {activeSubTab === 'compare' && (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>Pre-test vs Post-test Analytics</h1>
              <div className="muted">
                Assess learning gains using Hake's normalized gain formula. Only students who completed both assessments are paired.
              </div>
            </div>
            <div>
              <label htmlFor="cmp-cls">Class</label>
              <select
                id="cmp-cls"
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cmp-pre">Before (Pre-test)</label>
              <select id="cmp-pre" value={preId} onChange={(e) => setPreId(e.target.value)}>
                {currentClass?.assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cmp-post">After (Post-test)</label>
              <select id="cmp-post" value={postId} onChange={(e) => setPostId(e.target.value)}>
                {currentClass?.assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {compareLoading ? (
            <div className="empty">
              <span className="spinner" />
            </div>
          ) : compareData?.empty ? (
            <div className="card empty">{compareData.message}</div>
          ) : compareData ? (
            <div className="stack-gap">
              <div className="grid g4">
                <div className="card stat">
                  <b>{compareData.summary.pre_avg}%</b>
                  <span>pre-test average</span>
                </div>
                <div className="card stat">
                  <b>{compareData.summary.post_avg}%</b>
                  <span>post-test average</span>
                </div>
                <div className="card stat">
                  <b>
                    {compareData.summary.class_gain === null
                      ? 'n/a'
                      : compareData.summary.class_gain.toFixed(2)}
                  </b>
                  <span>
                    class normalized gain &lt;g&gt;{' '}
                    <span
                      className={`chip ${
                        compareData.summary.class_category === 'high'
                          ? 'ok'
                          : compareData.summary.class_category === 'medium'
                          ? 'warn'
                          : 'bad'
                      }`}
                    >
                      {compareData.summary.class_category.toUpperCase()}
                    </span>
                  </span>
                </div>
                <div className="card stat">
                  <b>{compareData.summary.paired}</b>
                  <span>
                    students compared
                    {compareData.summary.not_paired > 0
                      ? ` (${compareData.summary.not_paired} missing a test)`
                      : ''}
                  </span>
                </div>
              </div>

              {/* Visual SVG Comparison Chart */}
              <div className="card chartwrap">
                <div
                  className="row"
                  style={{ justifyContent: 'space-between', marginBottom: 12 }}
                >
                  <h2>Pre vs Post by Student</h2>
                  <div className="legend">
                    <span>
                      <i style={{ background: 'var(--muted)', opacity: 0.55 }} />
                      Pre-test
                    </span>
                    <span>
                      <i style={{ background: 'var(--primary)' }} />
                      Post-test
                    </span>
                    <span>Values below names: Hake gain &lt;g&gt;</span>
                  </div>
                </div>

                <ComparisonSvgChart students={compareData.students} />
              </div>

              <div className="grid g2">
                {/* Students Gains Table */}
                <div className="card" style={{ overflowX: 'auto' }}>
                  <h2 style={{ marginBottom: 10 }}>Student Gains</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Pre</th>
                        <th>Post</th>
                        <th>&lt;g&gt;</th>
                        <th>Level</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compareData.students.map((r) => (
                        <tr key={r.student_id}>
                          <td>{r.name}</td>
                          <td>{r.pre}%</td>
                          <td>{r.post}%</td>
                          <td>
                            <b>{r.gain === null ? 'n/a' : r.gain.toFixed(2)}</b>
                          </td>
                          <td>
                            <span
                              className={`chip ${
                                r.category === 'high'
                                  ? 'ok'
                                  : r.category === 'medium'
                                  ? 'warn'
                                  : 'bad'
                              }`}
                            >
                              {r.category.toUpperCase()}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="small muted" style={{ marginTop: 8 }}>
                    Formula: &lt;g&gt; = (post% − pre%) / (100 − pre%). High: ≥ 0.70, Medium: 0.30–0.69, Low: &lt; 0.30.
                  </div>
                </div>

                <div className="stack">
                  {/* Competency Change */}
                  <div className="card">
                    <h2 style={{ marginBottom: 10 }}>Competency Change</h2>
                    <table>
                      <thead>
                        <tr>
                          <th>Competency</th>
                          <th>Pre</th>
                          <th>Post</th>
                          <th>Delta</th>
                        </tr>
                      </thead>
                      <tbody>
                        {compareData.competencies.map((k) => (
                          <tr key={k.id}>
                            <td>{k.short}</td>
                            <td>{k.pre}%</td>
                            <td>{k.post}%</td>
                            <td className="heat" style={heatStyle(50 + k.delta * 1.5)}>
                              {k.delta >= 0 ? `+${k.delta}` : k.delta}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Misconception Reduction */}
                  <div className="card">
                    <h2 style={{ marginBottom: 10 }}>Misconception Reduction</h2>
                    <table>
                      <thead>
                        <tr>
                          <th>Category</th>
                          <th>Pre</th>
                          <th>Post</th>
                          <th>Reduction</th>
                        </tr>
                      </thead>
                      <tbody>
                        {compareData.misconceptions.map((m) => (
                          <tr key={m.code}>
                            <td>{m.label}</td>
                            <td>{m.pre}</td>
                            <td>{m.post}</td>
                            <td>
                              {m.reduction_pct === null ? (
                                '-'
                              ) : (
                                <span className={m.reduction_pct >= 0 ? 'chip ok' : 'chip bad'}>
                                  {m.reduction_pct}%
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Export Buttons */}
              <div className="row no-print">
                <a
                  className="btn primary"
                  href={`/api/teacher/classes/${selectedClassId}/export.csv?pre=${preId}&post=${postId}`}
                  download="quizmap-pre-post-report.csv"
                >
                  Download CSV Evaluation Report
                </a>
                <button
                  type="button"
                  className="btn"
                  onClick={() => window.print()}
                >
                  Print / Save PDF Report
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* ---------------- STUDENT REVIEW DRAWER ---------------- */}
      <Drawer isOpen={Boolean(reviewStudentId)} onClose={() => setReviewStudentId(null)}>
        {drawerLoading || !drawerData ? (
          <div className="empty">
            <span className="spinner" />
          </div>
        ) : (
          <StudentReviewDrawerContent
            data={drawerData}
            taxonomy={taxonomy}
            onClose={() => setReviewStudentId(null)}
            onReload={reloadDrawer}
            showToast={showToast}
          />
        )}
      </Drawer>
    </div>
  );
}

// ---------------- Review Drawer Content Component ----------------
function StudentReviewDrawerContent({ data, taxonomy, onClose, onReload, showToast }) {
  const [overrideNotes, setOverrideNotes] = useState({});
  const [showOverrideField, setShowOverrideField] = useState({});
  const [selectedCategories, setSelectedCategories] = useState({});
  const [editingRec, setEditingRec] = useState({});
  const [recTexts, setRecTexts] = useState({});
  const [busy, setBusy] = useState(false);

  const { student, attempt, competencies, flags, recommendations, history, questions = [], summary } = data;

  const handleConfirmFlag = async (flagId) => {
    setBusy(true);
    try {
      const corrected = selectedCategories[flagId];
      await patch(`/api/teacher/flags/${flagId}`, {
        status: 'confirmed',
        corrected_category: corrected,
      });
      showToast('Flag confirmed.');
      await onReload();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOverrideFlag = async (flagId) => {
    const note = overrideNotes[flagId] || '';
    if (note.trim().length < 3) {
      showToast('Please provide a reason for overriding this flag (minimum 3 characters).');
      return;
    }
    setBusy(true);
    try {
      await patch(`/api/teacher/flags/${flagId}`, {
        status: 'overridden',
        notes: note,
      });
      showToast('Flag overridden.');
      await onReload();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApproveRec = async (recId) => {
    setBusy(true);
    try {
      await patch(`/api/teacher/recommendations/${recId}`, { action: 'approve' });
      showToast('Recommendation approved for student.');
      await onReload();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditedRec = async (recId) => {
    const text = recTexts[recId] || '';
    if (text.trim().length < 5) {
      showToast('Please enter the revised recommendation text (minimum 5 characters).');
      return;
    }
    setBusy(true);
    try {
      await patch(`/api/teacher/recommendations/${recId}`, {
        action: 'edit',
        text,
      });
      showToast('Edited recommendation saved.');
      setEditingRec({ ...editingRec, [recId]: false });
      await onReload();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>{student.name}</h2>
          <div className="muted small">
            Score {attempt.raw_score}/{attempt.total_possible} ({Math.round(attempt.percentage)}%) •{' '}
            {when(attempt.submitted_at)}
          </div>
        </div>
        <button className="btn sm" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        {competencies.map((c) => (
          <CompetencyBar key={c.id} competency={c} />
        ))}
      </div>

      {summary && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3 style={{ marginBottom: 8 }}>All questions</h3>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            <span className="chip ok">{summary.correct} correct</span>
            <span className="chip bad">{summary.wrong} wrong</span>
            <span className={`chip ${summary.unanswered ? 'warn' : 'gray'}`}>{summary.unanswered} not answered</span>
          </div>
          {summary.unanswered > 0 && (
            <div className="banner warn small" style={{ marginBottom: 10 }}>
              {summary.unanswered} question(s) were left blank and scored zero. This is not the same as answering wrongly, so no misconception can be inferred for them.
            </div>
          )}
          <div className="stack">
            {questions.map((q) => (
              <details key={q.item_id} className="review-item" open={q.status !== 'correct'}>
                <summary>
                  <b>Question {q.position}</b>{' '}
                  <span className={`chip ${q.status === 'correct' ? 'ok' : q.status === 'wrong' ? 'bad' : 'warn'}`}>
                    {q.status === 'correct' ? 'Correct' : q.status === 'wrong' ? 'Wrong' : 'Not answered'}
                  </span>
                </summary>
                <div style={{ marginTop: 8 }}>{q.stem}</div>
                <SystemDisplay lines={q.system} />
                <div className="small" style={{ marginTop: 8 }}>
                  Student answer: <MathText className="bold">{q.chosen ?? 'no answer'}</MathText>
                  {q.status !== 'correct' && (
                    <>
                      {' '}• Correct answer: <MathText className="bold">{q.correct_answer}</MathText>
                    </>
                  )}
                  {q.flag_label && <> • <span className="chip warn">{q.flag_label}</span></>}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      <h3 style={{ margin: '20px 0 0' }}>
        Possible Misconceptions <span className="muted small">({flags.length})</span>
      </h3>
      <div className="small muted">
        These flags are advisory suggestions. Review and confirm, correct, or override them.
      </div>

      {flags.length === 0 ? (
        <div className="card empty">No misconception flags for this attempt.</div>
      ) : (
        flags.map((f) => {
          const isOverridden = f.status === 'overridden';
          const isConfirmed = f.status === 'confirmed';

          return (
            <div key={f.id} className={`flag ${f.status}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>Question {f.item.position}</b>
                <span>
                  {f.status === 'advisory' ? (
                    <span className="chip warn">Advisory: needs review</span>
                  ) : isConfirmed ? (
                    <span className="chip ok">Confirmed</span>
                  ) : (
                    <span className="chip gray">Overridden</span>
                  )}
                </span>
              </div>

              <div className="small" style={{ marginTop: 6 }}>
                {f.item.stem}
              </div>
              <SystemDisplay lines={f.item.system} />

              <div className="small">
                Student chose <MathText className="bold">{f.chosen}</MathText> • correct is{' '}
                <MathText className="bold">{f.correct_answer}</MathText>
              </div>

              <div className="row" style={{ marginTop: 8 }}>
                <span className="chip">{f.label}</span>
                {f.confidence === 'pattern' ? (
                  <span className="chip bad">
                    Possible pattern: observed {f.evidence_count}x in this test
                  </span>
                ) : (
                  <span className="chip gray">Single occurrence: weak evidence</span>
                )}
              </div>

              <div
                className="aibox"
                style={{
                  background: f.ai_status === 'ai' ? 'var(--ai-soft)' : 'var(--line)',
                }}
              >
                <span className={`chip ${f.ai_status === 'ai' ? 'ai' : 'gray'}`}>
                  {f.ai_status === 'ai'
                    ? 'AI-generated explanation (Advisory)'
                    : f.ai_status === 'pending'
                    ? 'AI pending'
                    : 'Standard checking tip (AI unavailable)'}
                </span>{' '}
                {f.ai_explanation}
              </div>

              {f.teacher_notes && (
                <div className="small" style={{ marginTop: 8 }}>
                  <b>Your note:</b> {f.teacher_notes}
                </div>
              )}

              <div className="row" style={{ marginTop: 12 }}>
                <select
                  style={{ width: 'auto', maxWidth: 220 }}
                  value={selectedCategories[f.id] || f.category}
                  onChange={(e) =>
                    setSelectedCategories({ ...selectedCategories, [f.id]: e.target.value })
                  }
                  aria-label="Category"
                >
                  {taxonomy.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <button
                  className="btn sm ok"
                  disabled={busy}
                  onClick={() => handleConfirmFlag(f.id)}
                >
                  Confirm{isConfirmed ? ' again' : ''}
                </button>

                {!isOverridden && (
                  <button
                    className="btn sm danger"
                    onClick={() =>
                      setShowOverrideField({
                        ...showOverrideField,
                        [f.id]: !showOverrideField[f.id],
                      })
                    }
                  >
                    Override...
                  </button>
                )}
              </div>

              {showOverrideField[f.id] && !isOverridden && (
                <div className="override field" style={{ marginTop: 10 }}>
                  <label>Why is this not a recurring misconception? (Mandatory note)</label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    placeholder="e.g. Careless computational slip, not a systematic procedural misunderstanding"
                    value={overrideNotes[f.id] || ''}
                    onChange={(e) =>
                      setOverrideNotes({ ...overrideNotes, [f.id]: e.target.value })
                    }
                  />
                  <div style={{ marginTop: 8 }}>
                    <button
                      className="btn sm danger"
                      disabled={busy}
                      onClick={() => handleOverrideFlag(f.id)}
                    >
                      Save Override
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}

      <h3 style={{ margin: '22px 0 0' }}>Recommended Practice</h3>
      <div className="small muted">Students only see these after you approve them.</div>

      {recommendations.length === 0 ? (
        <div className="card empty">All competencies mastered: nothing to recommend.</div>
      ) : (
        recommendations.map((r) => {
          const isDraft = r.status === 'draft';
          const isEditing = editingRec[r.id];

          return (
            <div
              key={r.id}
              className="flag"
              style={{
                borderLeft: `4px solid ${isDraft ? 'var(--warn)' : 'var(--ok)'}`,
              }}
            >
              <div className="row">
                <span className="chip">{r.competency}</span>
                <span className={`chip ${isDraft ? 'warn' : 'ok'}`}>
                  {isDraft ? 'Draft: hidden from student' : r.status === 'edited' ? 'Edited & Approved' : 'Approved'}
                </span>
              </div>

              <div style={{ marginTop: 6 }}>{r.edited_text || r.text}</div>

              <div className="row" style={{ marginTop: 8 }}>
                {isDraft && (
                  <button
                    className="btn sm ok"
                    disabled={busy}
                    onClick={() => handleApproveRec(r.id)}
                  >
                    Approve
                  </button>
                )}
                <button
                  className="btn sm"
                  onClick={() => {
                    setEditingRec({ ...editingRec, [r.id]: !isEditing });
                    setRecTexts({ ...recTexts, [r.id]: r.edited_text || r.text });
                  }}
                >
                  Edit
                </button>
              </div>

              {isEditing && (
                <div className="edit field" style={{ marginTop: 8 }}>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={recTexts[r.id] || ''}
                    onChange={(e) =>
                      setRecTexts({ ...recTexts, [r.id]: e.target.value })
                    }
                  />
                  <div style={{ marginTop: 8 }}>
                    <button
                      className="btn sm primary"
                      disabled={busy}
                      onClick={() => handleSaveEditedRec(r.id)}
                    >
                      Save & Approve
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}

      {history.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <h3>Your Review Audit Trail</h3>
          {history.map((h, i) => (
            <div key={i} className="small muted" style={{ marginTop: 4 }}>
              {when(h.created_at)}: {h.target_type} {h.action}
              {h.notes ? ` — "${h.notes}"` : ''}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Pre vs Post SVG Bar Chart Component ----------------
function ComparisonSvgChart({ students }) {
  if (!students || !students.length) return null;

  const W = 920;
  const H = 290;
  const L = 36;
  const B = 44;
  const T0 = 10;
  const w = (W - L) / students.length;
  const bw = Math.min(18, w / 2.6);

  const y = (v) => T0 + (H - B - T0) * (1 - (v || 0) / 100);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pre-test and post-test scores per student">
      {[0, 25, 50, 75, 100].map((g) => (
        <React.Fragment key={g}>
          <line x1={L} x2={W} y1={y(g)} y2={y(g)} stroke="var(--line)" />
          <text x={L - 6} y={y(g) + 4} textAnchor="end">
            {g}
          </text>
        </React.Fragment>
      ))}

      {students.map((r, i) => {
        const cx = L + w * i + w / 2;
        const preY = y(r.pre);
        const postY = y(r.post);
        const baseZero = y(0);

        return (
          <React.Fragment key={r.student_id}>
            <rect
              x={cx - bw - 1}
              y={preY}
              width={bw}
              height={baseZero - preY}
              rx={3}
              fill="var(--muted)"
              opacity={0.55}
            >
              <title>{`${r.name} pre: ${r.pre}%`}</title>
            </rect>

            <rect
              x={cx + 1}
              y={postY}
              width={bw}
              height={baseZero - postY}
              rx={3}
              fill="var(--primary)"
            >
              <title>{`${r.name} post: ${r.post}%`}</title>
            </rect>

            <text x={cx} y={H - 26} textAnchor="middle">
              {r.name.split(' ')[0]}
            </text>

            <text
              x={cx}
              y={H - 11}
              textAnchor="middle"
              style={{ fill: 'var(--ink)', fontWeight: 700 }}
            >
              {r.gain === null ? 'n/a' : `${r.gain >= 0 ? '+' : ''}${r.gain.toFixed(2)}`}
            </text>
          </React.Fragment>
        );
      })}
    </svg>
  );
}
