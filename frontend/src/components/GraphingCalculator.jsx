import React, { useState, useEffect, useRef, useMemo } from 'react';

const PALETTE = ['#2f4bd0', '#c93a3a', '#1b8f63', '#6b3fc7', '#b96e00', '#0284c7'];

const FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  log: Math.log10,
  ln: Math.log,
};

// ---------------- Safe Math Parser (no eval) ----------------
function tokenize(src) {
  const s = src.replace(/−/g, '-').trim();
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let num = '';
      while (i < s.length && /[\d.]/.test(s[i])) num += s[i++];
      const val = Number(num);
      if (Number.isNaN(val)) throw new Error('Invalid number');
      tokens.push({ type: 'num', val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) id += s[i++];
      tokens.push({ type: 'id', val: id.toLowerCase() });
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }

  // Insert implicit multiplication: 2x, 2(x), (x)(y), x(2), )x
  const out = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = out[out.length - 1];
    if (prev) {
      const prevIsVal =
        prev.type === 'num' ||
        (prev.type === 'id' && !FUNCS[prev.val]) ||
        (prev.type === 'op' && prev.val === ')');
      const curStartsVal =
        cur.type === 'num' ||
        cur.type === 'id' ||
        (cur.type === 'op' && cur.val === '(');
      if (prevIsVal && curStartsVal) {
        out.push({ type: 'op', val: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

function compileExpr(src) {
  const tokens = tokenize(src);
  if (!tokens.length) throw new Error('Empty expression');
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const right = parseMulDiv();
      const l = left;
      const r = right;
      left = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().val === '*' || peek().val === '/')) {
      const op = consume().val;
      const right = parseUnary();
      const l = left;
      const r = right;
      left = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const inner = parseUnary();
      return op === '-' ? (v) => -inner(v) : inner;
    }
    return parsePow();
  }

  function parsePow() {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().val === '^') {
      consume();
      const exp = parseUnary();
      return (v) => Math.pow(base(v), exp(v));
    }
    return base;
  }

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t.type === 'num') {
      consume();
      return () => t.val;
    }
    if (t.type === 'id') {
      consume();
      if (t.val === 'pi') return () => Math.PI;
      if (t.val === 'e') return () => Math.E;
      if (t.val === 'x') return (v) => v.x;
      if (t.val === 'y') return (v) => v.y;
      if (FUNCS[t.val]) {
        if (peek()?.type !== 'op' || peek().val !== '(') {
          throw new Error(`Use parentheses: ${t.val}(x)`);
        }
        consume();
        const arg = parseAddSub();
        if (peek()?.type !== 'op' || peek().val !== ')') throw new Error('Missing ")"');
        consume();
        const fn = FUNCS[t.val];
        return (v) => fn(arg(v));
      }
      throw new Error(`Unknown variable "${t.val}"`);
    }
    if (t.type === 'op' && t.val === '(') {
      consume();
      const inner = parseAddSub();
      if (peek()?.type !== 'op' || peek().val !== ')') throw new Error('Missing ")"');
      consume();
      return inner;
    }
    throw new Error(`Unexpected token "${t.val}"`);
  }

  const fn = parseAddSub();
  if (pos < tokens.length) throw new Error('Invalid syntax');
  return fn;
}

function parseEquation(raw) {
  const s = (raw || '').trim();
  if (!s) return { empty: true };
  try {
    const parts = s.split('=');
    if (parts.length > 2) return { error: 'Only one "=" sign allowed' };

    if (parts.length === 1) {
      const rhs = compileExpr(parts[0]);
      // Check if linear in x
      const y0 = rhs({ x: 0, y: 0 });
      const y1 = rhs({ x: 1, y: 0 });
      const y2 = rhs({ x: 2, y: 0 });
      const isLinear =
        Number.isFinite(y0) &&
        Number.isFinite(y1) &&
        Number.isFinite(y2) &&
        Math.abs(y2 - y1 - (y1 - y0)) < 1e-7;
      return {
        kind: 'explicit',
        fn: (x) => rhs({ x, y: 0 }),
        linear: isLinear ? { a: y1 - y0, b: -1, c: y0 } : null,
      };
    }

    const lhsStr = parts[0].trim();
    const rhsStr = parts[1].trim();
    if (!lhsStr || !rhsStr) return { error: 'Incomplete equation' };

    const lhs = compileExpr(lhsStr);
    const rhs = compileExpr(rhsStr);
    const diff = (x, y) => lhs({ x, y }) - rhs({ x, y });

    // Check if equation is linear: a*x + b*y + c = 0
    const c = diff(0, 0);
    const a = diff(1, 0) - c;
    const b = diff(0, 1) - c;
    const test1 = diff(2.5, -1.5) - (a * 2.5 + b * -1.5 + c);
    const test2 = diff(-3.1, 4.2) - (a * -3.1 + b * 4.2 + c);

    if (
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Number.isFinite(c) &&
      Math.abs(test1) < 1e-6 &&
      Math.abs(test2) < 1e-6 &&
      (Math.abs(a) > 1e-9 || Math.abs(b) > 1e-9)
    ) {
      if (Math.abs(b) < 1e-9) {
        // Vertical line x = -c / a
        return {
          kind: 'vertical',
          xVal: -c / a,
          linear: { a, b: 0, c },
        };
      }
      return {
        kind: 'explicit',
        fn: (x) => -(a * x + c) / b,
        linear: { a, b, c },
      };
    }

    // Explicit y = f(x)
    if (lhsStr.toLowerCase() === 'y' && !/\by\b/i.test(rhsStr)) {
      return { kind: 'explicit', fn: (x) => rhs({ x, y: 0 }), linear: null };
    }

    // General implicit f(x, y) = 0 (e.g. circles x^2 + y^2 = 16)
    return { kind: 'implicit', fn: diff, linear: null };
  } catch (err) {
    return { error: err.message || 'Invalid equation' };
  }
}

