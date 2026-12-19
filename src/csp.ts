/** The payment policy's script-src as the build writes it: 'self', 'wasm-unsafe-eval', then the inline-script hashes. */
const PAYMENT_SCRIPT_SRC = /(^|;\s*)script-src 'self'( 'wasm-unsafe-eval'(?: 'sha(?:256|384|512)-[A-Za-z0-9+/=]+')*)\s*(?=;|$)/;
const IS_PAYMENT_POLICY = /(?:^|;\s*)script-src 'self' 'wasm-unsafe-eval'(?: 'sha(?:256|384|512)-[A-Za-z0-9+/=]+')*\s*(?:;|$)/;

/**
 * Payment pages load scripts from the site's own /assets/ folder only.
 *
 * public/_headers gives the Shielded Coffee pages a second policy with
 * `script-src 'self' 'wasm-unsafe-eval'` (plus the build's inline-script hashes). 'self' is the whole origin, and Cloudflare serves its own
 * scripts on it: features enabled at the zone or account (Zaraz under /cdn-cgi/, the /.webmcp/
 * bridge seen injected into production pages) add a same-origin <script> that 'self' lets run. On a
 * page that shows where a payment goes, only the build's own files may run, so the Worker narrows
 * that 'self' to `<origin>/assets/`. The origin is the request's own, so staging, PR previews and
 * `wrangler dev` keep working; a host baked in at build time could not serve them all.
 *
 * Only a policy whose script-src is exactly `'self' 'wasm-unsafe-eval'` plus hashes, in that order,
 * is touched (the payment policy); the site-wide one, which also allows the analytics beacon's host,
 * is left as it is. 'wasm-unsafe-eval' lets the wallet panel compile the AnomaPay SDK's WebAssembly
 * (compiling only: it runs no string as script); ordinary pages never get it. The same rewrite is
 * what scripts/lib/verify-live.mjs expects to find served, and scripts/lib/csp-anchor.mjs writes the
 * build's hashes after the same anchor (tests/csp.test.ts keeps all three in step).
 */
export function pinPaymentScripts(csp: string, origin: string): string {
  return csp
    .split(/,\s*/)
    .map((policy) =>
      policy.replace(PAYMENT_SCRIPT_SRC, (_, lead: string, rest: string) => `${lead}script-src ${origin}/assets/${rest}`),
    )
    .join(', ');
}

const HASHES = /'sha(?:256|384|512)-[A-Za-z0-9+/=]+'/g;
const ANOMAPAY_HOSTS = 'https://pay.v2.prod.heliax.app https://galileo.v2.prod.heliax.app';

/**
 * The one policy a payment page is served with. Cloudflare's edge has been seen to keep only one
 * Content-Security-Policy on the way out (and to edit it), so a payment page must not rely on a
 * second, stricter policy being joined to the site-wide one: the Worker sends the strict policy
 * alone. It is the build's payment rule pinned by pinPaymentScripts when the asset carries it, and
 * otherwise derived from the site-wide policy: the same directives, with scripts limited to
 * <origin>/assets/ ('wasm-unsafe-eval' for the wallet panel's WebAssembly) plus the build's
 * inline-script hashes, network calls to the site and AnomaPay's
 * two servers only, and frames from the site only.
 *
 * 'wasm-unsafe-eval' stays only on the tip page itself (TIP_PAGE, every language): the only page
 * that mounts the wallet panel. The builder (/labs/coffee) and the framed button (/embed/coffee)
 * share the _headers rule but never compile WebAssembly, so `path` takes it away from them.
 */
export function paymentPolicy(csp: string, origin: string, path: string): string {
  const policy = paymentPolicyFor(csp, origin);
  return TIP_PAGE.test(path) ? policy : withoutWasm(policy);
}

/** The tip page (and an ENS name link's, /coffee/<name>.eth), the one page that runs the wallet panel. Same as TIP_PAGE in scripts/lib/verify-live.mjs. */
export const TIP_PAGE = /^(?:\/[a-z]{2})?\/coffee(?:\/[^/]+\.eth)?$/;

/** The policy with 'wasm-unsafe-eval' taken out of its script-src (verify-live.mjs has the same). */
export const withoutWasm = (policy: string) => policy.replace(/(^|;\s*)(script-src [^;]*?) 'wasm-unsafe-eval'/, '$1$2');

function paymentPolicyFor(csp: string, origin: string): string {
  const policies = csp.split(/,\s*/).filter(Boolean);
  const strict = policies.find((p) => IS_PAYMENT_POLICY.test(p));
  if (strict) return pinPaymentScripts(strict, origin);
  const site = policies[0] ?? '';
  const hashes = (/(?:^|;\s*)script-src ([^;]*)/.exec(site)?.[1].match(HASHES) ?? []).join(' ');
  const set = (policy: string, name: string, value: string) =>
    new RegExp(`(^|;\\s*)${name} [^;]*`).test(policy) ? policy.replace(new RegExp(`(^|;\\s*)${name} [^;]*`), `$1${name} ${value}`) : `${policy}; ${name} ${value}`;
  let out = set(site, 'script-src', `${origin}/assets/ 'wasm-unsafe-eval'${hashes ? ` ${hashes}` : ''}`);
  out = set(out, 'connect-src', `'self' ${ANOMAPAY_HOSTS}`);
  out = set(out, 'frame-src', "'self'");
  return out;
}
