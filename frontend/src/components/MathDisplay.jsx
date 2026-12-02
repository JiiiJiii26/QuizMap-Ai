import React from 'react';
import { fmt } from '../api';

export function MathText({ children, className = '' }) {
  if (!children) return null;
  return <span className={`math ${className}`}>{fmt(children)}</span>;
}

export function SystemDisplay({ lines }) {
  if (!lines || !lines.length) return null;

  const brace = lines.length > 1 ? (
    <svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M9 1 C4 1 5 10 5 25 C5 40 5 45 1 50 C5 55 5 60 5 75 C5 90 4 99 9 99" />
    </svg>
  ) : null;

  return (
    <div className="sys math" role="math">
      {brace}
      <div className="lines">
        {lines.map((line, idx) => (
          <div key={idx}>{fmt(line)}</div>
        ))}
      </div>
    </div>
  );
}