function niceStep(range) {
  const rough = range / 10;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  if (frac < 1.5) return 1 * pow;
  if (frac < 3.5) return 2 * pow;
  if (frac < 7.5) return 5 * pow;
  return 10 * pow;
}

export function GraphingCalculator({ initialEquations }) {
  const [expressions, setExpressions] = useState(() =>
    initialEquations && initialEquations.length > 0
      ? initialEquations.map((eq, i) => ({
          id: `eq-${i + 1}`,
          text: eq,
          color: PALETTE[i % PALETTE.length],
          visible: true,
        }))
      : [
          { id: 'eq-1', text: '2x + y = 6', color: PALETTE[0], visible: true },
          { id: 'eq-2', text: 'x - y = 2', color: PALETTE[1], visible: true },
        ]
  );

  const [view, setView] = useState({ cx: 0, cy: 0, scale: 40 }); // px per unit
  const [hover, setHover] = useState(null);
  const canvasRef = useRef(null);
  const dragRef = useRef(null);
  const rafRef = useRef(null);
  const pendingRef = useRef(null);

  const parsed = useMemo(
    () =>
      expressions.map((e) => ({
        ...e,
        parsed: parseEquation(e.text),
      })),
    [expressions]
  );

  // Compute linear intersections
  const intersections = useMemo(() => {
    const lines = parsed.filter((p) => p.visible && p.parsed.linear);
    const pts = [];
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const L1 = lines[i].parsed.linear;
        const L2 = lines[j].parsed.linear;
        const det = L1.a * L2.b - L2.a * L1.b;
        if (Math.abs(det) > 1e-9) {
          const x = (L1.b * L2.c - L2.b * L1.c) / det;
          const y = (L2.a * L1.c - L1.a * L2.c) / det;
          if (Number.isFinite(x) && Number.isFinite(y)) {
            pts.push({
              x: Math.round(x * 1000) / 1000,
              y: Math.round(y * 1000) / 1000,
              label: `(${Math.round(x * 100) / 100}, ${Math.round(y * 100) / 100})`,
            });
          }
        }
      }
    }
    return pts;
  }, [parsed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(300, Math.floor(rect.width));
    const H = Math.max(360, Math.floor(rect.height));
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const bgCol = isDark ? '#141824' : '#ffffff';
    const minorCol = isDark ? '#23293c' : '#eef0f6';
    const majorCol = isDark ? '#323a54' : '#d5dae8';
    const axisCol = isDark ? '#9aa3bd' : '#334155';
    const textCol = isDark ? '#9aa3bd' : '#475569';

    ctx.fillStyle = bgCol;
    ctx.fillRect(0, 0, W, H);

    const toPxX = (x) => W / 2 + (x - view.cx) * view.scale;
    const toPxY = (y) => H / 2 - (y - view.cy) * view.scale;
    const xMin = view.cx - W / (2 * view.scale);
    const xMax = view.cx + W / (2 * view.scale);
    const yMin = view.cy - H / (2 * view.scale);
    const yMax = view.cy + H / (2 * view.scale);

    const step = niceStep(W / view.scale);
    const minorStep = step / 4;

    // Minor grid
    ctx.strokeStyle = minorCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(xMin / minorStep) * minorStep; x <= xMax; x += minorStep) {
      const px = toPxX(x);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
    }
    for (let y = Math.floor(yMin / minorStep) * minorStep; y <= yMax; y += minorStep) {
      const py = toPxY(y);
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();

    // Major grid
    ctx.strokeStyle = majorCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(xMin / step) * step; x <= xMax; x += step) {
      const px = toPxX(x);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
    }
    for (let y = Math.floor(yMin / step) * step; y <= yMax; y += step) {
      const py = toPxY(y);
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();

    // Axes
    ctx.strokeStyle = axisCol;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    const axX = toPxX(0);
    const axY = toPxY(0);
    if (axX >= 0 && axX <= W) {
      ctx.moveTo(axX, 0);
      ctx.lineTo(axX, H);
    }
    if (axY >= 0 && axY <= H) {
      ctx.moveTo(0, axY);
      ctx.lineTo(W, axY);
    }
    ctx.stroke();

    // Axis numbers
    ctx.fillStyle = textCol;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = Math.floor(xMin / step) * step; x <= xMax; x += step) {
      if (Math.abs(x) < 1e-9) continue;
      const px = toPxX(x);
      const labelY = Math.min(Math.max(axY + 4, 4), H - 16);
      ctx.fillText(String(Math.round(x * 1000) / 1000), px, labelY);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = Math.floor(yMin / step) * step; y <= yMax; y += step) {
      if (Math.abs(y) < 1e-9) continue;
      const py = toPxY(y);
      const labelX = Math.min(Math.max(axX - 6, 26), W - 4);
      ctx.fillText(String(Math.round(y * 1000) / 1000), labelX, py);
    }

    // Plot curves
    for (const item of parsed) {
      if (!item.visible || item.parsed.empty || item.parsed.error) continue;
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.6;

      if (item.parsed.kind === 'vertical') {
        const px = toPxX(item.parsed.xVal);
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, H);
        ctx.stroke();
      } else if (item.parsed.kind === 'explicit') {
        ctx.beginPath();
        let penDown = false;
        let prevPy = null;
        for (let px = 0; px <= W; px += 1.5) {
          const x = view.cx + (px - W / 2) / view.scale;
          const y = item.parsed.fn(x);
          if (!Number.isFinite(y)) {
            penDown = false;
            prevPy = null;
            continue;
          }
          const py = toPxY(y);
          if (prevPy !== null && Math.abs(py - prevPy) > H * 0.9) {
            penDown = false;
          }
          if (!penDown) {
            ctx.moveTo(px, py);
            penDown = true;
          } else {
            ctx.lineTo(px, py);
          }
          prevPy = py;
        }
        ctx.stroke();
      } else if (item.parsed.kind === 'implicit') {
        const cell = 5;
        ctx.fillStyle = item.color;
        for (let px = 0; px < W; px += cell) {
          for (let py = 0; py < H; py += cell) {
            const x0 = view.cx + (px - W / 2) / view.scale;
            const x1 = view.cx + (px + cell - W / 2) / view.scale;
            const y0 = view.cy - (py - H / 2) / view.scale;
            const y1 = view.cy - (py + cell - H / 2) / view.scale;
            const v00 = item.parsed.fn(x0, y0);
            const v10 = item.parsed.fn(x1, y0);
            const v01 = item.parsed.fn(x0, y1);
            const v11 = item.parsed.fn(x1, y1);
            if (![v00, v10, v01, v11].every(Number.isFinite)) continue;
            const hasPos = v00 >= 0 || v10 >= 0 || v01 >= 0 || v11 >= 0;
            const hasNeg = v00 <= 0 || v10 <= 0 || v01 <= 0 || v11 <= 0;
            if (hasPos && hasNeg) {
              ctx.fillRect(px, py, 2.5, 2.5);
            }
          }
        }
      }
    }

    // Plot intersection points
    for (const pt of intersections) {
      const px = toPxX(pt.x);
      const py = toPxY(pt.y);
      if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
      ctx.fillStyle = isDark ? '#fff' : '#1a2238';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = bgCol;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = 'bold 12px system-ui, sans-serif';
      const wLabel = ctx.measureText(pt.label).width + 10;
      ctx.fillStyle = isDark ? 'rgba(27,32,48,0.9)' : 'rgba(255,255,255,0.92)';
      ctx.fillRect(px + 8, py - 22, wLabel, 20);
      ctx.strokeStyle = majorCol;
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 8, py - 22, wLabel, 20);
      ctx.fillStyle = isDark ? '#e8ebf5' : '#1a2238';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pt.label, px + 13, py - 12);
    }

    // Hover readout
    if (hover) {
      ctx.strokeStyle = majorCol;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hover.px, 0);
      ctx.lineTo(hover.px, H);
      ctx.moveTo(0, hover.py);
      ctx.lineTo(W, hover.py);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [parsed, intersections, view, hover]);

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, scale: view.scale };
  };

  const handlePointerMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const x = view.cx + (px - rect.width / 2) / view.scale;
    const y = view.cy - (py - rect.height / 2) / view.scale;

    pendingRef.current = { px, py, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, clientX: e.clientX, clientY: e.clientY };

    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const p = pendingRef.current;
        if (!p) return;

        setHover({ px: p.px, py: p.py, x: p.x, y: p.y });

        const drag = dragRef.current;
        if (drag) {
          const dx = (p.clientX - drag.x) / drag.scale;
          const dy = (p.clientY - drag.y) / drag.scale;
          const nextCx = drag.cx - dx;
          const nextCy = drag.cy + dy;
          setView((v) => ({
            ...v,
            cx: nextCx,
            cy: nextCy,
          }));
        }
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setView((v) => ({
      ...v,
      scale: Math.min(200, Math.max(8, v.scale * factor)),
    }));
  };

  const addExpression = () => {
    const idx = expressions.length;
    setExpressions([
      ...expressions,
      {
        id: `eq-${Date.now()}`,
        text: '',
        color: PALETTE[idx % PALETTE.length],
        visible: true,
      },
    ]);
  };

  const loadPreset = (eqs) => {
    setExpressions(
      eqs.map((t, i) => ({
        id: `eq-${Date.now()}-${i}`,
        text: t,
        color: PALETTE[i % PALETTE.length],
        visible: true,
      }))
    );
    setView({ cx: 0, cy: 0, scale: 40 });
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div className="grow">
          <h1>Graphing Calculator</h1>
          <div className="muted">
            Plot linear systems, functions, and curves interactively — drag to pan, scroll to zoom.
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" onClick={() => loadPreset(['2x + y = 6', 'x - y = 2'])}>
            System Example
          </button>
          <button type="button" className="btn sm" onClick={() => loadPreset(['y = 2x + 3', 'y = 2x - 2'])}>
            Parallel Lines
          </button>
          <button type="button" className="btn sm" onClick={() => loadPreset(['y = x^2 - 4', 'y = x + 2'])}>
            Quadratic &amp; Line
          </button>
          <button type="button" className="btn sm" onClick={() => loadPreset(['x^2 + y^2 = 16'])}>
            Circle
          </button>
        </div>
      </div>

      <div className="graph-shell">
        <div className="card stack" style={{ padding: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>Expressions</b>
            <button type="button" className="btn sm primary" onClick={addExpression}>
              + Add
            </button>
          </div>

          <div className="stack" style={{ gap: 10 }}>
            {parsed.map((item, idx) => (
              <div key={item.id} className="graph-expr">
                <button
                  type="button"
                  title={item.visible ? 'Hide graph' : 'Show graph'}
                  onClick={() =>
                    setExpressions((prev) =>
                      prev.map((x) => (x.id === item.id ? { ...x, visible: !x.visible } : x))
                    )
                  }
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    border: `2px solid ${item.color}`,
                    background: item.visible ? item.color : 'transparent',
                    color: '#fff',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    flex: 'none',
                  }}
                >
                  {idx + 1}
                </button>
                <div className="grow">
                  <input
                    value={item.text}
                    onChange={(e) =>
                      setExpressions((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x))
                      )
                    }
                    placeholder="e.g. y = 2x + 1 or 2x + y = 6"
                    style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.9rem' }}
                  />
                  {item.parsed.error && (
                    <div className="small" style={{ color: 'var(--bad)', marginTop: 2 }}>
                      {item.parsed.error}
                    </div>
                  )}
                </div>
                {expressions.length > 1 && (
                  <button
                    type="button"
                    className="btn sm"
                    aria-label="Remove expression"
                    onClick={() => setExpressions((prev) => prev.filter((x) => x.id !== item.id))}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          {intersections.length > 0 && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
              <div className="small muted" style={{ marginBottom: 6 }}>
                <b>Detected Intersections</b>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {intersections.map((pt, i) => (
                  <span key={i} className="chip ok">
                    {pt.label}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="small muted" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            Supports <code>y = mx + b</code>, <code>ax + by = c</code>, <code>x = c</code>, <code>x^2</code>, <code>sqrt(x)</code>, <code>abs(x)</code>, <code>sin(x)</code>, <code>cos(x)</code>.
          </div>
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden', position: 'relative', minHeight: 460 }}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => setHover(null)}
            onWheel={handleWheel}
            style={{ width: '100%', height: '100%', minHeight: 460, display: 'block', cursor: 'grab', touchAction: 'none' }}
          />
          <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn sm"
              onClick={() => setView((v) => ({ ...v, scale: Math.min(200, v.scale * 1.25) }))}
            >
              +
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setView((v) => ({ ...v, scale: Math.max(8, v.scale * 0.8) }))}
            >
              −
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setView({ cx: 0, cy: 0, scale: 40 })}
            >
              Reset
            </button>
          </div>
          {hover && (
            <div
              className="small"
              style={{
                position: 'absolute',
                bottom: 10,
                left: 12,
                background: 'var(--card)',
                border: '1px solid var(--line)',
                borderRadius: 8,
                padding: '3px 8px',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              ({hover.x}, {hover.y})
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
