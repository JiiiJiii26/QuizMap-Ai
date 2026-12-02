import React from 'react';

export function CompetencyBar({ competency }) {
  const { short, title, pct, mastered } = competency;
  const percentage = Math.max(0, Math.min(100, pct || 0));
  const isMastered = mastered || percentage >= 75;
  const barClass = isMastered ? 'ok' : percentage >= 50 ? 'mid' : '';

  return (
    <div style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b className="small">{short || title}</b>
        <span className={`small ${isMastered ? '' : 'muted'}`}>
          {percentage}%{' '}
          {isMastered ? (
            <span className="chip ok">Mastered</span>
          ) : (
            <span className="chip warn">Keep practicing</span>
          )}
        </span>
      </div>
      <div className={`bar ${barClass}`} style={{ marginTop: 5 }}>
        <i style={{ width: `${percentage}%` }} />
        <span className="mark" style={{ left: '75%' }} title="Mastery Threshold: 75%" />
      </div>
    </div>
  );
}
