import React, { useState, useEffect, useRef, useId } from 'react';
import { fmt } from '../api';

export function MathText({ children, className = '' }) {
  if (!children) return null;
  return <span className={`math ${className}`}>{fmt(children)}</span>;
}

function parseLinearExpr(expr) {
  const s = String(expr || '').replace(/−/g, '-').replace(/\s+/g, '');
  const terms = s.match(/[+-]?[^+-]+/g) || [];
  let a = 0, b = 0, k = 0;
  for (const t of terms) {
    if (t.endsWith('x')) {
      const c = t.slice(0, -1);
      a += c === '' || c === '+' ? 1 : c === '-' ? -1 : Number(c);
    } else if (t.endsWith('y')) {
      const c = t.slice(0, -1);
      b += c === '' || c === '+' ? 1 : c === '-' ? -1 : Number(c);
    } else {
      k += Number(t);
    }
  }
  return { a, b, k };
}

function parseLinearEq(line) {
  const parts = String(line || '').split('=');
  if (parts.length !== 2) return null;
  const L = parseLinearExpr(parts[0]);
  const R = parseLinearExpr(parts[1]);
  const a = L.a - R.a;
  const b = L.b - R.b;
  const c = R.k - L.k;
  if ([a, b, c].some(Number.isNaN) || (a === 0 && b === 0)) return null;
  return { a, b, c };
}

const LINE_COLORS = ['#60a5fa', '#f472b6', '#34d399'];

function niceStep(range) {
  if (range <= 3) return 0.5;
  if (range <= 10) return 1;
  if (range <= 22) return 2;
  return 5;
}

function getDefaultRange(eqs) {
  let range = 8;
  if (eqs.length >= 2 && eqs[0] && eqs[1]) {
    const [e1, e2] = eqs;
    const det = e1.a * e2.b - e2.a * e1.b;
    if (Math.abs(det) > 1e-9) {
      const ix = (e1.c * e2.b - e2.c * e1.b) / det;
      const iy = (e1.a * e2.c - e2.a * e1.c) / det;
      const needed = Math.ceil(Math.max(Math.abs(ix), Math.abs(iy)) + 2);
      if (needed > range) range = Math.min(20, needed);
    }
  }
  return range;
}

