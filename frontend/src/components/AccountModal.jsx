import React, { useState } from 'react';
import { Modal } from './Modal';
import { PasswordStrength } from './PasswordStrength';
import { useAuth } from '../context/AuthContext';
import { patch, post } from '../api';
import { nameError, passwordValid } from '../validation';

const Err = ({ msg }) => (msg ? <div className="small" style={{ color: 'var(--bad)' }}>{msg}</div> : null);

/** Password form, shared by the profile modal and the forced-change screen. */
export function ChangePasswordForm({ onDone, submitLabel = 'Change password', requireCurrentLabel = 'Current password' }) {
  const { updateUser, showToast } = useAuth();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!cur) errs.current_password = 'Enter your current password.';
    if (!passwordValid(next)) errs.new_password = 'Password needs at least 8 characters, a letter and a number.';
    else if (next === cur) errs.new_password = 'Choose a password different from the current one.';
    if (confirm !== next) errs.confirm = 'Passwords do not match.';
    setErrors(errs);
    setError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await post('/api/auth/change-password', { current_password: cur, new_password: next });
      updateUser(r.user);
      showToast('Password changed. Other devices were signed out.');
      onDone?.();
    } catch (err) {
      setError(err.message);
      if (err.details) setErrors(err.details);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {error && !Object.keys(errors).length && <div className="banner bad" role="alert">{error}</div>}
      <div className="field">
        <label htmlFor="cp-cur">{requireCurrentLabel}</label>
        <input id="cp-cur" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" autoFocus />
        <Err msg={errors.current_password} />
      </div>
      <div className="field">
        <label htmlFor="cp-new">New password</label>
        <input id="cp-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <PasswordStrength password={next} />
        <Err msg={errors.new_password} />
      </div>
      <div className="field">
        <label htmlFor="cp-conf">Confirm new password</label>
        <input id="cp-conf" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <Err msg={errors.confirm} />
      </div>
      <button className="btn primary" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : submitLabel}</button>
    </form>
  );
}

/** "My account": edit name/email, change password. Opened from the name in the top bar. */
export function AccountModal({ isOpen, onClose }) {
  const { user, updateUser, showToast } = useAuth();
  const [tab, setTab] = useState('profile');
  const [fullName, setFullName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    const errs = {};
    const ne = nameError(fullName);
    if (ne) errs.full_name = ne;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) errs.email = 'Enter a valid email address.';
    setErrors(errs);
    setError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await patch('/api/auth/profile', { full_name: fullName, email });
      updateUser(r.user);
      showToast('Profile updated');
      onClose();
    } catch (err) {
      setError(err.message);
      if (err.details) setErrors(err.details);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="My account">
      <div className="row" style={{ gap: 6, marginBottom: 14 }}>
        <button type="button" className={`btn sm ${tab === 'profile' ? 'primary' : ''}`} onClick={() => setTab('profile')}>Profile</button>
        <button type="button" className={`btn sm ${tab === 'password' ? 'primary' : ''}`} onClick={() => setTab('password')}>Password</button>
      </div>
      {tab === 'profile' ? (
        <form className="stack" onSubmit={save} noValidate>
          {error && !Object.keys(errors).length && <div className="banner bad" role="alert">{error}</div>}
          <div className="field">
            <label htmlFor="ac-name">Full name</label>
            <input id="ac-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            <Err msg={errors.full_name} />
          </div>
          <div className="field">
            <label htmlFor="ac-email">Email</label>
            <input id="ac-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Err msg={errors.email} />
          </div>
          <div className="small muted">
            Username <b>{user.username}</b>{user.class_name ? <> · Class <b>{user.class_name}</b></> : null}. Ask the Administrator to change these.
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : 'Save'}</button>
          </div>
        </form>
      ) : (
        <ChangePasswordForm onDone={onClose} />
      )}
    </Modal>
  );
}

/** Shown instead of the app after an admin reset: the temporary password must be replaced. */
export function ForcePasswordChange() {
  const { user, logout } = useAuth();
  return (
    <div className="login-wrap" style={{ gridTemplateColumns: '1fr' }}>
      <section className="login-form">
        <div className="login-card card stack">
          <div>
            <h2>Set a new password</h2>
            <div className="muted small">Hi {user.full_name.split(' ')[0]}, you signed in with a temporary password. Choose your own before continuing.</div>
          </div>
          <ChangePasswordForm requireCurrentLabel="Temporary password" submitLabel="Save and continue" />
          <button type="button" className="btn sm" onClick={logout}>Log out</button>
        </div>
      </section>
    </div>
  );
}
