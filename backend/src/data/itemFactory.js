const DEFAULT_CODES = ['ORDER_SWAP', 'SIGN_TRANSPOSE', 'ONE_EQ_ONLY'];

function formatNumber(value) {
  return String(Object.is(value, -0) ? 0 : value);
}

function formatLinear(a, b) {
  const terms = [];
  for (const [coefficient, variable] of [[a, 'x'], [b, 'y']]) {
    if (!coefficient) continue;
    const magnitude = Math.abs(coefficient);
    const term = `${magnitude === 1 ? '' : magnitude}${variable}`;
    if (!terms.length) terms.push(coefficient < 0 ? `-${term}` : term);
    else terms.push(`${coefficient < 0 ? '-' : '+'} ${term}`);
  }
  return terms.length ? terms.join(' ') : '0';
}

function formatLine(m, b) {
  const xTerm = m === 0 ? '' : `${m === 1 ? '' : m === -1 ? '-' : formatNumber(m)}x`;
  if (!xTerm) return `y = ${formatNumber(b)}`;
  if (b === 0) return `y = ${xTerm}`;
  return `y = ${xTerm} ${b < 0 ? '-' : '+'} ${formatNumber(Math.abs(b))}`;
}

function distractors(x, y) {
  const candidates = [[y, x], [x, -y], [x + 1, y], [x, y + 1], [-x, -y], [x - 1, y + 1]];
  const result = [];
  for (const pair of candidates) {
    if ((pair[0] === x && pair[1] === y) || result.some(([a, b]) => a === pair[0] && b === pair[1])) continue;
    result.push(pair);
    if (result.length === 3) break;
  }
  for (let offset = 2; result.length < 3; offset++) {
    const pair = [x + offset, y - offset];
    if (result.some(([a, b]) => a === pair[0] && b === pair[1])) continue;
    result.push(pair);
  }
  return result;
}

function makeItem({ x, y, competency, stem, equations, lines, codes = DEFAULT_CODES }) {
  const wrongOptions = distractors(x, y).map(([answerX, answerY], index) => ({
    text: `(${formatNumber(answerX)}, ${formatNumber(answerY)})`,
    correct: false,
    code: codes[index % codes.length],
  }));
  const solution = { x, y };
  if (equations) solution.eqs = equations;
  if (lines) solution.lines = lines;
  return {
    competency,
    stem,
    system: equations
      ? equations.map(([a, b, c]) => `${formatLinear(a, b)} = ${formatNumber(c)}`)
      : lines.map(([m, b]) => formatLine(m, b)),
    options: [
      ...wrongOptions,
      { text: `(${formatNumber(x)}, ${formatNumber(y)})`, correct: true, code: null },
    ],
    solution,
  };
}

function graphingItem({ x, y, m1, b1, m2, b2, codes }) {
  return makeItem({
    x, y, competency: 'graphing', codes,
    stem: 'Use the graphs of the two lines to find their point of intersection.',
    lines: [[m1, b1], [m2, b2]],
  });
}

function systemItem({ x, y, a, b, c, d, competency, stem, codes }) {
  const equations = [[a, b, a * x + b * y], [c, d, c * x + d * y]];
  return makeItem({ x, y, competency, stem, equations, codes });
}

function substitutionItem(params) {
  return systemItem({
    ...params,
    competency: 'substitution',
    stem: 'Solve the system of equations. Substitution is a useful method.',
    codes: params.codes || ['SUBST_ERROR', 'SIGN_TRANSPOSE', 'ONE_EQ_ONLY'],
  });
}

function eliminationItem(params) {
  return systemItem({
    ...params,
    competency: 'elimination',
    stem: 'Solve the system of equations. Elimination is a useful method.',
    codes: params.codes || ['ELIM_WRONG_OPERATION', 'ELIM_PARTIAL_SCALE', 'ONE_VAR_ONLY'],
  });
}

function wordProblemItem(params) {
  return systemItem({
    ...params,
    competency: 'word_problem',
    stem: params.stem || 'Let x and y represent the two quantities in this situation. Which ordered pair satisfies the relationships?',
    codes: params.codes || ['WP_REVERSED_RELATION', 'ONE_EQ_ONLY', 'SIGN_TRANSPOSE'],
  });
}

