import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { paymentPolicy, pinPaymentScripts, TIP_PAGE, withoutWasm } from '../src/csp';
import { expectedPolicies, headerRules, PAYMENT_PAGES, pinPaymentScripts as pinExpected } from '../scripts/lib/verify-live.mjs';
import { addHashes } from '../scripts/lib/csp-anchor.mjs';

/**
 * The payment-page Content-Security-Policy (public/_headers), the edge rewrite exploreanoma.com
 * applies to it (src/csp.ts), and the live check that expects it (scripts/lib/verify-live.mjs).
 * Every page here shows a Pay Address, so every page gets the strict policy.
 */
const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const source = readFileSync(join(ROOT, 'public', '_headers'), 'utf8');

/** The policy exploreanoma.com serves its tip page with (its public/_headers, /coffee rule). Any change here is a change to the promise. */
const LIVE_TIP_POLICY = "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; connect-src 'self' https://pay.v2.prod.heliax.app https://galileo.v2.prod.heliax.app; frame-src 'self'";
const ANOMAPAY_HOSTS = ['https://pay.v2.prod.heliax.app', 'https://galileo.v2.prod.heliax.app'];
const ORIGINS = ['https://exploreanoma.com', 'https://tips.example.org', 'http://localhost:8787'];

const scriptSrc = (policy: string) => /script-src ('self'[^;\n]*)/.exec(policy)?.[1].split(' ') ?? [];
const directive = (policy: string, name: string) => new RegExp(`(?:^|;\\s*)${name} ([^;]*)`).exec(policy)?.[1].trim().split(/\s+/) ?? [];
/** Cloudflare's own matching (workers-shared asset-worker rules-engine): `*` is a splat, `:name` one segment. */
const matches = (rule: string, path: string) =>
  new RegExp(`^${rule.split('*').map((p) => p.replace(/[-/\\^$+?.()|[\]{}]/g, '\\$&')).join('.*').replace(/:[A-Za-z]\w*/g, '[^/]+')}$`).test(path);
/** Every policy a browser enforces on `path`: one per matching rule. */
const policiesAt = (file: string, path: string) =>
  headerRules(file).filter((r) => matches(r.path, path)).flatMap((r) => r.headers.filter(([n]) => n === 'content-security-policy').map(([, v]) => v));
/** Inline scripts the browser would run: no src, and no type or a JavaScript one. */
const inline = (html: string) =>
  [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs]) => !/\ssrc=/.test(attrs) && !/\stype="(?!module"|text\/javascript")/.test(attrs));

const BUILDER_AND_BUTTON = ['/', '/zh', '/ko', '/vi', ...PAYMENT_PAGES.filter((p) => !TIP_PAGE.test(p))];
const TIP_PAGES = [...PAYMENT_PAGES, '/coffee/gnoma.eth', '/zh/coffee/gnoma.eth'].filter((p) => TIP_PAGE.test(p));

describe('the payment-page policy', () => {
  it('is the policy exploreanoma.com serves its tip page with, character for character', () => {
    expect(policiesAt(source, '/coffee')).toEqual([LIVE_TIP_POLICY]);
  });

  it('runs no inline script, no third-party script, and calls only the site and AnomaPay, in every rule', () => {
    const all = headerRules(source).flatMap((r) => r.headers.filter(([n]) => n === 'content-security-policy').map(([, v]) => v));
    expect(all.length).toBeGreaterThanOrEqual(2);
    for (const policy of all) {
      expect(policy.match(/script-src 'self'/g)).toHaveLength(1);
      expect(scriptSrc(policy)).not.toContain("'unsafe-inline'");
      expect(scriptSrc(policy).every((s) => s === "'self'" || s === "'wasm-unsafe-eval'")).toBe(true);
      expect(directive(policy, 'connect-src')).toEqual(["'self'", ...ANOMAPAY_HOSTS]);
      expect(directive(policy, 'object-src')).toEqual(["'none'"]);
      expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
      expect(directive(policy, 'frame-src')).toEqual(["'self'"]);
      // frame-ancestors could not be lifted for the button (a second policy is intersected, not replaced).
      expect(policy).not.toMatch(/frame-ancestors/);
    }
  });

  it('lets only the tip page compile WebAssembly (the wallet panel); the builder and the button get a second policy without it', () => {
    for (const path of TIP_PAGES) {
      const ps = policiesAt(source, path);
      expect(ps.length, path).toBeGreaterThanOrEqual(1);
      expect(ps.every((p) => p.includes("'wasm-unsafe-eval'")), path).toBe(true);
    }
    for (const path of BUILDER_AND_BUTTON) {
      const ps = policiesAt(source, path);
      expect(ps.some((p) => !p.includes("'wasm-unsafe-eval'")), path).toBe(true);
      // Nothing looser than the tip page's policy reaches any page.
      expect(ps.every((p) => withoutWasm(p) === withoutWasm(LIVE_TIP_POLICY)), path).toBe(true);
    }
    // Any other address (the app's fallback) still gets the tip page's policy.
    expect(policiesAt(source, '/anything/else')).toEqual([LIVE_TIP_POLICY]);
  });

  it('is served by index.html with no inline script to allow', () => {
    expect(inline(readFileSync(join(ROOT, 'index.html'), 'utf8'))).toHaveLength(0);
  });

  it.skipIf(!existsSync(join(DIST, '_headers')))('is carried by the build unchanged, whose pages run no inline script', () => {
    expect(readFileSync(join(DIST, '_headers'), 'utf8')).toBe(source);
    for (const f of readdirSync(DIST).filter((f) => f.endsWith('.html'))) expect(inline(readFileSync(join(DIST, f), 'utf8')), f).toHaveLength(0);
  });
});

