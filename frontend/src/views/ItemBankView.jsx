import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post, put, patch, del, when } from '../api';
import { MathText, SystemDisplay } from '../components/MathDisplay';
import { Modal } from '../components/Modal';

const TYPE_LABEL = { multiple_choice: 'Multiple choice', true_false: 'True / False', fill_blank: 'Fill in the blank' };
const asmLabel = (a) => `${a.title}${a.class_name ? ` — ${a.class_name}` : ''}`;

export function ItemBankView() {
  const { competencies, taxonomy, showToast } = useAuth();
  const [items, setItems] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [classes, setClasses] = useState([]);
  const [competencyFilter, setCompetencyFilter] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [editingItem, setEditingItem] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState(null);
  const [isAssessmentModalOpen, setIsAssessmentModalOpen] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState(null);
  const [isAiQuizModalOpen, setIsAiQuizModalOpen] = useState(false);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(null);
  const [assessmentDetails, setAssessmentDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const openAssessmentDetails = async (id) => {
    setSelectedAssessmentId(id);
    setLoadingDetails(true);
    try {
      const res = await get(`/api/assessments/${id}/details`);
      setAssessmentDetails(res);
    } catch (err) {
      showToast(err.message);
      setSelectedAssessmentId(null);
    } finally {
      setLoadingDetails(false);
    }
  };

  const loadItems = async (comp = competencyFilter, ass = assessmentFilter) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (comp) qs.append('competency', comp);
      if (ass) qs.append('assessment', ass);
      const queryStr = qs.toString();
      const res = await get(`/api/items${queryStr ? `?${queryStr}` : ''}`);
      setItems(res.items || []);
      setAssessments(res.assessments || []);
      setClasses(res.classes || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadItems(competencyFilter, assessmentFilter); }, [competencyFilter, assessmentFilter]);

  const handleOpenNew = () => { setEditingItem(null); setIsModalOpen(true); };
  const handleOpenEdit = (item) => { setEditingItem(item); setIsModalOpen(true); };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    try {
      await del(`/api/items/${deletingItem.id}`);
      showToast('Item deleted.');
      setDeletingItem(null);
      loadItems();
      if (selectedAssessmentId) openAssessmentDetails(selectedAssessmentId);
    } catch (err) { showToast(err.message); }
  };

  const handleToggleAssessment = async (a) => {
    try {
      await patch(`/api/assessments/${a.id}/status`, { is_open: !a.is_open });
      showToast(a.is_open ? 'Assessment closed.' : 'Assessment opened.');
      loadItems();
      if (selectedAssessmentId === a.id) openAssessmentDetails(a.id);
    } catch (err) { showToast(err.message); }
  };

  const handleToggleResults = async (a) => {
    try {
      await patch(`/api/assessments/${a.id}/results-visibility`, { show_results: !a.show_results });
      showToast(a.show_results ? 'Student results hidden.' : 'Student results visible.');
      loadItems();
      if (selectedAssessmentId === a.id) openAssessmentDetails(a.id);
    } catch (err) { showToast(err.message); }
  };

  return (
    <div className="stack">
      {selectedAssessmentId ? (
        <div className="stack">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="btn sm" onClick={() => { setSelectedAssessmentId(null); setAssessmentDetails(null); }}>
              ← Back to Item Bank
            </button>
          </div>

          {loadingDetails || !assessmentDetails ? (
            <div className="empty"><span className="spinner" /></div>
          ) : (
            <>
              <div className="page-head">
                <div className="grow">
                  <h1>{assessmentDetails.assessment.title}</h1>
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>
                    <span className={`chip ${assessmentDetails.assessment.is_open ? 'ok' : 'gray'}`}>
                      {assessmentDetails.assessment.is_open ? 'Open' : 'Closed'}
                    </span>
                    <span className={`chip ${assessmentDetails.assessment.show_results !== false ? 'ok' : 'warn'}`}>
                      {assessmentDetails.assessment.show_results !== false ? 'Results Visible' : 'Results Hidden'}
                    </span>
                    {assessmentDetails.assessment.locked && <span className="chip gray">Items Locked (Attempts Exist)</span>}
                    <span className="muted small">
                      {assessmentDetails.assessment.class_name ? `${assessmentDetails.assessment.class_name} • ` : ''}
                      {assessmentDetails.assessment.type} • {assessmentDetails.items.length} item(s)
                    </span>
                  </div>
                  {assessmentDetails.assessment.description && (
                    <div className="muted small" style={{ marginTop: 6 }}>{assessmentDetails.assessment.description}</div>
                  )}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn" onClick={() => { setEditingAssessment(assessmentDetails.assessment); setIsAssessmentModalOpen(true); }}>
                    Edit Assessment
                  </button>
                  <button className="btn" onClick={() => handleToggleResults(assessmentDetails.assessment)}>
                    {assessmentDetails.assessment.show_results !== false ? 'Hide Results' : 'Show Results'}
                  </button>
                  <button className="btn" onClick={() => handleToggleAssessment(assessmentDetails.assessment)}>
                    {assessmentDetails.assessment.is_open ? 'Close' : 'Open'}
                  </button>
                  {!assessmentDetails.assessment.locked && (
                    <button className="btn primary" onClick={handleOpenNew}>Add Item</button>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h2 style={{ margin: 0 }}>Results &amp; Respondents</h2>
                  <div className="row small" style={{ gap: 12 }}>
                    <span>Completed: <b>{assessmentDetails.summary.completed} / {assessmentDetails.summary.total_students}</b></span>
                    <span>Average: <b>{assessmentDetails.summary.average !== null ? `${assessmentDetails.summary.average}%` : '—'}</b></span>
                  </div>
                </div>
                {assessmentDetails.respondents.length === 0 ? (
                  <div className="empty">No students are enrolled in this class yet.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Username</th>
                          <th>Status</th>
                          <th>Score</th>
                          <th>Submitted</th>
                          <th>Open Flags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {assessmentDetails.respondents.map((r) => (
                          <tr key={r.student_id}>
                            <td><b>{r.name}</b></td>
                            <td className="muted small">{r.username}</td>
                            <td>
                              {r.status === 'evaluated' ? <span className="chip ok">Completed</span>
                                : r.status === 'in_progress' ? <span className="chip warn">In Progress</span>
                                : <span className="chip gray">Not Started</span>}
                            </td>
                            <td>
                              {r.status === 'evaluated'
                                ? `${Math.round(r.percentage)}% (${r.raw_score}/${r.total_possible})`
                                : '—'}
                            </td>
                            <td className="small muted">{r.submitted_at ? when(r.submitted_at) : '—'}</td>
                            <td>{r.open_flags > 0 ? <span className="chip warn">{r.open_flags} advisory</span> : <span className="muted small">0</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <h2>Questions ({assessmentDetails.items.length})</h2>
              {assessmentDetails.items.length === 0 ? (
                <div className="card empty">No questions in this assessment yet.</div>
              ) : (
                <div className="grid g2">
                  {assessmentDetails.items.map((i) => (
                    <div key={i.id} className="card">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="chip">{i.competency_short}</span>
                          <span className="chip gray">{TYPE_LABEL[i.item_type] || TYPE_LABEL.multiple_choice}</span>
                        </div>
                        <span className="small muted">Q{i.position}</span>
                      </div>
                      <div style={{ marginTop: 8 }}>{i.stem}</div>
                      <SystemDisplay lines={i.system} showGraph={i.competency_short === 'Graphing'} />
                      {i.item_type === 'fill_blank' ? (
                        <div className="small row" style={{ gap: 8, marginTop: 8 }}>
                          <span className="chip ok">Correct Answer</span>
                          <MathText className="bold">{i.correct_answer}</MathText>
                        </div>
                      ) : (
                        <div style={{ marginTop: 8 }}>
                          {(i.options || []).map((o) => {
                            const tag = taxonomy.find((t) => t.code === o.misconception_code);
                            return (
                              <div key={o.id} className="small row" style={{ gap: 8, margin: '4px 0', alignItems: 'center' }}>
                                <b>{o.id}</b>
                                <MathText>{o.text}</MathText>
                                {o.correct ? (<span className="chip ok">Correct</span>) : tag ? (<span className="chip warn">{tag.label}</span>) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="row" style={{ marginTop: 12 }}>
                        {i.locked ? (
                          <span className="chip gray">Locked: attempts exist</span>
                        ) : (
                          <>
                            <button className="btn sm" onClick={() => handleOpenEdit(i)}>Edit Item</button>
                            <button className="btn sm danger" onClick={() => setDeletingItem(i)}>Delete</button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
      <div className="page-head">
        <div className="grow">
          <h1>Item Bank</h1>
          <div className="muted">Every question is aligned to a DepEd competency; error choices are tagged with vetted misconception categories.</div>
        </div>
        <div>
          <label htmlFor="comp-filter">Competency</label>
          <select id="comp-filter" value={competencyFilter} onChange={(e) => setCompetencyFilter(e.target.value)}>
            <option value="">All Competencies</option>
            {competencies.map((c) => (<option key={c.id} value={c.id}>{c.short}</option>))}
          </select>
        </div>
        <div>
          <label htmlFor="ass-filter">Assessment</label>
          <select id="ass-filter" value={assessmentFilter} onChange={(e) => setAssessmentFilter(e.target.value)}>
            <option value="">All Assessments</option>
            {assessments.map((a) => (<option key={a.id} value={a.id}>{asmLabel(a)}</option>))}
          </select>
        </div>
        <button className="btn" onClick={() => { setEditingAssessment(null); setIsAssessmentModalOpen(true); }}>New Assessment</button>
        <button className="btn" onClick={() => setIsAiQuizModalOpen(true)}>Generate Quiz with AI</button>
        <button className="btn primary" onClick={handleOpenNew}>New Item</button>
      </div>

      {assessments.length > 0 && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Assessments</h2>
          <div className="stack">
            {assessments.filter((a) => !assessmentFilter || a.id === assessmentFilter).map((a) => (
              <div key={a.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line)' }}>
                <div className="grow" style={{ cursor: 'pointer' }} onClick={() => openAssessmentDetails(a.id)}>
                  <b>{a.title}</b>{' '}
                  <span className={`chip ${a.is_open ? 'ok' : 'gray'}`}>{a.is_open ? 'Open' : 'Closed'}</span>{' '}
                  <span className={`chip ${a.show_results !== false ? 'ok' : 'warn'}`}>{a.show_results !== false ? 'Results Visible' : 'Results Hidden'}</span>{' '}
                  {a.locked && <span className="chip gray">Locked</span>}
                  <div className="small muted">{a.class_name ? `${a.class_name} • ` : ''}{a.type} • {a.item_count} item(s)</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => openAssessmentDetails(a.id)}>View &amp; Edit</button>
                  <button className="btn sm" onClick={() => handleToggleResults(a)}>{a.show_results !== false ? 'Hide Results' : 'Show Results'}</button>
                  <button className="btn sm" onClick={() => handleToggleAssessment(a)}>{a.is_open ? 'Close' : 'Open'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="small muted">
        {items.length} item(s) found. Items in assessments that already possess student attempts are locked to protect data integrity.
      </div>

      {loading ? (
        <div className="empty"><span className="spinner" /></div>
      ) : items.length === 0 ? (
        <div className="card empty">No items match your filter selection.</div>
      ) : (
        <div className="grid g2">
          {items.map((i) => (
            <div key={i.id} className="card">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="chip">{i.competency_short}</span>
                  <span className="chip gray">{TYPE_LABEL[i.item_type] || TYPE_LABEL.multiple_choice}</span>
                </div>
                <span className="small muted">{i.assessment_title.replace(/^.*?:\s*/, '')} • Q{i.position}</span>
              </div>
              <div style={{ marginTop: 8 }}>{i.stem}</div>
              <SystemDisplay lines={i.system} showGraph={i.competency_short === 'Graphing'} />

              {i.item_type === 'fill_blank' ? (
                <div className="small row" style={{ gap: 8, marginTop: 8 }}>
                  <span className="chip ok">Correct Answer</span>
                  <MathText className="bold">{i.correct_answer}</MathText>
                </div>
              ) : (
                <div style={{ marginTop: 8 }}>
                  {(i.options || []).map((o) => {
                    const tag = taxonomy.find((t) => t.code === o.misconception_code);
                    return (
                      <div key={o.id} className="small row" style={{ gap: 8, margin: '4px 0', alignItems: 'center' }}>
                        <b>{o.id}</b>
                        <MathText>{o.text}</MathText>
                        {o.correct ? (<span className="chip ok">Correct</span>) : tag ? (<span className="chip warn">{tag.label}</span>) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="row" style={{ marginTop: 12 }}>
                {i.locked ? (
                  <span className="chip gray">Locked: attempts exist</span>
                ) : (
                  <>
                    <button className="btn sm" onClick={() => handleOpenEdit(i)}>Edit Item</button>
                    <button className="btn sm danger" onClick={() => setDeletingItem(i)}>Delete</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
        </>
      )}

      <ItemEditorModal
        isOpen={isModalOpen}
        item={editingItem}
        defaultAssessmentId={selectedAssessmentId || ''}
        assessments={assessments}
        competencies={competencies}
        taxonomy={taxonomy}
        showToast={showToast}
        onClose={() => setIsModalOpen(false)}
        onSaved={() => {
          setIsModalOpen(false);
          loadItems();
          if (selectedAssessmentId) openAssessmentDetails(selectedAssessmentId);
          showToast('Item saved successfully.');
        }}
      />

      <Modal isOpen={Boolean(deletingItem)} onClose={() => setDeletingItem(null)} title="Delete assessment item?">
        <p>Remove <b>Q{deletingItem?.position}</b> from <b>{deletingItem?.assessment_title}</b>? This cannot be undone.</p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => setDeletingItem(null)}>Cancel</button>
          <button className="btn danger" onClick={handleConfirmDelete}>Delete Item</button>
        </div>
      </Modal>

      <AssessmentModal
        isOpen={isAssessmentModalOpen}
        assessment={editingAssessment}
        classes={classes}
        onClose={() => { setIsAssessmentModalOpen(false); setEditingAssessment(null); }}
        onSaved={(saved) => {
          setIsAssessmentModalOpen(false);
          setEditingAssessment(null);
          if (!editingAssessment) setAssessmentFilter(saved.id);
          loadItems();
          if (selectedAssessmentId === saved.id) openAssessmentDetails(saved.id);
          showToast(editingAssessment ? 'Assessment updated.' : 'Assessment created.');
        }}
      />

      <AiQuizModal
        isOpen={isAiQuizModalOpen}
        classes={classes}
        competencies={competencies}
        onClose={() => setIsAiQuizModalOpen(false)}
        onGenerated={(res) => {
          setIsAiQuizModalOpen(false);
          setAssessmentFilter(res.assessment.id);
          loadItems(competencyFilter, res.assessment.id);
          showToast(`Generated ${res.items.length} question(s) via ${res.source === 'gemini' ? 'Gemini AI' : 'Mock AI'}. Review or edit them below, then click Open when ready.`);
        }}
      />
    </div>
  );
}

function ItemEditorModal({ isOpen, item, defaultAssessmentId = '', assessments, competencies, taxonomy, showToast, onClose, onSaved }) {
  const [assessmentId, setAssessmentId] = useState('');
  const [competencyId, setCompetencyId] = useState('');
  const [itemType, setItemType] = useState('multiple_choice');
  const [stem, setStem] = useState('');
  const [systemText, setSystemText] = useState('');
  const [points, setPoints] = useState(1);
  const [correctIdx, setCorrectIdx] = useState(0);
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [options, setOptions] = useState([
    { text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' },
  ]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [autoTagOnSave, setAutoTagOnSave] = useState(true);

  useEffect(() => {
    if (item) {
      setAssessmentId(item.assessment_id);
      setCompetencyId(item.competency_id);
      const t = item.item_type || 'multiple_choice';
      setItemType(t);
      setStem(item.stem || '');
      setSystemText((item.system || []).join('\n'));
      setPoints(item.points || 1);
      setCorrectAnswer(item.correct_answer || '');
      if (t === 'true_false') {
        const opts = (item.options || []).map((o) => ({ text: o.text || '', code: o.misconception_code || '' }));
        setOptions(opts.length === 2 ? opts : [{ text: 'True', code: '' }, { text: 'False', code: '' }]);
        const cIdx = (item.options || []).findIndex((o) => o.correct);
        setCorrectIdx(cIdx >= 0 ? cIdx : 0);
      } else if (t === 'fill_blank') {
        // fill_blank has no options
      } else {
        const opts = (item.options || []).map((o) => ({ text: o.text || '', code: o.misconception_code || '' }));
        while (opts.length < 4) opts.push({ text: '', code: '' });
        setOptions(opts);
        const cIdx = (item.options || []).findIndex((o) => o.correct);
        setCorrectIdx(cIdx >= 0 ? cIdx : 0);
      }
    } else {
      const unlocked = assessments.find((a) => !a.locked);
      setAssessmentId(defaultAssessmentId || (unlocked || assessments[0])?.id || '');
      setCompetencyId(competencies[0]?.id || '');
      setItemType('multiple_choice');
      setStem('');
      setSystemText('');
      setPoints(1);
      setCorrectIdx(0);
      setCorrectAnswer('');
      setOptions([{ text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' }]);
    }
    setErrors({});
    setAutoTagOnSave(!item);
  }, [item, assessments, competencies, isOpen]);

  const handleItemTypeChange = (nextType) => {
    setItemType(nextType);
    setErrors({});
    if (nextType === 'true_false') {
      setOptions([{ text: 'True', code: '' }, { text: 'False', code: '' }]);
      setCorrectIdx(0);
    } else if (nextType === 'multiple_choice' && options.length < 4) {
      setOptions([{ text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' }, { text: '', code: '' }]);
    }
  };

  const handleOptionChange = (idx, field, val) => {
    const next = [...options];
    next[idx] = { ...next[idx], [field]: val };
    setOptions(next);
  };

  const handleAutoTag = async () => {
    const hasWrongOption = options.some((o, idx) => idx !== correctIdx && o.text.trim());
    if (!hasWrongOption) {
      showToast('Enter at least one incorrect answer choice first.');
      return;
    }
    setTagging(true);
    try {
      const res = await post('/api/items/suggest-tags', {
        stem,
        system: systemText.split('\n').map((s) => s.trim()).filter(Boolean),
        options: options.map((opt, idx) => ({ text: opt.text, correct: idx === correctIdx })),
      });
      if (Array.isArray(res.tags)) {
        setOptions((prev) => prev.map((opt, idx) => (
          idx === correctIdx ? opt : { ...opt, code: res.tags[idx] || '' }
        )));
        showToast(`Misconception tags chosen (${res.source === 'gemini' ? 'Gemini AI' : 'Mock AI'}).`);
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setTagging(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);

    let finalOptions = options;
    if (itemType !== 'fill_blank' && autoTagOnSave) {
      const needsTags = options.some((o, idx) => idx !== correctIdx && o.text.trim() && !o.code);
      if (needsTags) {
        try {
          const res = await post('/api/items/suggest-tags', {
            stem,
            system: systemText.split('\n').map((s) => s.trim()).filter(Boolean),
            options: options.map((opt, idx) => ({ text: opt.text, correct: idx === correctIdx })),
          });
          if (Array.isArray(res.tags)) {
            finalOptions = options.map((opt, idx) => (
              idx === correctIdx || opt.code ? opt : { ...opt, code: res.tags[idx] || '' }
            ));
            setOptions(finalOptions);
          }
        } catch {
          // Fall back to saving without AI tags if AI is unavailable
        }
      }
    }

    const payload = {
      assessment_id: assessmentId,
      competency_id: competencyId,
      item_type: itemType,
      stem,
      points: Number(points),
      system: systemText.split('\n').map((s) => s.trim()).filter(Boolean),
      ...(itemType === 'fill_blank'
        ? { correct_answer: correctAnswer }
        : {
            options: finalOptions.map((opt, idx) => ({
              text: opt.text,
              correct: idx === correctIdx,
              code: idx === correctIdx ? null : opt.code || null,
            })),
          }),
    };

    try {
      if (item) await put(`/api/items/${item.id}`, payload);
      else await post('/api/items', payload);
      onSaved();
    } catch (err) {
      if (err.details) setErrors(err.details);
      else setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={item ? 'Edit Assessment Item' : 'New Assessment Item'}>
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        {!item && (
          <div className="field">
            <label>Assessment</label>
            <select value={assessmentId} onChange={(e) => setAssessmentId(e.target.value)}>
              {assessments.map((a) => (<option key={a.id} value={a.id}>{asmLabel(a)}{a.locked ? ' (locked)' : ''}</option>))}
            </select>
            {errors.assessment_id && <div className="err">{errors.assessment_id}</div>}
          </div>
        )}

        <div className="field">
          <label>Question Type</label>
          <select value={itemType} onChange={(e) => handleItemTypeChange(e.target.value)}>
            <option value="multiple_choice">Multiple Choice</option>
            <option value="true_false">True or False</option>
            <option value="fill_blank">Fill in the Blank</option>
          </select>
        </div>

        <div className={`field ${errors.competency_id ? 'bad' : ''}`}>
          <label>Competency</label>
          <select value={competencyId} onChange={(e) => setCompetencyId(e.target.value)}>
            {competencies.map((c) => (<option key={c.id} value={c.id}>{c.short} ({c.code})</option>))}
          </select>
          {errors.competency_id && <div className="err">{errors.competency_id}</div>}
        </div>

        <div className={`field ${errors.stem ? 'bad' : ''}`}>
          <label>Question Stem</label>
          <textarea rows={2} maxLength={400} value={stem} onChange={(e) => setStem(e.target.value)} placeholder="e.g. Solve the system of linear equations by elimination. What is (x, y)?" />
          {errors.stem && <div className="err">{errors.stem}</div>}
        </div>

        <div className="field">
          <label>Equations <span className="muted small">(one per line, optional)</span></label>
          <textarea rows={2} value={systemText} onChange={(e) => setSystemText(e.target.value)} placeholder={'x + y = 6\nx - y = 2'} />
        </div>

        {itemType === 'fill_blank' ? (
          <div className={`field ${errors.correct_answer ? 'bad' : ''}`}>
            <label>Correct Answer <span className="muted small">(spaces and letter case are ignored when grading)</span></label>
            <input value={correctAnswer} onChange={(e) => setCorrectAnswer(e.target.value)} placeholder="e.g. (4, 2) or x = 4 or no solution" />
            {errors.correct_answer && <div className="err">{errors.correct_answer}</div>}
          </div>
        ) : (
          <div className={`field ${errors.options ? 'bad' : ''}`}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ margin: 0 }}>Answer Choices <span className="muted small">(select the radio for the correct option)</span></label>
              <button type="button" className="btn small" onClick={handleAutoTag} disabled={tagging || saving}>
                {tagging ? 'Tagging...' : 'Auto-Tag with AI'}
              </button>
            </div>
            {options.map((opt, k) => (
              <div key={k} className="opt-edit">
                <input type="radio" name="correct_choice" checked={correctIdx === k} onChange={() => setCorrectIdx(k)} aria-label={`Correct option ${'ABCD'[k]}`} />
                <input placeholder={`Option ${'ABCD'[k]}`} value={opt.text} readOnly={itemType === 'true_false'} onChange={(e) => handleOptionChange(k, 'text', e.target.value)} />
                <select value={correctIdx === k ? '' : opt.code} disabled={correctIdx === k} onChange={(e) => handleOptionChange(k, 'code', e.target.value)}>
                  <option value="">(no misconception tag)</option>
                  {taxonomy.map((t) => (<option key={t.code} value={t.code}>{t.label}</option>))}
                </select>
              </div>
            ))}
            <label className="row small muted" style={{ alignItems: 'center', gap: 6, marginTop: 4, cursor: 'pointer' }}>
              <input type="checkbox" checked={autoTagOnSave} onChange={(e) => setAutoTagOnSave(e.target.checked)} />
              Auto-tag untagged wrong choices with AI when saving
            </label>
            {errors.options && <div className="err">{errors.options}</div>}
          </div>
        )}

        <div className="field">
          <label>Points</label>
          <input type="number" min={1} max={5} value={points} onChange={(e) => setPoints(e.target.value)} style={{ width: 90 }} />
        </div>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={saving}>{saving ? <span className="spinner" /> : 'Save Item'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AssessmentModal({ isOpen, assessment = null, classes, onClose, onSaved }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState('practice');
  const [classId, setClassId] = useState('');
  const [description, setDescription] = useState('');
  const [isOpenFlag, setIsOpenFlag] = useState(true);
  const [showResultsFlag, setShowResultsFlag] = useState(true);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (assessment) {
        setTitle(assessment.title || '');
        setType(assessment.type || 'practice');
        setClassId(assessment.class_id || classes[0]?.id || '');
        setDescription(assessment.description || '');
        setIsOpenFlag(assessment.is_open !== false);
        setShowResultsFlag(assessment.show_results !== false);
      } else {
        setTitle(''); setType('practice'); setClassId(classes[0]?.id || ''); setDescription('');
        setIsOpenFlag(true); setShowResultsFlag(true);
      }
      setErrors({});
    }
  }, [isOpen, assessment, classes]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);
    try {
      const res = assessment
        ? await patch(`/api/assessments/${assessment.id}`, { title, type, description, is_open: isOpenFlag, show_results: showResultsFlag })
        : await post('/api/assessments', { title, type, class_id: classId, description, is_open: isOpenFlag, show_results: showResultsFlag });
      onSaved(res.assessment);
    } catch (err) {
      if (err.details) setErrors(err.details); else setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={assessment ? 'Edit Assessment' : 'New Assessment'}>
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        <div className={`field ${errors.title ? 'bad' : ''}`}>
          <label>Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Practice Set 2: Elimination Method" />
          {errors.title && <div className="err">{errors.title}</div>}
        </div>

        <div className="grid g2">
          {!assessment && (
            <div className={`field ${errors.class_id ? 'bad' : ''}`}>
              <label>Class</label>
              <select value={classId} onChange={(e) => setClassId(e.target.value)}>
                {classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
              </select>
              {errors.class_id && <div className="err">{errors.class_id}</div>}
            </div>
          )}
          <div className={`field ${errors.type ? 'bad' : ''}`}>
            <label>Type</label>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="pretest">Pre-test (Diagnostic)</option>
              <option value="practice">Practice</option>
              <option value="posttest">Post-test (Follow-up)</option>
            </select>
            {errors.type && <div className="err">{errors.type}</div>}
          </div>
        </div>

        <div className="field">
          <label>Description</label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description shown to students" />
        </div>

        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={isOpenFlag} onChange={(e) => setIsOpenFlag(e.target.checked)} style={{ width: 'auto' }} />
          Open for students immediately
        </label>

        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={showResultsFlag} onChange={(e) => setShowResultsFlag(e.target.checked)} style={{ width: 'auto' }} />
          Allow students to view results after submitting
        </label>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={saving}>{saving ? <span className="spinner" /> : assessment ? 'Save Changes' : 'Create Assessment'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AiQuizModal({ isOpen, classes, competencies, onClose, onGenerated }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState('practice');
  const [classId, setClassId] = useState('');
  const [competencyId, setCompetencyId] = useState('');
  const [itemType, setItemType] = useState('multiple_choice');
  const [count, setCount] = useState(4);
  const [topicHint, setTopicHint] = useState('');
  const [attachedFile, setAttachedFile] = useState(null);
  const [isOpenFlag, setIsOpenFlag] = useState(false);
  const [errors, setErrors] = useState({});
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle('');
      setType('practice');
      setClassId(classes[0]?.id || '');
      setCompetencyId('');
      setItemType('multiple_choice');
      setCount(4);
      setTopicHint('');
      setAttachedFile(null);
      setIsOpenFlag(false);
      setErrors({});
    }
  }, [isOpen, classes]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setAttachedFile(null);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, file: 'File must be 4 MB or smaller.' }));
      e.target.value = '';
      return;
    }
    setErrors((prev) => ({ ...prev, file: undefined }));
    const isText = file.type.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(file.name);
    if (isText) {
      const text = await file.text();
      setAttachedFile({ name: file.name, kind: 'text', text });
    } else {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const base64 = String(dataUrl).split(',')[1] || '';
      const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
      setAttachedFile({ name: file.name, kind: 'binary', mimeType, data: base64 });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrs = {};
    if (title.trim().length < 3) nextErrs.title = 'Enter a title (3-120 characters).';
    if (!classId) nextErrs.class_id = 'Choose a valid class.';
    if (Object.keys(nextErrs).length) {
      setErrors(nextErrs);
      return;
    }
    setErrors({});
    setGenerating(true);
    try {
      const res = await post('/api/assessments/generate-ai', {
        title: title.trim(),
        type,
        class_id: classId,
        competency_id: competencyId,
        item_type: itemType,
        count: Number(count),
        topic_hint: topicHint.trim(),
        source_text: attachedFile?.kind === 'text' ? attachedFile.text : '',
        attachments: attachedFile?.kind === 'binary' ? [{ mimeType: attachedFile.mimeType, data: attachedFile.data }] : [],
        is_open: isOpenFlag,
      });
      onGenerated(res);
    } catch (err) {
      if (err.details) setErrors(err.details);
      else setErrors({ form: err.message });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Generate Quiz with AI">
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        <div className="banner info small">
          AI will generate the questions and misconception tags automatically. Afterward, you can <b>Edit</b> or <b>Delete</b> any question before opening the quiz to students.
        </div>

        <div className={`field ${errors.title ? 'bad' : ''}`}>
          <label>Quiz Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. AI Practice: Solving by Elimination" />
          {errors.title && <div className="err">{errors.title}</div>}
        </div>

        <div className="row" style={{ gap: 12 }}>
          <div className={`field grow ${errors.class_id ? 'bad' : ''}`}>
            <label>Class</label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
            {errors.class_id && <div className="err">{errors.class_id}</div>}
          </div>

          <div className="field grow">
            <label>Assessment Type</label>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="practice">Practice Quiz</option>
              <option value="pretest">Pre-test (Diagnostic)</option>
              <option value="posttest">Post-test (Follow-up)</option>
            </select>
          </div>
        </div>

        <div className="row" style={{ gap: 12 }}>
          <div className="field grow">
            <label>Competency Focus</label>
            <select value={competencyId} onChange={(e) => setCompetencyId(e.target.value)}>
              <option value="">All Competencies (Mixed)</option>
              {competencies.map((c) => (<option key={c.id} value={c.id}>{c.short} ({c.code})</option>))}
            </select>
          </div>

          <div className="field grow">
            <label>Question Type</label>
            <select value={itemType} onChange={(e) => setItemType(e.target.value)}>
              <option value="multiple_choice">Multiple Choice</option>
              <option value="true_false">True or False</option>
              <option value="fill_blank">Fill in the Blank</option>
              <option value="mixed">Mixed Types</option>
            </select>
          </div>

          <div className="field" style={{ width: 110 }}>
            <label>Questions</label>
            <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
        </div>

        <div className="field">
          <label>Topic / Instructions for AI <span className="muted small">(optional)</span></label>
          <textarea rows={2} maxLength={200} value={topicHint} onChange={(e) => setTopicHint(e.target.value)} placeholder="e.g. Focus on word problems about ticket sales or integer solutions" />
        </div>

        <div className={`field ${errors.file ? 'bad' : ''}`}>
          <label>Reference File <span className="muted small">(optional — PDF, TXT, MD, CSV, or Image, max 4 MB)</span></label>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <input
              type="file"
              accept=".pdf,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
              onChange={handleFileChange}
              disabled={generating}
            />
            {attachedFile && (
              <button type="button" className="btn sm" onClick={() => setAttachedFile(null)} disabled={generating}>
                Remove
              </button>
            )}
          </div>
          {attachedFile && <div className="small muted">Attached: <b>{attachedFile.name}</b></div>}
          {errors.file && <div className="err">{errors.file}</div>}
        </div>

        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={isOpenFlag} onChange={(e) => setIsOpenFlag(e.target.checked)} style={{ width: 'auto' }} />
          Open for students immediately (leave unchecked to review &amp; edit first)
        </label>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose} disabled={generating}>Cancel</button>
          <button type="submit" className="btn primary" disabled={generating}>
            {generating ? <><span className="spinner" /> Generating...</> : 'Generate Quiz'}
          </button>
        </div>
      </form>
    </Modal>
  );
}