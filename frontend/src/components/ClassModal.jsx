import React, { useState } from 'react';
import { Modal } from './Modal';
import { post } from '../api';

const defaultYear = () => { const y = new Date().getFullYear(); return `${y}-${y + 1}`; };

/** Create a class section. Admin passes `teachers` (to pick the adviser); a teacher's class is assigned to them. */
export function ClassModal({ isOpen, onClose, onCreated, teachers }) {
  const [name, setName] = useState('');
  const [grade, setGrade] = useState(8);
  const [year, setYear] = useState(defaultYear());
  const [teacherId, setTeacherId] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setError('');
    try {
      const body = { name, grade_level: grade, school_year: year };
      if (teachers) body.teacher_id = teacherId || null;
      const r = await post('/api/classes', body);
      onCreated?.(r.class);
    } catch (err) {
      setError(err.message);
      if (err.details) setErrors(err.details);
    } finally {
      setBusy(false);
    }
  };

  const Err = ({ k }) => (errors[k] ? <div className="small" style={{ color: 'var(--bad)' }}>{errors[k]}</div> : null);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create class section">
      <form className="stack" onSubmit={submit} noValidate>
        {error && !Object.keys(errors).length && <div className="banner bad" role="alert">{error}</div>}
        <div className="field">
          <label htmlFor="cls-name">Class name</label>
          <input id="cls-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Grade 8 - St. Mark" autoFocus />
          <Err k="name" />
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="field grow">
            <label htmlFor="cls-grade">Grade level</label>
            <input id="cls-grade" type="number" min="1" max="12" value={grade} onChange={(e) => setGrade(e.target.value)} />
            <Err k="grade_level" />
          </div>
          <div className="field grow">
            <label htmlFor="cls-year">School year</label>
            <input id="cls-year" value={year} onChange={(e) => setYear(e.target.value)} placeholder="2026-2027" />
            <Err k="school_year" />
          </div>
        </div>
        {teachers && (
          <div className="field">
            <label htmlFor="cls-teacher">Teacher</label>
            <select id="cls-teacher" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Assign later</option>
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select>
            <Err k="teacher_id" />
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : 'Create class'}</button>
        </div>
      </form>
    </Modal>
  );
}