const PRE_FORM = [
  ['graphingItem', { x: 2, y: 5, m1: 2, b1: 1, m2: -1, b2: 7 }],
  ['graphingItem', { x: 3, y: 1, m1: 1, b1: -2, m2: -2, b2: 7 }],
  ['graphingItem', { x: -1, y: 4, m1: 3, b1: 7, m2: -1, b2: 3 }],
  ['substitutionItem', { x: 2, y: 3, a: 2, b: 1, c: 1, d: -1 }],
  ['substitutionItem', { x: 1, y: -2, a: 1, b: 2, c: 3, d: 1 }],
  ['substitutionItem', { x: -1, y: 4, a: 2, b: -1, c: 1, d: 1 }],
  ['eliminationItem', { x: 3, y: 2, a: 1, b: 1, c: 1, d: -1 }],
  ['eliminationItem', { x: -2, y: 1, a: 2, b: 3, c: 1, d: -1 }],
  ['eliminationItem', { x: 1, y: -3, a: 2, b: 1, c: -1, d: 2 }],
  ['wordProblemItem', { x: 4, y: 2, a: 1, b: 1, c: 2, d: 1, stem: 'A club sold x small tickets and y large tickets. The total number sold and the weighted total are shown. Which pair satisfies both relationships?' }],
  ['wordProblemItem', { x: 2, y: 5, a: 1, b: 1, c: 1, d: -1, stem: 'Two quantities have a sum of x + y and a difference of x - y. Which ordered pair satisfies both relationships?' }],
  ['wordProblemItem', { x: 3, y: 1, a: 2, b: 1, c: 1, d: 2, stem: 'A school store tracks two items, x and y. Their two recorded totals form this system. Which pair satisfies both totals?' }],
];

const POST_FORM = [
  ['graphingItem', { x: 1, y: 4, m1: 2, b1: 2, m2: -1, b2: 5 }],
  ['graphingItem', { x: -2, y: 3, m1: 1, b1: 5, m2: -2, b2: -1 }],
  ['graphingItem', { x: 4, y: -1, m1: 2, b1: -9, m2: -1, b2: 3 }],
  ['substitutionItem', { x: 3, y: -1, a: 1, b: 2, c: 2, d: -1 }],
  ['substitutionItem', { x: -2, y: 3, a: 2, b: 1, c: 1, d: -2 }],
  ['substitutionItem', { x: 2, y: 4, a: 1, b: -1, c: 2, d: 1 }],
  ['eliminationItem', { x: 2, y: -1, a: 1, b: 1, c: 1, d: -1 }],
  ['eliminationItem', { x: 1, y: 3, a: 2, b: -1, c: 1, d: 1 }],
  ['eliminationItem', { x: -3, y: 2, a: 1, b: 2, c: -1, d: 1 }],
  ['wordProblemItem', { x: 5, y: 2, a: 1, b: 1, c: 2, d: -1, stem: 'A team recorded x wins and y losses across two parts of a season. Which ordered pair satisfies the two totals?' }],
  ['wordProblemItem', { x: 1, y: 4, a: 2, b: 1, c: 1, d: -1, stem: 'Two quantities are represented by x and y. The system gives their combined and difference totals. Which pair satisfies both?' }],
  ['wordProblemItem', { x: -1, y: 3, a: 1, b: 2, c: 2, d: -1, stem: 'A number puzzle uses x and y for two values. Which ordered pair makes both stated linear relationships true?' }],
];

const PRACTICE_FORM = [
  ['graphingItem', { x: 2, y: -1, m1: 1, b1: -3, m2: -2, b2: 3 }],
  ['substitutionItem', { x: -1, y: 2, a: 1, b: 2, c: 2, d: 1 }],
  ['eliminationItem', { x: 4, y: 1, a: 1, b: 1, c: 2, d: -1 }],
  ['wordProblemItem', { x: 3, y: 2, a: 1, b: 1, c: 2, d: -1, stem: 'Let x and y represent the two quantities in a situation. Which ordered pair satisfies the sum and weighted-total relationships?' }],
];

module.exports = {
  graphingItem,
  substitutionItem,
  eliminationItem,
  wordProblemItem,
  PRE_FORM,
  POST_FORM,
  PRACTICE_FORM,
};
