import type { KeyValue, PendingTip } from '../../../shared/walletpay';

/**
 * Which tip request a wallet payment was for. The wallet-pay lock (PENDING_KEY) is one per browser
 * and says nothing about requests, so a payment resumed on a request's page may have started on a
 * plain tip page or on another request to the same recipient. A request's page writes this entry
 * just before the payment starts, keyed by the payment's Permit2 nonce (random, one per payment),
 * and reports a settled payment as this request's only when the entry names it. Separate from the
 * lock on purpose: the lock and its record format stay exactly as they are.
 */
export const SETTLE_TAG_KEY = 'gnoma.walletpay.tag.v1';

/** The Permit2 nonce as PendingTip.nonce writes it (decimal), from the 32 bytes prepare() drew. */
export const nonceText = (nonce: Uint8Array): string => nonce.reduce((n, x) => (n << 8n) | BigInt(x), 0n).toString();

/** Marks the payment with this nonce as `tag`'s. Best effort: without storage the payment cannot start anyway. */
export function tagPayment(store: KeyValue, nonce: string, tag: string): void {
  try {
    store.setItem(SETTLE_TAG_KEY, JSON.stringify({ nonce, tag }));
  } catch {
    /* full or private storage: the payment is then not reported as the request's */
  }
}

/**
 * Is this settled payment `tag`'s, for this page's recipient, token and amount? All must hold: the
 * entry written as it started names this nonce and tag, and the record matches what the page shows.
 */
export function settledAs(store: KeyValue, record: PendingTip, tag: string, page: { head: string; tail: string; token: string; units: string }): boolean {
  if (!record.nonce || record.head !== page.head || record.tail !== page.tail || record.token !== page.token || record.units !== page.units) return false;
  try {
    const raw = JSON.parse(store.getItem(SETTLE_TAG_KEY) ?? 'null') as { nonce?: unknown; tag?: unknown } | null;
    return !!raw && raw.nonce === record.nonce && raw.tag === tag;
  } catch {
    return false;
  }
}
