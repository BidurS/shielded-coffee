import { AGENT_LABEL_MAX, checkAgentText, decodePairKey, PAIR_KEY_TEXT, signedBy, type TipRequest } from '../../shared/agenttip';
import type { KeyValue } from './agentTip';

/**
 * The agents a person paired with this browser. Pure apart from
 * WebCrypto, so the node-only tests reach it (tests/coffee-agent.test.ts).
 *
 *   gnoma.agent.keys.v1   [{ key, label, pairedAt }]: at most KEYS_MAX, per browser and origin.
 *
 * The rules that keep pairing from being phished:
 * - a key gets here only from the pair page (components/coffee/PairPage.tsx), after the person types
 *   a label and presses Pair. Nothing else adds one: not opening or paying a signed tip link, not
 *   ticking "I checked the fingerprint", not a signature from a key this browser does not hold;
 * - the label is the person's own words. The pair link carries the key alone (decodePairKey refuses
 *   anything more), so an attacker's link can't name itself "My Helper";
 * - an existing pairing is never relabelled or replaced from a link: a key already paired stays as
 *   the person named it, and a fourth key is refused until one is removed;
 * - every tip request page lists the paired keys with a remove button.
 * A pairing changes a tip request banner's title only. The fingerprint, the locked amount and the
 * "first time paying this recipient" tick are the same for a paired agent's link as for any other.
 */
export const KEYS_KEY = 'gnoma.agent.keys.v1';
export const KEYS_MAX = 3;

export interface PairedKey {
  /** base64url of the 65 key bytes, as the pair link carried it */
  key: string;
  /** what the person typed on the pair page */
  label: string;
  /** milliseconds */
  pairedAt: number;
}

/** The paired keys as stored, anything malformed dropped (a broken entry only means "not paired"). */
export function pairedKeys(store: KeyValue | null): PairedKey[] {
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(KEYS_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    return raw.filter((k): k is PairedKey => {
      if (!k || typeof k !== 'object') return false;
      const ok = typeof k.key === 'string' && PAIR_KEY_TEXT.test(k.key) && decodePairKey(k.key) !== null
        && typeof k.label === 'string' && k.label !== '' && checkAgentText(k.label, AGENT_LABEL_MAX) === k.label
        && typeof k.pairedAt === 'number' && Number.isFinite(k.pairedAt) && !seen.has(k.key);
      if (ok) seen.add(k.key);
      return ok;
    }).slice(0, KEYS_MAX);
  } catch {
    return [];
  }
}

/** A label as the person typed it, trimmed, or null when it may not be one (empty, too long, a link). */
export function pairLabel(typed: string): string | null {
  const label = checkAgentText(typed, AGENT_LABEL_MAX);
  return label ? label : null;
}

export type PairResult =
  | { kind: 'paired'; entry: PairedKey }
  | { kind: 'already'; entry: PairedKey }
  | { kind: 'full' }
  | { kind: 'bad_key' }
  | { kind: 'bad_label' }
  | { kind: 'no_storage' };

/** The pair page's Pair button: the key from the link, the label the person typed. */
export function pairKey(store: KeyValue | null, key: string, typed: string, at: number): PairResult {
  if (!decodePairKey(key)) return { kind: 'bad_key' };
  const label = pairLabel(typed);
  if (!label) return { kind: 'bad_label' };
  if (!store) return { kind: 'no_storage' };
  const keys = pairedKeys(store);
  const existing = keys.find((k) => k.key === key);
  if (existing) return { kind: 'already', entry: existing };
  if (keys.length >= KEYS_MAX) return { kind: 'full' };
  const entry = { key, label, pairedAt: at };
  try {
    store.setItem(KEYS_KEY, JSON.stringify([...keys, entry]));
  } catch {
    return { kind: 'no_storage' };
  }
  return { kind: 'paired', entry };
}

export function unpairKey(store: KeyValue | null, key: string) {
  if (!store) return;
  try {
    store.setItem(KEYS_KEY, JSON.stringify(pairedKeys(store).filter((k) => k.key !== key)));
  } catch {
    /* nothing to undo */
  }
}

/** The paired key that signed this link, or null (unsigned, a key never paired here, a bad signature). */
export async function pairedSigner(req: TipRequest, keys: readonly PairedKey[]): Promise<PairedKey | null> {
  if (!req.signature) return null;
  for (const k of keys) {
    const bytes = decodePairKey(k.key);
    if (bytes && (await signedBy(req, bytes))) return k;
  }
  return null;
}
