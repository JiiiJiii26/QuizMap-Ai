import React from 'react';
import { passwordChecks, passwordStrength } from '../validation';

const COLORS = ['var(--line)', 'var(--bad)', 'var(--warn)', 'var(--ok)', 'var(--ok)'];

/** Strength bar + live checklist. Required rules show ✓/○; recommendations are shown lighter. */
export function PasswordStrength({ password }) {
  if (!password) {
    return <div className="small muted">Use at least 8 characters with a letter and a number.</div>;
  }
  const { score, label } = passwordStrength(password);
  return (
    <div className="small" aria-live="polite" style={{ marginTop: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 4, flex: 1 }}>
          {[1, 2, 3, 4].map((i) => (
            <i key={i} style={{ height: 5, flex: 1, borderRadius: 3, background: i <= score ? COLORS[score] : 'var(--line)' }} />
          ))}
        </div>
        <b>{label}</b>
      </div>
      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'grid', gap: 2 }}>
        {passwordChecks(password).map((c) => (
          <li key={c.id} className={c.ok ? '' : 'muted'} style={{ color: c.ok ? 'var(--ok)' : undefined }}>
            {c.ok ? '✓' : '○'} {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
