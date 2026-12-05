// Question types + deterministic answer matching (no AI involved).
//   multiple_choice : student picks an option id
//   true_false      : same as multiple choice with the two options True / False
//   fill_blank      : student types an answer; options[] holds the accepted answers (correct:true)
//                     and, optionally, known wrong answers tagged with a misconception code
const TYPES = ['multiple_choice', 'true_false', 'fill_blank'];
const typeOf = (item) => item.type || item.item_type || (Array.isArray(item.options) && item.options.length === 1 && item.options[0]?.id === '__fib__' ? 'fill_blank' : 'multiple_choice');

/** "( 3 , 2 )" -> "3,2";  "−1/2" -> "-1/2";  "x = 4" -> "x=4"  (spaces, case, outer parentheses ignored) */
function normalize(s) {
  let t = String(s ?? '').toLowerCase().replace(/[−–—]/g, '-').replace(/\s+/g, '');
  if (/^\(.*\)$/.test(t) && !t.slice(1, -1).includes('(')) t = t.slice(1, -1);
  return t;
}

/** Numeric value of "0.5", "-2", "1/2" (else null) so 0.5 = 1/2 = .50 */
function numeric(t) {
  const m = /^(-?\d*\.?\d+)(?:\/(-?\d*\.?\d+))?$/.exec(t);
  if (!m) return null;
  const v = m[2] === undefined ? Number(m[1]) : Number(m[1]) / Number(m[2]);
  return Number.isFinite(v) ? v : null;
}

function sameAnswer(a, b) {
  const x = normalize(a), y = normalize(b);
  if (x === y) return true;
  const nx = numeric(x), ny = numeric(y);
  return nx !== null && ny !== null && Math.abs(nx - ny) < 1e-9;
}

/** The option a typed answer matches (accepted answer or known wrong pattern), else null. */
const matchTyped = (item, text) =>
  item.options.find((o) => sameAnswer(o.text, text)) ||
  (item.correct_answer && sameAnswer(item.correct_answer, text) ? { id: null, text: item.correct_answer, correct: true } : null);

module.exports = { TYPES, typeOf, normalize, sameAnswer, matchTyped };
