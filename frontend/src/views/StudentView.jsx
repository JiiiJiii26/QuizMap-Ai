import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post, patch, when, cleanAiText } from '../api';
import { MathText, SystemDisplay } from '../components/MathDisplay';
import { CompetencyBar } from '../components/CompetencyBar';
import { Modal } from '../components/Modal';
import { PasswordInput } from '../components/PasswordInput';

export function StudentView({ activeSubTab = 'assessments' }) {
  const { user, refreshUser, showToast } = useAuth();
  const [assessments, setAssessments] = useState([]);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinRequests, setJoinRequests] = useState([]);
  const [joining, setJoining] = useState(false);

  // Active view: 'list' | 'taking' | 'result'
  const [view, setView] = useState('list');
  const [activeClassId, setActiveClassId] = useState('');
  const [activeAttemptId, setActiveAttemptId] = useState(null);
  const [activeAssessmentId, setActiveAssessmentId] = useState(null);

  const loadJoinRequests = async () => {
    try {
      const res = await get('/api/student/join-requests');
      setJoinRequests(res.requests || []);
    } catch {
      // ignore
    }
  };

  const handleJoinClass = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    try {
      await post('/api/student/join-requests', { code: joinCode });
      setJoinCode('');
      showToast('Join request sent to the teacher!');
      loadJoinRequests();
    } catch (err) {
      showToast(err.message);
    } finally {
      setJoining(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [assRes, profRes] = await Promise.all([
        get(`/api/student/assessments${activeClassId ? `?classId=${activeClassId}` : ''}`),
        get('/api/student/profile'),
        refreshUser(),
      ]);
      setAssessments(assRes.assessments || []);
      setProfile(profRes || null);
      loadJoinRequests();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view === 'list' && activeSubTab === 'assessments') {
      loadData();
    }
  }, [view, activeSubTab, activeClassId]);

  useEffect(() => {
    if (user?.classes?.length > 0 && !activeClassId) {
      setActiveClassId(user.classes[0].id);
    }
  }, [user]);

  if (activeSubTab === 'profile') {
    return <StudentProfileView user={user} refreshUser={refreshUser} showToast={showToast} />;
  }

  if (view === 'taking') {
    return (
      <AssessmentPlayer
        assessmentId={activeAssessmentId}
        onFinished={(attemptId) => {
          setActiveAttemptId(attemptId);
          setView('result');
        }}
        onCancel={() => setView('list')}
      />
    );
  }

  if (view === 'result') {
    return (
      <AssessmentResult
        attemptId={activeAttemptId}
        onBack={() => setView('list')}
      />
    );
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div className="grow">
          <h1>Hi, {user.full_name.split(' ')[0]}</h1>
          <div className="muted">Your assigned assessments and learning profile.</div>
        </div>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            setIsJoinModalOpen(true);
            loadJoinRequests();
          }}
        >
          Join Class
        </button>
      </div>

      {user.classes && user.classes.length === 0 && (
        <div className="banner warn" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>
            You are not enrolled in a class yet. Enter a Join Code provided by your teacher to join a section.
          </span>
          <button
            type="button"
            className="btn sm primary"
            onClick={() => {
              setIsJoinModalOpen(true);
              loadJoinRequests();
            }}
          >
            Join Class
          </button>
        </div>
      )}

      {joinRequests.some((r) => r.status === 'pending') && (
        <div className="banner info small">
          Pending class join request:{' '}
          <b>{joinRequests.filter((r) => r.status === 'pending').map((r) => r.class_name).join(', ')}</b>
          {' '}— waiting for your teacher to approve it.
        </div>
      )}

      {/* CLASS SELECTOR TABS */}
      {user?.classes?.length > 0 && (
        <div className="row" style={{ gap: 8, marginBottom: 16, overflowX: 'auto', paddingBottom: 4 }}>
          {user.classes.map((c) => (
            <button
              key={c.id}
              className={`btn ${activeClassId === c.id ? 'primary' : ''}`}
              onClick={() => setActiveClassId(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="empty">
          <span className="spinner" />
        </div>
      ) : (
        <div className="grid g2" style={{ gridTemplateColumns: '1.3fr 1fr', alignItems: 'start' }}>
          <section className="stack">
            <h2>Assessments</h2>
            {assessments.length === 0 ? (
              <div className="card empty">No assessments have been assigned to your class yet.</div>
            ) : (
              assessments.map((a) => {
                const at = a.attempt;
                let statusBadge, actionBtn;

                if (at && at.status === 'evaluated') {
                  if (a.show_results === false) {
                    statusBadge = <span className="chip ok">Submitted</span>;
                    actionBtn = (
                      <button className="btn" disabled>
                        Results hidden
                      </button>
                    );
                  } else {
                    statusBadge = <span className="chip ok">Completed - {Math.round(at.percentage)}%</span>;
                    actionBtn = (
                      <button
                        className="btn"
                        onClick={() => {
                          setActiveAttemptId(at.id);
                          setView('result');
                        }}
                      >
                        View results
                      </button>
                    );
                  }
                } else if (a.item_count === 0) {
                    statusBadge = <span className="chip gray">No questions</span>;
                    actionBtn = <button className="btn" disabled>Not available</button>;
                } else if (!a.is_open) {
                  statusBadge = <span className="chip gray">Closed</span>;
                  actionBtn = <button className="btn" disabled>Not available</button>;
                } else if (at) {
                  statusBadge = <span className="chip warn">In progress</span>;
                  actionBtn = (
                    <button
                      className="btn primary"
                      onClick={() => {
                        setActiveAssessmentId(a.id);
                        setView('taking');
                      }}
                    >
                      Continue
                    </button>
                  );
                } else {
                  statusBadge = <span className="chip">Ready</span>;
                  actionBtn = (
                    <button
                      className="btn primary"
                      onClick={() => {
                        setActiveAssessmentId(a.id);
                        setView('taking');
                      }}
                    >
                      Start
                    </button>
                  );
                }

                const kind = { pretest: 'Diagnostic', posttest: 'Follow-up', practice: 'Practice' }[a.type] || a.type;

                return (
                  <div key={a.id} className="card row">
                    <div className="grow">
                      <div className="row" style={{ marginBottom: 4 }}>
                        <h3>{a.title}</h3>
                        {statusBadge}
                      </div>
                      <div className="muted small">
                        {a.class_name ? `${a.class_name} • ` : ''}{kind} • {a.item_count} items • {a.description}
                      </div>
                    </div>
                    {actionBtn}
                  </div>
                );
              })
            )}
          </section>

          <section className="stack">
            <h2>My learning profile</h2>
            <div className="card">
              {profile && profile.latest ? (
                <>
                  <div className="muted small" style={{ marginBottom: 10 }}>
                    Latest: {profile.latest.title}
                  </div>
                  {profile.latest.competencies.map((c) => (
                    <CompetencyBar key={c.id} competency={c} />
                  ))}
                </>
              ) : (
                <div className="muted">Complete an assessment to see your skills here.</div>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginBottom: 8 }}>Practice approved by your teacher</h3>
              {profile && profile.recommendations && profile.recommendations.length > 0 ? (
                profile.recommendations.map((r, i) => (
                  <div key={i} style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
                    <span className="chip">{r.competency}</span>
                    <div style={{ marginTop: 4 }}>{r.text}</div>
                  </div>
                ))
              ) : (
                <div className="muted small">
                  Nothing yet. Your teacher reviews recommendations before they appear here.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      <Modal
        isOpen={isJoinModalOpen}
        onClose={() => setIsJoinModalOpen(false)}
        title="Join a Class"
      >
        <form className="stack" onSubmit={handleJoinClass}>
          <div className="muted small">
            Enter the 6-character join code provided by your teacher to send a join request.
          </div>
          <div className="row">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. A1B2C3"
              maxLength={10}
              autoFocus
              style={{ flex: 1, fontFamily: 'ui-monospace, monospace', letterSpacing: '0.08em' }}
            />
            <button type="submit" className="btn primary" disabled={joining || !joinCode.trim()}>
              {joining ? <span className="spinner" /> : 'Request Join'}
            </button>
          </div>

          {joinRequests.length > 0 && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <div className="small muted" style={{ marginBottom: 6 }}>
                <b>Your Join Requests</b>
              </div>
              {joinRequests.map((r) => (
                <div key={r.id} className="row small" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                  <span>{r.class_name}</span>
                  <span className={`chip ${r.status === 'approved' ? 'ok' : r.status === 'declined' ? 'bad' : 'warn'}`}>
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

// ---------------- Assessment Player Component ----------------
function AssessmentPlayer({ assessmentId, onFinished, onCancel }) {
  const [data, setData] = useState(null);
  const [answers, setAnswers] = useState({});
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [showWarning, setShowWarning] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const submittingRef = useRef(false);

  useEffect(() => {
    async function start() {
      try {
        const res = await post(`/api/assessments/${assessmentId}/start`);
        setData(res);
        const draft = localStorage.getItem(`qm_draft_${res.attempt_id}`);
        if (draft) {
          try {
            setAnswers(JSON.parse(draft));
          } catch {
            // ignore corrupt draft
          }
        }
      } catch (err) {
        setErrorBanner(err.message);
      } finally {
        setLoading(false);
      }
    }
    start();
  }, [assessmentId]);

  useEffect(() => {
    if (!data) return;
    const interval = setInterval(() => {
      const startMs = Date.parse(data.started_at);
      const secs = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      setElapsed(secs);
    }, 1000);
    return () => clearInterval(interval);
  }, [data]);

  const saveAnswers = (next) => {
    setAnswers(next);
    if (data) {
      try {
        localStorage.setItem(`qm_draft_${data.attempt_id}`, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
    }
  };

  const isAnswered = (it) => {
    const v = answers[it.id];
    return typeof v === 'string' ? v.trim() !== '' : Boolean(v);
  };

  const handleSelectOption = (itemId, optionId) => {
    const next = { ...answers, [itemId]: optionId };
    saveAnswers(next);
    setErrorBanner('');
  };

  const handleTextAnswer = (itemId, text) => {
    const next = { ...answers, [itemId]: text };
    saveAnswers(next);
    setErrorBanner('');
  };

  const executeSubmit = async () => {
    if (submittingRef.current) return; // ignore double clicks
    submittingRef.current = true;
    setSubmitting(true);
    setErrorBanner('');
    try {
      await post(`/api/attempts/${data.attempt_id}/submit`, { answers });
      try {
        localStorage.removeItem(`qm_draft_${data.attempt_id}`);
      } catch {
        // ignore
      }
      onFinished(data.attempt_id);
    } catch (err) {
      setErrorBanner(
        err.network
          ? 'Connection lost. Your answers are saved on this device. Press Submit to retry.'
          : err.message
      );
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmitClick = () => {
    if (!data || submittingRef.current) return;
    const answeredCount = data.items.filter(isAnswered).length;
    const total = data.items.length;
    if (answeredCount < total) {
      setShowWarning(true);
    } else {
      executeSubmit();
    }
  };

  if (loading) {
    return (
      <div className="empty">
        <span className="spinner" />
      </div>
    );
  }

  if (errorBanner && !data) {
    return (
      <div className="card player stack">
        <div className="banner bad">{errorBanner}</div>
        <button className="btn" onClick={onCancel}>
          Back to Assessments
        </button>
      </div>
    );
  }

  const items = Array.isArray(data.items) ? data.items : [];
  const currentItem = items[idx];
  if (!currentItem) {
    const message = items.length
      ? 'This question is unavailable. Return to the assessment list and try again.'
      : 'This assessment does not have any questions yet. Please ask your teacher.';
    return (
      <div className="card player stack">
        <div className="banner bad">{message}</div>
        <button className="btn" onClick={onCancel}>
          Back to Assessments
        </button>
      </div>
    );
  }
  const answeredCount = items.filter(isAnswered).length;
  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  return (
    <div className="player stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="grow">
          <h2>{data.assessment.title}</h2>
          <div className="muted small">{data.assessment.instructions}</div>
        </div>
        <div className="card" style={{ padding: '8px 14px' }}>
          <span className="muted small">Time </span>
          <span className="timer">
            {mins}:{secs}
          </span>
        </div>
      </div>

      <div>
        <div className="row small muted" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <span>
            {answeredCount} of {items.length} answered
          </span>
          <span>
            Item {idx + 1} of {items.length}
          </span>
        </div>
        <div className="meter" role="progressbar">
          <i style={{ width: `${(answeredCount / items.length) * 100}%` }} />
        </div>
        <div className="pbar" style={{ marginTop: 12 }}>
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              className={`${i === idx ? 'cur' : isAnswered(it) ? 'done' : ''}`}
              disabled={submitting}
              onClick={() => setIdx(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>

      {errorBanner && <div className="banner bad">{errorBanner}</div>}

      <div className="card">
        <div className="muted small">Question {idx + 1}</div>
        <h3 style={{ fontSize: '1.12rem', margin: '4px 0 6px' }}>{currentItem.stem}</h3>
        <SystemDisplay lines={currentItem.system} showGraph={currentItem.competency_method === 'graphing'} />

        {currentItem.item_type === 'fill_blank' ? (
          <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
            <label htmlFor={`fib-${currentItem.id}`}>Your Answer</label>
            <input
              id={`fib-${currentItem.id}`}
              value={answers[currentItem.id] || ''}
              onChange={(e) => handleTextAnswer(currentItem.id, e.target.value)}
              placeholder="Type your answer here..."
              maxLength={120}
            />
          </div>
        ) : (
          <div role="radiogroup" aria-label="Answer choices" style={{ marginTop: 14 }}>
            {(currentItem.options || []).map((opt, k) => {
              const isSelected = answers[currentItem.id] === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`opt ${isSelected ? 'sel' : ''}`}
                  onClick={() => handleSelectOption(currentItem.id, opt.id)}
                >
                  <span className="k">{'ABCDE'[k]}</span>
                  <MathText>{opt.text}</MathText>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button
          type="button"
          className="btn"
          disabled={idx === 0 || submitting}
          onClick={() => setIdx(Math.max(0, idx - 1))}
        >
          Back
        </button>

        <div className="row">
          {idx < items.length - 1 && (
            <button
              type="button"
              className="btn primary"
              disabled={submitting}
              onClick={() => setIdx(Math.min(items.length - 1, idx + 1))}
            >
              Next
            </button>
          )}

          <button
            type="button"
            className={`btn ${idx === items.length - 1 ? 'primary' : ''}`}
            disabled={submitting}
            onClick={handleSubmitClick}
          >
            {submitting ? <><span className="spinner" /> Submitting…</> : 'Submit'}
          </button>
        </div>
      </div>

      {submitting && (
        <div className="modal-bg" role="status" aria-live="polite">
          <div className="modal" style={{ textAlign: 'center' }}>
            <span className="spinner" style={{ width: 28, height: 28 }} />
            <h3 style={{ marginTop: 12 }}>Submitting your answers…</h3>
            <div className="muted small">Please keep this page open. This can take a few seconds.</div>
          </div>
        </div>
      )}

      <Modal
        isOpen={showWarning}
        onClose={() => setShowWarning(false)}
        title="Submit with unanswered items?"
      >
        <p>
          You have <b>{items.length - answeredCount}</b> unanswered item(s).
          Unanswered items count as zero.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => setShowWarning(false)}>
            Go back
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setShowWarning(false);
              executeSubmit();
            }}
          >
            Submit anyway
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ---------------- Assessment Result Component ----------------
function AssessmentResult({ attemptId, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let timer;
    let tries = 0;

    async function fetchResult() {
      try {
        const res = await get(`/api/student/attempts/${attemptId}`);
        setData(res);
        if (res.ai && res.ai.pending && ++tries < 8) {
          timer = setTimeout(fetchResult, 1500);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    fetchResult();
    return () => clearTimeout(timer);
  }, [attemptId]);

  if (loading || !data) {
    return (
      <div className="empty">
        <span className="spinner" />
      </div>
    );
  }

  if (data.results_hidden) {
    return (
      <div className="stack" style={{ maxWidth: 680, margin: '0 auto' }}>
        <button className="btn sm" onClick={onBack} style={{ width: 'fit-content' }}>
          ← Back to Assessments
        </button>
        <div className="card stack">
          <div className="row">
            <h2>{data.assessment.title}</h2>
            <span className="chip ok">Submitted</span>
          </div>
          <div className="banner info">
            {data.message || 'Your assessment has been submitted. Results are currently hidden by your teacher.'}
          </div>
          <div className="muted small">Submitted {when(data.attempt.submitted_at)}</div>
        </div>
      </div>
    );
  }

  const { attempt, assessment, competencies, review, recommendations, pending_recommendations, ai } = data;

  return (
    <div className="stack" style={{ maxWidth: 860, margin: '0 auto' }}>
      <button className="btn sm" onClick={onBack} style={{ width: 'fit-content' }}>
        ← Back to Assessments
      </button>

      <div className="card row" style={{ gap: 24 }}>
        <div className="ring" style={{ '--p': attempt.percentage }}>
          <b>{Math.round(attempt.percentage)}%</b>
        </div>
        <div className="grow">
          <h1>{assessment.title}</h1>
          <div className="muted">
            Score: <b>{attempt.raw_score} / {attempt.total_possible}</b> • submitted {when(attempt.submitted_at)}
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            Scores are computed from the answer key. Diagnostic feedback is advisory until your teacher reviews it.
          </div>
        </div>
      </div>

      {ai && ai.pending && (
        <div className="banner ai" role="status">
          <span className="spinner" /> Generating advisory AI explanations... your score is already final.
        </div>
      )}

      {ai && ai.unavailable && (
        <div className="banner warn" role="status">
          {ai.notice}
        </div>
      )}

      <div className="card">
        <h2 style={{ marginBottom: 14 }}>Skills Breakdown</h2>
        {competencies.map((c) => (
          <CompetencyBar key={c.id} competency={c} />
        ))}
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Recommended Practice</h2>
        {recommendations.length > 0 ? (
          recommendations.map((rec) => (
            <div key={rec.id} style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
              <span className="chip">{rec.competency}</span>{' '}
              <span className="chip ok">Approved by your teacher</span>
              <div style={{ marginTop: 4 }}>{rec.text}</div>
            </div>
          ))
        ) : pending_recommendations > 0 ? (
          <div className="banner info">
            Your teacher is reviewing your practice recommendations. They will appear here once approved.
          </div>
        ) : (
          <div className="muted">Great work! All competencies mastered; no extra practice assigned.</div>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 12 }}>Review Answers</h2>
        <div className="stack">
          {review.map((item) => (
            <details
              key={item.item_id}
              className={`review-item ${item.is_correct ? 'right' : 'wrong'}`}
              open={!item.is_correct}
            >
              <summary>
                <b>Question {item.position}</b>{' '}
                <span className={`chip ${item.is_correct ? 'ok' : 'bad'}`}>
                  {item.is_correct ? 'Correct' : item.chosen ? 'Incorrect' : 'Not answered'}
                </span>
              </summary>
              <div style={{ marginTop: 8 }}>
                <div>{item.stem}</div>
                <SystemDisplay lines={item.system} showGraph={item.competency_method === 'graphing'} />
              </div>
              <div className="small" style={{ marginTop: 8 }}>
                Your answer: <MathText className="bold">{item.chosen || 'none'}</MathText>
                {!item.is_correct && (
                  <>
                    {' '}• Correct answer:{' '}
                    <MathText className="bold">{item.correct_answer}</MathText>
                  </>
                )}
              </div>

              {item.hint && (
                <div className="hintbox">
                  <b>Checking Tip:</b> {item.hint}
                </div>
              )}

              {item.ai_explanation && (
                <div className="aibox">
                  <span className="chip ai">AI-generated</span> {cleanAiText(item.ai_explanation)}
                  <div className="small muted" style={{ marginTop: 4 }}>
                    Advisory explanation • Not yet verified by your teacher.
                  </div>
                </div>
              )}

              {item.confirmed_misconception && (
                <div className="banner info" style={{ marginTop: 10 }}>
                  Your teacher confirmed this error pattern: <b>{item.confirmed_misconception}</b>
                </div>
              )}
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Student Profile & Join Class Component ----------------
function StudentProfileView({ user, refreshUser, showToast }) {
  const [fullName, setFullName] = useState(user.full_name || '');
  const [email, setEmail] = useState(user.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setErrors({});

    const nextErrs = {};
    if (/\d/.test(fullName)) nextErrs.full_name = 'Full name cannot contain numbers.';
    if (newPassword || currentPassword) {
      if (!currentPassword) nextErrs.current_password = 'Enter your current password.';
      if (newPassword.length < 6) nextErrs.new_password = 'New password must be at least 6 characters.';
      if (newPassword !== confirmNewPassword) nextErrs.confirm_new_password = 'Passwords do not match.';
    }
    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs);
      return;
    }

    setSaving(true);
    try {
      await patch('/api/auth/profile', {
        full_name: fullName,
        email,
        ...(newPassword ? { current_password: currentPassword, new_password: newPassword } : {}),
      });
      await refreshUser();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast('Profile updated successfully.');
    } catch (err) {
      if (err.details) setErrors(err.details);
      else setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 860, margin: '0 auto' }}>
      <div className="page-head">
        <div>
          <h1>My Profile</h1>
          <div className="muted">View and update your account details, password, and class sections.</div>
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <form className="card stack" onSubmit={handleSaveProfile} noValidate>
          <h2>Account &amp; Password</h2>
          {errors.form && <div className="banner bad">{errors.form}</div>}

          <div className="field">
            <label>Username</label>
            <input value={user.username} disabled />
          </div>

          <div className={`field ${errors.full_name ? 'bad' : ''}`}>
            <label>Full Name</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            {errors.full_name && <div className="err">{errors.full_name}</div>}
          </div>

          <div className={`field ${errors.email ? 'bad' : ''}`}>
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            {errors.email && <div className="err">{errors.email}</div>}
          </div>

          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <h3 style={{ marginBottom: 8 }}>Change Password (optional)</h3>
            <div className={`field ${errors.current_password ? 'bad' : ''}`}>
              <label>Current Password</label>
              <PasswordInput value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
              {errors.current_password && <div className="err">{errors.current_password}</div>}
            </div>
            <div className={`field ${errors.new_password ? 'bad' : ''}`}>
              <label>New Password</label>
              <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              {errors.new_password && <div className="err">{errors.new_password}</div>}
            </div>
            <div className={`field ${errors.confirm_new_password ? 'bad' : ''}`}>
              <label>Confirm New Password</label>
              <PasswordInput value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} />
              {errors.confirm_new_password && <div className="err">{errors.confirm_new_password}</div>}
            </div>
          </div>

          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Save Changes'}
          </button>
        </form>

        <div className="stack">
          <div className="card stack">
            <h2>My Class Sections</h2>
            {user.classes && user.classes.length > 0 ? (
              <div className="row" style={{ gap: 8 }}>
                {user.classes.map((c) => (
                  <span key={c.id} className="chip ok">
                    {c.name}
                  </span>
                ))}
              </div>
            ) : (
              <div className="muted small">Not enrolled in any class section yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}