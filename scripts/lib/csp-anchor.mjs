/**
 * Where the build writes the inline-script hashes into _headers (a build step, for a fork that adds inline scripts; this build has none): right
 * after each policy's leading script-src sources. Those are `'self'` on ordinary pages and
 * `'self' 'wasm-unsafe-eval'` on the payment pages, in that order, so a payment policy reads
 * `script-src 'self' 'wasm-unsafe-eval' 'sha256-…' …`, the one shape src/csp.ts and
 * scripts/lib/verify-live.mjs pin. Only header lines count, never a comment that quotes the directive.
 */
export const POLICY_LINE = /^(\s+Content-Security-Policy:[^\n]*?script-src 'self'(?: 'wasm-unsafe-eval')?)/gm;

/**
 * _headers with `hashes` after every policy's anchor. Throws when a policy has no anchor (it was
 * edited away, and its pages would run with no theme bootstrap) or there is no policy at all.
 * @param {string} text the _headers file
 * @param {string[]} hashes e.g. ["'sha256-…'"]
 * @returns {{ text: string; anchors: number }}
 */
export function addHashes(text, hashes) {
  const anchors = text.match(POLICY_LINE)?.length ?? 0;
  const csp = text.match(/^\s+Content-Security-Policy:/gm)?.length ?? 0;
  if (!anchors || anchors !== csp) throw new Error(`prerender-meta: ${csp} Content-Security-Policy line(s) in _headers but ${anchors} with "script-src 'self'" to add the inline script hashes after`);
  return { text: text.replace(POLICY_LINE, (m) => `${m} ${hashes.join(' ')}`), anchors };
}
