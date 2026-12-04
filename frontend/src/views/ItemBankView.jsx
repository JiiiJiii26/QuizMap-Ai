import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { get, post, put, patch, del } from '../api';
import { MathText, SystemDisplay } from '../components/MathDisplay';
import { Modal } from '../components/Modal';

export function ItemBankView() {
  const { competencies, taxonomy, showToast } = useAuth();
  const [items, setItems] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [classes, setClasses] = useState([]);
  const [competencyFilter, setCompetencyFilter] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [loading, setLoading] = useState(true);

  // Modal editor state
  const [editingItem, setEditingItem] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState(null);
  const [isAssessmentModalOpen, setIsAssessmentModalOpen] = useState(false);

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

  useEffect(() => {
    loadItems(competencyFilter, assessmentFilter);
  }, [competencyFilter, assessmentFilter]);

  const handleOpenNew = () => {
    setEditingItem(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
    setIsModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    try {
      await del(`/api/items/${deletingItem.id}`);
      showToast('Item deleted.');
      setDeletingItem(null);
      loadItems();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleToggleAssessment = async (a) => {
    try {
      await patch(`/api/assessments/${a.id}/status`, { is_open: !a.is_open });
      showToast(a.is_open ? 'Assessment closed.' : 'Assessment opened.');
      loadItems();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleToggleResults = async (a) => {
    try {
      await patch(`/api/assessments/${a.id}/results-visibility`, { show_results: !a.show_results });
      showToast(a.show_results ? 'Student results hidden.' : 'Student results visible.');
      loadItems();
    } catch (err) {
      showToast(err.message);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div className="grow">
          <h1>Item Bank</h1>
          <div className="muted">
            Every question is aligned to a DepEd competency; error choices are tagged with vetted misconception categories.
          </div>
        </div>
        <div>
          <label htmlFor="comp-filter">Competency</label>
          <select
            id="comp-filter"
            value={competencyFilter}
            onChange={(e) => setCompetencyFilter(e.target.value)}
          >
            <option value="">All Competencies</option>
            {competencies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ass-filter">Assessment</label>
          <select
            id="ass-filter"
            value={assessmentFilter}
            onChange={(e) => setAssessmentFilter(e.target.value)}
          >
            <option value="">All Assessments</option>
            {assessments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}{a.class_name ? ` (${a.class_name})` : ''}
              </option>
            ))}
          </select>
        </div>
        <button className="btn" onClick={() => setIsAssessmentModalOpen(true)}>
          New Assessment
        </button>
        <button className="btn primary" onClick={handleOpenNew}>
          New Item
        </button>
      </div>

      {/* Assessments summary & open/close controls */}
      {assessments.length > 0 && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Assessments</h2>
          <div className="stack">
            {assessments.map((a) => (
              <div
                key={a.id}
                className="row"
                style={{ justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line)' }}
              >
                <div className="grow">
                  <b>{a.title}</b>{' '}
                  <span className={`chip ${a.is_open ? 'ok' : 'gray'}`}>
                    {a.is_open ? 'Open' : 'Closed'}
                  </span>{' '}
                  <span className={`chip ${a.show_results !== false ? 'ok' : 'warn'}`}>
                    {a.show_results !== false ? 'Results Visible' : 'Results Hidden'}
                  </span>{' '}
                  {a.locked && <span className="chip gray">Locked</span>}
                  <div className="small muted">
                    {a.class_name ? `${a.class_name} • ` : ''}{a.type} • {a.item_count} item(s)
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => handleToggleResults(a)}>
                    {a.show_results !== false ? 'Hide Results' : 'Show Results'}
                  </button>
                  <button className="btn sm" onClick={() => handleToggleAssessment(a)}>
                    {a.is_open ? 'Close' : 'Open'}
                  </button>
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
        <div className="empty">
          <span className="spinner" />
        </div>
      ) : items.length === 0 ? (
        <div className="card empty">No items match your filter selection.</div>
      ) : (
        <div className="grid g2">
          {items.map((i) => (
            <div key={i.id} className="card">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="chip">{i.competency_short}</span>
                  <span className="chip gray">
                    {i.item_type === 'true_false'
                      ? 'True / False'
                      : i.item_type === 'fill_blank'
                      ? 'Fill in the Blank'
                      : 'Multiple Choice'}
                  </span>
                </div>
                <span className="small muted">
                  {i.assessment_title.replace(/^.*?:\s*/, '')} • Q{i.position}
                </span>
              </div>

              <div style={{ marginTop: 8 }}>{i.stem}</div>
              <SystemDisplay lines={i.system} />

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
                      <div
                        key={o.id}
                        className="small row"
                        style={{ gap: 8, margin: '4px 0', alignItems: 'center' }}
                      >
                        <b>{o.id}</b>
                        <MathText>{o.text}</MathText>
                        {o.correct ? (
                          <span className="chip ok">Correct</span>
                        ) : tag ? (
                          <span className="chip warn">{tag.label}</span>
                        ) : null}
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
                    <button className="btn sm" onClick={() => handleOpenEdit(i)}>
                      Edit Item
                    </button>
                    <button className="btn sm danger" onClick={() => setDeletingItem(i)}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Editor Modal */}
      <ItemEditorModal
        isOpen={isModalOpen}
        item={editingItem}
        assessments={assessments}
        competencies={competencies}
        taxonomy={taxonomy}
        onClose={() => setIsModalOpen(false)}
        onSaved={() => {
          setIsModalOpen(false);
          loadItems();
          showToast('Item saved successfully.');
        }}
      />

      {/* Delete Item Confirm Modal */}
      <Modal
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        title="Delete assessment item?"
      >
        <p>
          Remove <b>Q{deletingItem?.position}</b> from{' '}
          <b>{deletingItem?.assessment_title}</b>? This cannot be undone.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => setDeletingItem(null)}>
            Cancel
          </button>
          <button className="btn danger" onClick={handleConfirmDelete}>
            Delete Item
          </button>
        </div>
      </Modal>

      {/* New Assessment Modal */}
      <AssessmentModal
        isOpen={isAssessmentModalOpen}
        classes={classes}
        onClose={() => setIsAssessmentModalOpen(false)}
        onSaved={(created) => {
          setIsAssessmentModalOpen(false);
          setAssessmentFilter(created.id);
          loadItems();
          showToast('Assessment created.');
        }}
      />
    </div>
  );
}

// ---------------- Item Editor Modal Component ----------------
function ItemEditorModal({
  isOpen,
  item,
  assessments,
  competencies,
  taxonomy,
  onClose,
  onSaved,
}) {
  const [assessmentId, setAssessmentId] = useState('');
  const [competencyId, setCompetencyId] = useState('');
  const [itemType, setItemType] = useState('multiple_choice');
  const [stem, setStem] = useState('');
  const [systemText, setSystemText] = useState('');
  const [points, setPoints] = useState(1);
  const [correctIdx, setCorrectIdx] = useState(0);
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [options, setOptions] = useState([
    { text: '', code: '' },
    { text: '', code: '' },
    { text: '', code: '' },
    { text: '', code: '' },
  ]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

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
        const opts = (item.options || []).map((o) => ({
          text: o.text || '',
          code: o.misconception_code || '',
        }));
        setOptions(
          opts.length === 2
            ? opts
            : [
                { text: 'True', code: '' },
                { text: 'False', code: '' },
              ]
        );
        const cIdx = (item.options || []).findIndex((o) => o.correct);
        setCorrectIdx(cIdx >= 0 ? cIdx : 0);
      } else {
        const opts = (item.options || []).map((o) => ({
          text: o.text || '',
          code: o.misconception_code || '',
        }));
        while (opts.length < 4) opts.push({ text: '', code: '' });
        setOptions(opts);
        const cIdx = (item.options || []).findIndex((o) => o.correct);
        setCorrectIdx(cIdx >= 0 ? cIdx : 0);
      }
    } else {
      const unlocked = assessments.find((a) => !a.locked);
      setAssessmentId((unlocked || assessments[0])?.id || '');
      setCompetencyId(competencies[0]?.id || '');
      setItemType('multiple_choice');
      setStem('');
      setSystemText('');
      setPoints(1);
      setCorrectIdx(0);
      setCorrectAnswer('');
      setOptions([
        { text: '', code: '' },
        { text: '', code: '' },
        { text: '', code: '' },
        { text: '', code: '' },
      ]);
    }
    setErrors({});
  }, [item, assessments, competencies, isOpen]);

  const handleItemTypeChange = (nextType) => {
    setItemType(nextType);
    setErrors({});
    if (nextType === 'true_false') {
      setOptions([
        { text: 'True', code: '' },
        { text: 'False', code: '' },
      ]);
      setCorrectIdx(0);
    } else if (nextType === 'multiple_choice' && options.length < 4) {
      setOptions([
        { text: '', code: '' },
        { text: '', code: '' },
        { text: '', code: '' },
        { text: '', code: '' },
      ]);
      setCorrectIdx(0);
    }
  };

  const handleOptionChange = (idx, field, val) => {
    const next = [...options];
    next[idx] = { ...next[idx], [field]: val };
    setOptions(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);

    const payload = {
      assessment_id: assessmentId,
      competency_id: competencyId,
      item_type: itemType,
      stem,
      points: Number(points),
      system: systemText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(itemType === 'fill_blank'
        ? { correct_answer: correctAnswer }
        : {
            options: options.map((opt, idx) => ({
              text: opt.text,
              correct: idx === correctIdx,
              code: idx === correctIdx ? null : opt.code || null,
            })),
          }),
    };

    try {
      if (item) {
        await put(`/api/items/${item.id}`, payload);
      } else {
        await post('/api/items', payload);
      }
      onSaved();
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
    <Modal isOpen={isOpen} onClose={onClose} title={item ? 'Edit Assessment Item' : 'New Assessment Item'}>
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        {!item && (
          <div className="field">
            <label>Assessment</label>
            <select
              value={assessmentId}
              onChange={(e) => setAssessmentId(e.target.value)}
            >
              {assessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}{a.class_name ? ` (${a.class_name})` : ''}
                </option>
              ))}
            </select>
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
          <select
            value={competencyId}
            onChange={(e) => setCompetencyId(e.target.value)}
          >
            {competencies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short} ({c.code})
              </option>
            ))}
          </select>
          {errors.competency_id && <div className="err">{errors.competency_id}</div>}
        </div>

        <div className={`field ${errors.stem ? 'bad' : ''}`}>
          <label>Question Stem</label>
          <textarea
            rows={2}
            maxLength={400}
            value={stem}
            onChange={(e) => setStem(e.target.value)}
            placeholder="e.g. Solve the system of linear equations by elimination. What is (x, y)?"
          />
          {errors.stem && <div className="err">{errors.stem}</div>}
        </div>

        <div className="field">
          <label>
            Equations <span className="muted small">(one per line, optional)</span>
          </label>
          <textarea
            rows={2}
            value={systemText}
            onChange={(e) => setSystemText(e.target.value)}
            placeholder={'x + y = 6\nx - y = 2'}
          />
        </div>

        {itemType === 'fill_blank' ? (
          <div className={`field ${errors.correct_answer ? 'bad' : ''}`}>
            <label>
              Correct Answer{' '}
              <span className="muted small">(spaces and letter case are ignored when grading)</span>
            </label>
            <input
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
              placeholder="e.g. (4, 2) or x = 4 or no solution"
            />
            {errors.correct_answer && <div className="err">{errors.correct_answer}</div>}
          </div>
        ) : (
          <div className={`field ${errors.options ? 'bad' : ''}`}>
            <label>
              Answer Choices{' '}
              <span className="muted small">
                (select the radio for the correct option; optionally tag incorrect choices)
              </span>
            </label>

            {options.map((opt, k) => (
              <div key={k} className="opt-edit">
                <input
                  type="radio"
                  name="correct_choice"
                  checked={correctIdx === k}
                  onChange={() => setCorrectIdx(k)}
                  aria-label={`Correct option ${'ABCD'[k]}`}
                />
                <input
                  placeholder={`Option ${'ABCD'[k]}`}
                  value={opt.text}
                  readOnly={itemType === 'true_false'}
                  onChange={(e) => handleOptionChange(k, 'text', e.target.value)}
                />
                <select
                  value={correctIdx === k ? '' : opt.code}
                  disabled={correctIdx === k}
                  onChange={(e) => handleOptionChange(k, 'code', e.target.value)}
                >
                  <option value="">(no misconception tag)</option>
                  {taxonomy.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {errors.options && <div className="err">{errors.options}</div>}
          </div>
        )}

        <div className="field">
          <label>Points</label>
          <input
            type="number"
            min={1}
            max={5}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            style={{ width: 90 }}
          />
        </div>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Save Item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- New Assessment Modal Component ----------------
function AssessmentModal({ isOpen, classes, onClose, onSaved }) {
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
      setTitle('');
      setType('practice');
      setClassId(classes[0]?.id || '');
      setDescription('');
      setIsOpenFlag(true);
      setShowResultsFlag(true);
      setErrors({});
    }
  }, [isOpen, classes]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);
    try {
      const res = await post('/api/assessments', {
        title,
        type,
        class_id: classId,
        description,
        is_open: isOpenFlag,
        show_results: showResultsFlag,
      });
      onSaved(res.assessment);
    } catch (err) {
      if (err.details) setErrors(err.details);
      else setErrors({ form: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New Assessment">
      <form className="stack" onSubmit={handleSubmit} noValidate>
        {errors.form && <div className="banner bad">{errors.form}</div>}

        <div className={`field ${errors.title ? 'bad' : ''}`}>
          <label>Title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Practice Set 2: Elimination Method"
          />
          {errors.title && <div className="err">{errors.title}</div>}
        </div>

        <div className="grid g2">
          <div className={`field ${errors.class_id ? 'bad' : ''}`}>
            <label>Class</label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {errors.class_id && <div className="err">{errors.class_id}</div>}
          </div>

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
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description shown to students"
          />
        </div>

        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={isOpenFlag}
            onChange={(e) => setIsOpenFlag(e.target.checked)}
            style={{ width: 'auto' }}
          />
          Open for students immediately
        </label>

        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={showResultsFlag}
            onChange={(e) => setShowResultsFlag(e.target.checked)}
            style={{ width: 'auto' }}
          />
          Allow students to view results after submitting
        </label>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Create Assessment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
