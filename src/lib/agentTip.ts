import { tipRequestProblem, TIP_REF, type TipRequest } from '../../shared/agenttip';

/**
 * What the tip page remembers about tip request links, in this browser only, and what it decides
 * from that. Pure, so the node-only tests reach it (tests/coffee-agent.test.ts).
 *
 *   gnoma.coffee.paid.v1  recipient hashes (h) this browser paid with a settled wallet payment, with
 *                         the time: "first time paying this recipient" is the one signal an injected
 *                         agent cannot fake, since the expected fingerprint usually comes from that
 *                         same agent. Hashes only, never a name or an address; at most PAID_MAX.
 *   gnoma.agent.done.v1   request references this browser paid, with the time: reopening the link
 *                         asks once more. A convenience, not replay protection: another browser, a
 *                         cleared storage or the AnomaPay button knows nothing of it. At most DONE_MAX.
 */
export const PAID_KEY = 'gnoma.coffee.paid.v1';
export const DONE_KEY = 'gnoma.agent.done.v1';
export const PAID_MAX = 200;
export const DONE_MAX = 50;

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface Mark {
  k: string;
  at: number;
}

const H = /^[0-9a-f]{32}$/;

/** A list as stored, with anything malformed dropped: a broken list only means "not paid before". */
function read(store: KeyValue | null, key: string, valid: RegExp): Mark[] {
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(key) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((m): m is Mark => !!m && typeof m === 'object' && typeof m.k === 'string' && valid.test(m.k) && typeof m.at === 'number' && Number.isFinite(m.at)) : [];
  } catch {
    return [];
  }
}

function add(store: KeyValue | null, key: string, valid: RegExp, max: number, k: string, at: number) {
  if (!store || !valid.test(k)) return;
  const next = [...read(store, key, valid).filter((m) => m.k !== k), { k, at }].slice(-max);
  try {
    store.setItem(key, JSON.stringify(next));
  } catch {
    /* storage full or private mode: the page simply asks again next time */
  }
}

export const paidBefore = (store: KeyValue | null, h: string): boolean => read(store, PAID_KEY, H).some((m) => m.k === h);
export const requestPaidAt = (store: KeyValue | null, ref: string): number | null => read(store, DONE_KEY, TIP_REF).find((m) => m.k === ref)?.at ?? null;

/** After a settled wallet payment for a request: its recipient's hash and its reference. */
export function recordSettled(store: KeyValue | null, h: string, ref: string, at: number) {
  add(store, PAID_KEY, H, PAID_MAX, h, at);
  add(store, DONE_KEY, TIP_REF, DONE_MAX, ref, at);
}

/**
 * What the page shows for a request once it knows the address it would pay:
 *   stop       a problem with no way to pay from this link (hash_mismatch, too_far)
 *   expired    the request's time is over: a notice, then the creator's normal tip page
 *   confirms   what the person must tick before the pay controls appear (first time paying this
 *              recipient here; this request already paid here), in that order
 */
export type RequestView =
  | { kind: 'stop'; why: 'hash_mismatch' | 'too_far' }
  | { kind: 'expired' }
  | { kind: 'ok'; firstTime: boolean; paidAt: number | null; confirms: ('firstTime' | 'payAgain')[] };

export function requestView(req: TipRequest, address: string, nowSeconds: number, store: KeyValue | null): RequestView {
  const problem = tipRequestProblem(req, address, nowSeconds);
  if (problem === 'hash_mismatch' || problem === 'too_far') return { kind: 'stop', why: problem };
  if (problem === 'expired') return { kind: 'expired' };
  const firstTime = !paidBefore(store, req.intent.h);
  const paidAt = requestPaidAt(store, req.intent.ref);
  return { kind: 'ok', firstTime, paidAt, confirms: [...(firstTime ? (['firstTime'] as const) : []), ...(paidAt !== null ? (['payAgain'] as const) : [])] };
}
