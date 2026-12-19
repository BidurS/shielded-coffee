import { isAmount } from '../../shared/anomapay';

/**
 * Pure logic of the Shielded Coffee pages, kept out of the components so the node-only tests can
 * reach it. Text helpers for the fingerprint live in lib/fingerprint.ts (the entry chunk uses them).
 */
export { fingerprintGroups, middleTruncate, spellOut } from './fingerprint';

/**
 * Which suggested amount a tip page starts on. 'first' is what every existing link does;
 * 'middle' (index floor((n-1)/2) for three or more) is an alternative that changes nothing else.
 */
export const DEFAULT_PICK: 'first' | 'middle' = 'first';

export function defaultPick(n: number, pick: 'first' | 'middle' = DEFAULT_PICK): number {
  return pick === 'middle' && n >= 3 ? Math.floor((n - 1) / 2) : 0;
}

export type AmountProblem = 'empty' | 'format' | 'max' | 'decimals';

/** Why an amount typed by a person cannot be paid, or null when it can. Checked on blur and on Pay, never per key. */
export function amountProblem(text: string): AmountProblem | null {
  const a = text.trim();
  if (a === '') return 'empty';
  if (/^\d+(\.\d+)?$/.test(a)) {
    const n = Number(a);
    if (n === 0) return 'empty';
    if (n > 1_000_000) return 'max';
    if ((a.split('.')[1] ?? '').length > 18) return 'decimals';
  }
  return isAmount(a) ? null : 'format';
}

/**
 * An amount for the eye: the whole part in groups of three split by a narrow no-break space, the
 * dot kept ("1000000" → "1 000 000", "25000.5" → "25 000.5"). The same in every language, so it
 * never reads as a decimal comma or point; the value itself (links, Pay) stays the plain digits.
 */
export function groupAmount(amount: string): string {
  const m = /^(\d+)(\.\d+)?$/.exec(amount);
  if (!m || m[1].length < 5) return amount;
  return m[1].replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + (m[2] ?? '');
}

/** The creator mark's letter: the first grapheme of the name (an emoji stays whole), upper case where the script has case. */
export function markLetter(name: string): string {
  const text = name.trim();
  if (!text) return '';
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  const first = Seg ? ([...new Seg(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment ?? '') : (Array.from(text)[0] ?? '');
  return first.toLocaleUpperCase();
}
