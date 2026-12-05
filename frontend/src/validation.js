// Client-side checks mirror the server rules (backend/src/security.js and services/auth.js).
export const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]*$/u;

export function nameError(v) {
  const s = (v || '').trim();
  if (s.length < 2) return 'Enter your full name (at least 2 characters).';
  if (!NAME_RE.test(s)) return 'Names can only contain letters, spaces, apostrophes, hyphens and periods (no numbers).';
  return '';
}

export const passwordChecks = (pw = '') => [
  { id: 'len', label: 'At least 8 characters', ok: pw.length >= 8 },
  { id: 'letter', label: 'A letter', ok: /[A-Za-z]/.test(pw) },
  { id: 'num', label: 'A number', ok: /[0-9]/.test(pw) },
  // recommendations only (not required): make the password harder to guess
  { id: 'mix', label: 'Upper and lower case (recommended)', ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw), optional: true },
  { id: 'sym', label: 'A symbol such as ! ? # (recommended)', ok: /[^A-Za-z0-9]/.test(pw), optional: true },
  { id: 'long', label: '12+ characters (recommended)', ok: pw.length >= 12, optional: true },
];

export const passwordValid = (pw) => passwordChecks(pw).filter((c) => !c.optional).every((c) => c.ok);

export function passwordStrength(pw = '') {
  if (!pw) return { score: 0, label: '' };
  const c = passwordChecks(pw);
  if (!passwordValid(pw)) return { score: 1, label: 'Too weak' };
  const extras = c.filter((x) => x.optional && x.ok).length;
  if (extras >= 3) return { score: 4, label: 'Strong' };
  if (extras === 2) return { score: 3, label: 'Good' };
  return { score: 2, label: 'Fair' };
}
