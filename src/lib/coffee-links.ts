/**
 * The two Shielded Coffee link styles that ask Gnoma's API (shared/coffee-links.ts): an ENS name
 * link's Pay Address, and a short code. Plain fetches with outcomes a page can word, never thrown:
 * a page that cannot reach the API says so and offers the links that need no server.
 */
import { COFFEE_SHORT_CODE, type CoffeeEnsAnswer } from '@shared/coffee-links';
import { COFFEE_WEB_ORIGIN, isPayAddress, payFingerprint } from '@shared/anomapay';

/**
 * Where both styles' API lives: Gnoma's Worker at exploreanoma.com (its reference code is
 * integrations/short-links). A copy that runs its own sets VITE_API_BASE ('' for the same origin).
 * This repository's public/_headers allows calls to the site and AnomaPay only, so on a static host
 * that applies it these calls are refused and both panels say where the link can be made instead.
 */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? COFFEE_WEB_ORIGIN;
/** True when the API is on another origin, which this copy's host may not allow. */
export const API_ELSEWHERE = API_BASE !== '';

export type EnsLookup =
  | { kind: 'ok'; answer: CoffeeEnsAnswer }
  | { kind: 'no_record' | 'not_pay_address' | 'invalid' | 'unavailable' };

/** GET /api/v2/coffee/ens/<name>, never from the browser's cache (the answer allows five minutes), so a record just changed shows once the Worker's own 10-minute cache lets it. The answer's address is checked again here (CRC included), and its fingerprint recomputed from it. */
export async function lookupCoffeeEns(name: string, signal?: AbortSignal): Promise<EnsLookup> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v2/coffee/ens/${encodeURIComponent(name)}`, { signal, cache: 'no-store', headers: { accept: 'application/json' } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { kind: 'unavailable' };
  }
  const body = (await res.json().catch(() => null)) as (Partial<CoffeeEnsAnswer> & { error?: string }) | null;
  if (res.status === 400) return { kind: 'invalid' };
  if (res.status === 404) return { kind: body?.error === 'not_pay_address' ? 'not_pay_address' : 'no_record' };
  if (!res.ok || !body || typeof body.address !== 'string' || typeof body.name !== 'string' || !isPayAddress(body.address)) return { kind: 'unavailable' };
  const fp = payFingerprint(body.address)!;
  return { kind: 'ok', answer: { name: body.name, address: body.address.trim(), head: fp.head, tail: fp.tail } };
}

export type ShortMade = { kind: 'ok'; code: string } | { kind: 'rate_limited' | 'daily' | 'full' | 'invalid' | 'unavailable' };

/** POST /api/v2/coffee/short: the page's code (the same page always gets the same one). */
export async function makeCoffeeShort(payload: string, lang: string): Promise<ShortMade> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v2/coffee/short`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ payload, lang: lang === 'en' ? '' : lang }),
    });
  } catch {
    return { kind: 'unavailable' };
  }
  const body = (await res.json().catch(() => null)) as { code?: unknown; error?: string } | null;
  if (res.status === 429) return { kind: 'rate_limited' };
  if (res.status === 507) return { kind: 'full' };
  if (res.status === 503 && body?.error === 'daily_limit') return { kind: 'daily' };
  if (res.status === 400) return { kind: 'invalid' };
  if (!res.ok || typeof body?.code !== 'string' || !COFFEE_SHORT_CODE.test(body.code)) return { kind: 'unavailable' };
  return { kind: 'ok', code: body.code };
}
