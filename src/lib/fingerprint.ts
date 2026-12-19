/**
 * Text helpers for the address fingerprint (components/ui.tsx Fingerprint). No imports, so the
 * entry chunk that carries Fingerprint does not pull in the AnomaPay code.
 */

/** "7Kp2Qm9XvR" → ["7Kp2Q", "m9XvR"]: the groups of five a person compares. */
export function fingerprintGroups(part: string, size = 5): string[] {
  const out: string[] = [];
  for (let i = 0; i < part.length; i += size) out.push(part.slice(i, i + size));
  return out;
}

/** "7Kp2Qm9XvR" → "7 K p 2 Q, m 9 X v R": read by screen readers one character at a time. */
export const spellOut = (part: string): string => fingerprintGroups(part).map((g) => [...g].join(' ')).join(', ');

/**
 * A long link shown in one line with its middle left out: the head (which the caller lets CSS cut
 * with an ellipsis) and the last `keep` characters, which always show. The full text stays the copy value.
 */
export function middleTruncate(text: string, keep = 6): { head: string; tail: string } {
  if (text.length <= keep * 2) return { head: text, tail: '' };
  return { head: text.slice(0, -keep), tail: text.slice(-keep) };
}