describe("the edge rewrite (src/csp.ts): payment pages run the build's /assets/ files only", () => {
  it("narrows 'self' in script-src to <origin>/assets/ and changes nothing else", () => {
    for (const origin of ORIGINS) {
      const pinned = pinPaymentScripts(LIVE_TIP_POLICY, origin);
      expect(scriptSrc(pinned)).toEqual([]);
      expect(/script-src ([^;]*)/.exec(pinned)![1].split(' ')).toEqual([`${origin}/assets/`, "'wasm-unsafe-eval'"]);
      expect(pinned.replace(/script-src [^;]*/, '')).toBe(LIVE_TIP_POLICY.replace(/script-src [^;]*/, ''));
    }
  });

  it('sends one policy, with WebAssembly on the tip page only', () => {
    for (const path of [...TIP_PAGES, ...PAYMENT_PAGES]) {
      const joined = policiesAt(source, path).join(', ');
      const served = paymentPolicy(joined, 'https://exploreanoma.com', path);
      expect(served.split(', '), path).toHaveLength(1);
      expect(served.includes("'wasm-unsafe-eval'"), path).toBe(TIP_PAGE.test(path));
      expect(served, path).toContain('script-src https://exploreanoma.com/assets/');
    }
  });

  it('derives the same strict policy when only a looser site-wide policy reaches it', () => {
    const site = "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; connect-src 'self' https://cloudflareinsights.com https://exploreanoma.com; frame-src 'self' https://example.org";
    const derived = paymentPolicy(site, 'https://exploreanoma.com', '/coffee');
    expect(derived).toBe(pinPaymentScripts(LIVE_TIP_POLICY, 'https://exploreanoma.com'));
    expect(derived).not.toContain('cloudflareinsights');
    expect(paymentPolicy(site, 'https://exploreanoma.com', '/labs/coffee')).toBe(withoutWasm(derived));
  });

  it('is the same rewrite the live check expects (scripts/lib/verify-live.mjs)', () => {
    const rules = headerRules(source);
    for (const path of PAYMENT_PAGES) {
      const joined = policiesAt(source, path).join(', ');
      for (const origin of ORIGINS) expect(pinPaymentScripts(joined, origin)).toBe(pinExpected(joined, origin));
      expect(expectedPolicies(rules, path, 'https://exploreanoma.com'), path).toEqual([paymentPolicy(joined, 'https://exploreanoma.com', path)]);
      // A plain static host serves the rules as written: every matching policy, unpinned.
      expect(expectedPolicies(rules, path, 'https://tips.example.org', { worker: false }), path).toEqual(policiesAt(source, path));
    }
  });
});

describe("one order for the payment policy's script-src: 'self' 'wasm-unsafe-eval' <hashes>", () => {
  const H = ["'sha256-AAAA'", "'sha256-BBBB'"];

  it('a build that adds inline scripts writes their hashes after it (scripts/lib/csp-anchor.mjs)', () => {
    const { text, anchors } = addHashes(source, H);
    expect(anchors).toBe(headerRules(source).flatMap((r) => r.headers.filter(([n]) => n === 'content-security-policy')).length);
    expect(scriptSrc(policiesAt(text, '/coffee')[0])).toEqual(["'self'", "'wasm-unsafe-eval'", ...H]);
    expect(policiesAt(text, '/labs/coffee').map(scriptSrc)).toContainEqual(["'self'", ...H]);
    expect(() => addHashes(source.replace(/^(\s+Content-Security-Policy:.*)script-src 'self' 'wasm-unsafe-eval'/m, "$1script-src 'wasm-unsafe-eval' 'self'"), H)).toThrow();
  });

  it('the edge and the live check pin exactly that order, and leave any other order unpinned', () => {
    const strict = policiesAt(addHashes(source, H).text, '/coffee')[0];
    const want = strict.replace("script-src 'self' 'wasm-unsafe-eval'", "script-src https://exploreanoma.com/assets/ 'wasm-unsafe-eval'");
    expect(pinPaymentScripts(strict, 'https://exploreanoma.com')).toBe(want);
    expect(pinExpected(strict, 'https://exploreanoma.com')).toBe(want);
    const swapped = strict.replace("'wasm-unsafe-eval' 'sha256-AAAA'", "'sha256-AAAA' 'wasm-unsafe-eval'");
    expect(pinPaymentScripts(swapped, 'https://exploreanoma.com')).toBe(swapped);
    expect(pinExpected(swapped, 'https://exploreanoma.com')).toBe(swapped);
  });
});
