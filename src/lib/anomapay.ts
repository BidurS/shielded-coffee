import { useEffect, useState } from 'react';
import { ANOMAPAY_BACKEND, FALLBACK_TOKENS, parseConfig, type AnomaPayToken } from '@shared/anomapay';

export { networkLabel, type AnomaPayToken } from '@shared/anomapay';

/**
 * Talks to AnomaPay's own server from the visitor's browser, never through Gnoma's Worker, so
 * these pages keep working from the IPFS copy when the Worker is down. AnomaPay refuses some
 * regions with HTTP 451; that is reported as `blocked`, so a page can say why instead of failing.
 */

export type AnomaPayReach =
  | { state: 'ok'; tokens: AnomaPayToken[] }
  /** AnomaPay answered "service not available in your region" (HTTP 451). */
  | { state: 'blocked'; tokens: AnomaPayToken[] }
  /** No answer, or one that could not be read: offline, down, or a changed format. */
  | { state: 'unreachable'; tokens: AnomaPayToken[] };

const FALLBACK: AnomaPayToken[] = FALLBACK_TOKENS.map((t) => ({ ...t }));

/** One try, eight seconds at most. Never throws. */
export async function reachAnomaPay(signal?: AbortSignal): Promise<AnomaPayReach> {
  const timeout = AbortSignal.timeout(8000);
  const both = signal && 'any' in AbortSignal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(`${ANOMAPAY_BACKEND}/configuration/all`, { signal: both, headers: { accept: 'application/json' } });
    if (res.status === 451) return { state: 'blocked', tokens: FALLBACK };
    if (!res.ok) return { state: 'unreachable', tokens: FALLBACK };
    const tokens = parseConfig(await res.json());
    return tokens ? { state: 'ok', tokens } : { state: 'unreachable', tokens: FALLBACK };
  } catch {
    return { state: 'unreachable', tokens: FALLBACK };
  }
}

/** AnomaPay's live token list, asked once from the visitor's browser; null while it is being asked (or when not `enabled`). */
export function useAnomaPay(enabled = true): AnomaPayReach | null {
  const [reach, setReach] = useState<AnomaPayReach | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const ctl = new AbortController();
    void reachAnomaPay(ctl.signal).then((r) => !ctl.signal.aborted && setReach(r));
    return () => ctl.abort();
  }, [enabled]);
  return reach;
}