export function GraphPlot({ lines }) {
  const clipId = useId();
  const eqs = (lines || []).map(parseLinearEq);
  const valid = eqs.length > 0 && eqs.every(Boolean);
  const baseRange = valid ? getDefaultRange(eqs) : 8;
  const linesKey = (lines || []).join('|');

  const [view, setView] = useState({ cx: 0, cy: 0, range: baseRange });
  const dragRef = useRef(null);

  useEffect(() => {
    setView({ cx: 0, cy: 0, range: baseRange });
  }, [linesKey, baseRange]);

  if (!valid) return null;

  const size = 260;
  const pad = 22;
  const plot = size - pad * 2;
  const { cx, cy, range } = view;
  const xMin = cx - range;
  const xMax = cx + range;
  const yMin = cy - range;
  const yMax = cy + range;

  const toPx = (x, y) => [
    pad + ((x - xMin) / (2 * range)) * plot,
    pad + ((yMax - y) / (2 * range)) * plot,
  ];

  const zoomBy = (factor) => {
    setView((v) => ({
      ...v,
      range: Math.max(1.5, Math.min(40, Number((v.range * factor).toFixed(2)))),
    }));
  };

  const handleWheel = (e) => {
    e.preventDefault();
    zoomBy(e.deltaY > 0 ? 1.2 : 0.8);
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, cx, cy };
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current) return;
    const dx = ((e.clientX - dragRef.current.startX) / plot) * (2 * range);
    const dy = ((e.clientY - dragRef.current.startY) / plot) * (2 * range);
    setView((v) => ({
      ...v,
      cx: dragRef.current.cx - dx,
      cy: dragRef.current.cy + dy,
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const step = niceStep(range);
  const xTicks = [];
  for (let x = Math.ceil(xMin / step) * step; x <= xMax + 1e-9; x = Number((x + step).toFixed(4))) xTicks.push(x);
  const yTicks = [];
  for (let y = Math.ceil(yMin / step) * step; y <= yMax + 1e-9; y = Number((y + step).toFixed(4))) yTicks.push(y);

  const [axisPxX, axisPxY] = toPx(0, 0);
  const labelY = Math.max(pad + 10, Math.min(pad + plot - 4, axisPxY + 11));
  const labelX = Math.max(pad + 18, Math.min(pad + plot - 4, axisPxX - 5));

  return (
    <div style={{ marginTop: 10 }}>
      <div className="row" style={{ gap: 6, marginBottom: 6, alignItems: 'center' }}>
        <button type="button" className="btn sm" onClick={() => zoomBy(0.75)} title="Zoom in">+</button>
        <button type="button" className="btn sm" onClick={() => zoomBy(1.33)} title="Zoom out">−</button>
        <button type="button" className="btn sm" onClick={() => setView({ cx: 0, cy: 0, range: baseRange })}>Reset</button>
        <span className="small muted">Scroll to zoom • Drag to pan</span>
      </div>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label="Interactive coordinate plane graph of the system of linear equations"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          background: 'rgba(15, 23, 42, 0.55)',
          border: '1px solid var(--line)',
          borderRadius: 8,
          display: 'block',
          cursor: 'grab',
          touchAction: 'none',
          userSelect: 'none',
        }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={pad} y={pad} width={plot} height={plot} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          {xTicks.map((x) => {
            const [px] = toPx(x, 0);
            const isAxis = Math.abs(x) < 1e-6;
            const showLabel = !isAxis && Math.abs(Math.round(x / (step * 2)) - x / (step * 2)) < 1e-6;
            return (
              <g key={`x-${x}`}>
                <line x1={px} y1={pad} x2={px} y2={pad + plot} stroke={isAxis ? '#94a3b8' : 'rgba(148,163,184,0.18)'} strokeWidth={isAxis ? 1.5 : 1} />
                {showLabel && <text x={px} y={labelY} fontSize="8" fill="#94a3b8" textAnchor="middle">{x}</text>}
              </g>
            );
          })}
          {yTicks.map((y) => {
            const [, py] = toPx(0, y);
            const isAxis = Math.abs(y) < 1e-6;
            const showLabel = !isAxis && Math.abs(Math.round(y / (step * 2)) - y / (step * 2)) < 1e-6;
            return (
              <g key={`y-${y}`}>
                <line x1={pad} y1={py} x2={pad + plot} y2={py} stroke={isAxis ? '#94a3b8' : 'rgba(148,163,184,0.18)'} strokeWidth={isAxis ? 1.5 : 1} />
                {showLabel && <text x={labelX} y={py + 3} fontSize="8" fill="#94a3b8" textAnchor="end">{y}</text>}
              </g>
            );
          })}
          {eqs.map((eq, idx) => {
            let p1, p2;
            if (Math.abs(eq.b) > 1e-9) {
              p1 = toPx(xMin, (eq.c - eq.a * xMin) / eq.b);
              p2 = toPx(xMax, (eq.c - eq.a * xMax) / eq.b);
            } else {
              const xVal = eq.c / eq.a;
              p1 = toPx(xVal, yMin);
              p2 = toPx(xVal, yMax);
            }
            return (
              <line
                key={idx}
                x1={p1[0]} y1={p1[1]}
                x2={p2[0]} y2={p2[1]}
                stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                strokeWidth="2.2"
              />
            );
          })}
        </g>
      </svg>
      <div className="row small muted" style={{ gap: 12, marginTop: 4 }}>
        {lines.map((line, idx) => (
          <span key={idx} className="row" style={{ gap: 5, alignItems: 'center' }}>
            <span style={{ width: 12, height: 3, background: LINE_COLORS[idx % LINE_COLORS.length], display: 'inline-block', borderRadius: 2 }} />
            <span className="math">{fmt(line)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function SystemDisplay({ lines, showGraph = false }) {
  if (!lines || !lines.length) return null;

  const brace = lines.length > 1 ? (
    <svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M9 1 C4 1 5 10 5 25 C5 40 5 45 1 50 C5 55 5 60 5 75 C5 90 4 99 9 99" />
    </svg>
  ) : null;

  return (
    <div>
      <div className="sys math" role="math">
        {brace}
        <div className="lines">
          {lines.map((line, idx) => (
            <div key={idx}>{fmt(line)}</div>
          ))}
        </div>
      </div>
      {showGraph && <GraphPlot lines={lines} />}
    </div>
  );
}
