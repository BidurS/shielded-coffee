/**
 * Is a deployment running exactly the code its commit builds to? The pure parts of
 * scripts/verify-live.mjs, kept here so tests can feed them pages, headers and files.
 *
 * Three things are checked against a fresh build of the claimed commit:
 * - every file the pages load or reach (the hashed /assets/ files and any other script) is in the
 *   build with the same bytes (the build makes them identically on every machine);
 * - every page's HTML runs nothing else: each <script src> and stylesheet or preload <link> is a
 *   file of the build, each inline script has one of the build's hashes (this build has none), and
 *   there is no <base>, refresh, <iframe>, <object> or <embed>. The HTML is not compared byte for
 *   byte, because an edge Worker may write per-page tags into it. Every page of this app is a payment
 *   page, so no analytics beacon is allowed anywhere. Fonts are self-hosted, so no font host is
 *   allowed either. (The `external` and `beacon` options of checkPage exist for hosts that also
 *   serve non-payment pages; this app's checker passes the absolute URLs its own build names, none today, and false.)
 * - the Content-Security-Policy each page is served with contains every policy the build's _headers
 *   gives it, with the payment pages' script-src pinned to the site's /assets/ (src/csp.ts).
 */
import { createHash } from 'node:crypto';

/**
 * Scripts Cloudflare itself injects when a zone or account feature is on, by a mark in the finding,
 * and the feature to turn off. They are still findings (on a payment page only the build may run),
 * but naming the source tells tampering apart from a dashboard toggle at a glance.
 */
export const CLOUDFLARE_INJECTED = [
  [/\/\.webmcp\//, "Cloudflare's WebMCP bridge (a zone feature: turn it off in the Cloudflare dashboard)"],
  [/static\.cloudflareinsights\.com/, 'Cloudflare Web Analytics, injected automatically (turn automatic setup off, or exclude the payment pages, in the Cloudflare dashboard)'],
  [/__CF\$cv\$params/, "Cloudflare's JavaScript detections (Bot Fight Mode / Bot Management: a Cloudflare dashboard setting)"],
  [/\/cdn-cgi\//, 'a Cloudflare feature served under /cdn-cgi/ (Zaraz, Rocket Loader, challenge scripts: Cloudflare dashboard)'],
];
/** A finding with the Cloudflare feature it comes from appended, when it is one of those. */
export function withSource(finding) {
  const hit = CLOUDFLARE_INJECTED.find(([mark]) => mark.test(finding));
  return hit ? `${finding} [${hit[1]}]` : finding;
}

/**
 * A Vite output name: `<name>-<8-character hash>.<ext>`; nothing else is taken for an asset. WebAssembly
 * counts: the wallet panel's SDK compiles a .wasm from /assets/, and it runs as code, so it is compared too.
 */
const HASHED = /^[\w.-]+-[\w-]{8}\.(?:js|css|wasm|woff2?|ttf|svg|png|webp|jpg|avif)$/;

/** The Shielded Coffee pages, in every language: they show where a payment goes. */
export const PAYMENT_PAGE = /^(?:\/[a-z]{2})?(?:(?:\/labs|\/embed)?\/coffee|\/coffee\/[^/]+\.eth|\/coffee\/pair)$/;
export const PAYMENT_PAGES = ['', '/zh', '/ko', '/vi'].flatMap((pre) => ['/coffee', '/labs/coffee', '/embed/coffee', '/coffee/pair'].map((p) => pre + p));
/** Cloudflare Web Analytics, which Cloudflare injects into pages; never allowed on payment pages (scripts/verify-live.mjs allows it nowhere). */
export const BEACON_HOST = 'static.cloudflareinsights.com';

/**
 * The same-origin /assets/* files a page loads: script src, stylesheet, modulepreload and any other
 * link or src pointing there. Other origins (fonts, the analytics beacon) are not ours to compare.
 * @param {string} html
 * @param {string} origin e.g. https://exploreanoma.com
 * @returns {string[]} paths like /assets/index-AbCd1234.js, in page order, without repeats
 */
export function pageAssets(html, origin) {
  const out = new Set();
  for (const [, , value] of html.matchAll(/\s(src|href)\s*=\s*["']([^"']+)["']/gi)) {
    let url;
    try {
      url = new URL(value, origin + '/');
    } catch {
      continue;
    }
    if (url.origin !== new URL(origin).origin) continue;
    const name = /^\/assets\/([^/]+)$/.exec(url.pathname)?.[1];
    if (name && HASHED.test(name)) out.add(`/assets/${name}`);
  }
  return [...out];
}

const attr = (attrs, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
};
/** 'sha256-…' of an inline script's text, the way a browser hashes it for CSP (line breaks as \n). */
export const inlineHash = (body) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`;

/**
 * What a page's HTML would run or load, against what the build allows.
 * @param {string} html the page as served
 * @param {{ origin: string; pageUrl?: string; isFile: (path: string) => boolean; external: Set<string>; hashes: Set<string>; beacon: boolean }} allow
 *   isFile: is this same-origin path a file of the build; external: absolute URLs the build's own pages
 *   load (none in this app's build); hashes: the build's inline-script hashes; beacon: an analytics beacon is allowed here (never, for this app)
 * @returns {{ problems: string[]; files: string[]; inline: string[] }} what is wrong, the same-origin files it loads
 *   (to compare), and the inline scripts without one of the build's hashes. Those cannot run under the build's
 *   policies (no 'unsafe-inline'), so they are a problem only where the policies are not in force: a page served
 *   without them, or the IPFS copy, which a gateway serves with none. Cloudflare injects one into every page
 *   (window.__CF$cv$params, its JavaScript detections), which the policy blocks.
 */
export function checkPage(html, allow) {
  const problems = [];
  const files = new Set();
  const inline = [];
  const origin = new URL(allow.origin).origin;
  const resolve = (value) => {
    try {
      return new URL(value, allow.pageUrl ?? origin + '/');
    } catch {
      return null;
    }
  };
  const source = (what, value) => {
    const url = resolve(value);
    if (!url) return problems.push(`${what} with an unreadable address: ${value}`);
    if (url.origin === origin) {
      if (allow.isFile(url.pathname) && !url.search) files.add(url.pathname);
      else problems.push(withSource(`${what} not in the build: ${url.pathname}${url.search}`));
    } else if (!allow.external.has(url.href) && !(allow.beacon && url.protocol === 'https:' && url.hostname === BEACON_HOST)) {
      problems.push(withSource(`${what} from another origin: ${url.href}`));
    }
  };
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const src = attr(attrs, 'src');
    if (src !== null) {
      source('script', src);
      continue;
    }
    // JSON-LD is a data block: the browser never runs it, so it needs no hash.
    if ((attr(attrs, 'type') ?? '').trim().toLowerCase() === 'application/ld+json') continue;
    const hash = inlineHash(body);
    if (!allow.hashes.has(hash)) inline.push(withSource(`inline script ${hash} is not one of the build's: ${body.trim().slice(0, 80)}`));
  }
  // A <script> opened and never closed still runs; count the openings against the pairs read above.
  const opened = html.match(/<script\b/gi)?.length ?? 0;
  const closed = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)].length;
  if (opened !== closed) problems.push(`${opened - closed} <script> tag(s) without a closing tag`);
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/);
    if (!rel.some((r) => ['stylesheet', 'modulepreload', 'preload', 'prefetch', 'import'].includes(r))) continue;
    const href = attr(tag, 'href');
    if (href !== null) source(`<link rel="${rel.join(' ')}">`, href);
  }
  for (const [tag] of html.matchAll(/<(?:base|iframe|object|embed|frame|frameset)\b[^>]*>|<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi)) {
    problems.push(`not in the app's pages: ${tag.slice(0, 120)}`);
  }
  return { problems, files: [...files], inline };
}

/**
 * _headers as rules: a path line, then its indented `Name: value` lines (comments and `! Name` removals skipped).
 * @param {string} text
 * @returns {{ path: string; headers: [string, string][] }[]}
 */
export function headerRules(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (!/^\s/.test(line)) out.push({ path: line.trim(), headers: [] });
    else if (out.length && /^\s+[\w-]+:/.test(line)) {
      const [, name, value] = /^\s+([\w-]+):\s*(.*)$/.exec(line);
      out.at(-1).headers.push([name.toLowerCase(), value.trim()]);
    }
  }
  return out;
}

/** Cloudflare's own matching (workers-shared asset-worker rules-engine): `*` is a splat, `:name` one segment. */
const matches = (rule, path) =>
  new RegExp(`^${rule.split('*').map((p) => p.replace(/[-/\\^$+?.()|[\]{}]/g, '\\$&')).join('.*').replace(/:[A-Za-z]\w*/g, '[^/]+')}$`).test(path);

/** The payment policy's script-src: 'self' 'wasm-unsafe-eval', then the build's hashes (src/csp.ts). */
const PAYMENT_SCRIPT_SRC = /(^|;\s*)script-src 'self'( 'wasm-unsafe-eval'(?: 'sha(?:256|384|512)-[A-Za-z0-9+/=]+')*)\s*(?=;|$)/;
const IS_PAYMENT_POLICY = /(?:^|;\s*)script-src 'self' 'wasm-unsafe-eval'(?: 'sha(?:256|384|512)-[A-Za-z0-9+/=]+')*\s*(?:;|$)/;

/**
 * src/csp.ts pinPaymentScripts, the same rewrite: a policy whose script-src is 'self'
 * 'wasm-unsafe-eval' plus hashes gets `<origin>/assets/` in place of 'self'. tests/csp.test.ts
 * checks the two agree.
 */
export function pinPaymentScripts(csp, origin) {
  return csp
    .split(/,\s*/)
    .map((policy) => policy.replace(PAYMENT_SCRIPT_SRC, (_, lead, rest) => `${lead}script-src ${origin}/assets/${rest}`))
    .join(', ');
}

/**
 * The Content-Security-Policy values a page must be served with: one per matching rule of the
 * build's _headers, pinned the way the Worker pins them on a payment page (src/csp.ts). With
 * `worker: false` (a static host that applies _headers as written) every matching rule's policy is
 * expected unchanged.
 * @param {ReturnType<typeof headerRules>} rules
 * @param {string} path
 * @param {string} origin
 * @param {{ worker?: boolean }} [o]
 */
export function expectedPolicies(rules, path, origin, o = {}) {
  const policies = rules.filter((r) => matches(r.path, path)).flatMap((r) => r.headers.filter(([n]) => n === 'content-security-policy').map(([, v]) => v));
  if (o.worker === false || !PAYMENT_PAGE.test(path)) return policies;
  // The Worker sends a payment page its strict rule alone (src/csp.ts paymentPolicy), with
  // 'wasm-unsafe-eval' on the tip page only.
  const strict = policies.find((p) => IS_PAYMENT_POLICY.test(p));
  if (!strict) return policies;
  const pinned = pinPaymentScripts(strict, new URL(origin).origin);
  return [TIP_PAGE.test(path) ? pinned : withoutWasm(pinned)];
}

/** The tip page, the one page that runs the wallet panel (src/csp.ts TIP_PAGE). */
export const TIP_PAGE = /^(?:\/[a-z]{2})?\/coffee(?:\/[^/]+\.eth)?$/;

/** src/csp.ts withoutWasm, the same. */
export const withoutWasm = (policy) => policy.replace(/(^|;\s*)(script-src [^;]*?) 'wasm-unsafe-eval'/, '$1$2');

/**
 * Policies the build gives a page that the served header lacks, character for character. A served
 * header may carry more policies (a browser enforces each, so more can only take away), never fewer.
 * @param {string | null} served the response's content-security-policy (Cloudflare joins several with ", ")
 * @param {string[]} expected
 * @returns {string[]} the expected policies missing from what was served
 */
export function missingPolicies(served, expected) {
  const got = new Set((served ?? '').split(/,\s*/).map((p) => p.trim()).filter(Boolean));
  return expected.filter((p) => !got.has(p.trim()));
}

/** A policy as directive name → its sources, in order. */
const directives = (policy) => new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name.toLowerCase(), sources]));

/**
 * How the served header differs from a policy it lacks, for the report: each directive's sources
 * added or dropped, measured against the served policy closest to the expected one. Cloudflare edits
 * a Worker's header on the way out when a zone feature injects a script (its WebMCP bridge adds
 * `<origin>/.webmcp/bridge.js` to script-src), and that is not fixable in code: the feature has to be
 * turned off in the dashboard, so the report names it (withSource).
 * @param {string | null} served
 * @param {string} expected one policy missingPolicies returned
 * @returns {string} e.g. "served policy script-src adds https://exploreanoma.com/.webmcp/bridge.js [Cloudflare's WebMCP bridge …]"
 */
export function policyChange(served, expected) {
  const want = directives(expected);
  const describe = (policy) => {
    const got = directives(policy);
    const out = [];
    for (const name of new Set([...want.keys(), ...got.keys()])) {
      const w = want.get(name);
      const g = got.get(name);
      if (!g) out.push(`no ${name}`);
      else if (!w) out.push(`adds directive ${name}`);
      else {
        const added = g.filter((s) => !w.includes(s));
        const dropped = w.filter((s) => !g.includes(s));
        if (added.length) out.push(`${name} adds ${added.join(' ')}`);
        if (dropped.length) out.push(`${name} drops ${dropped.join(' ')}`);
        if (!added.length && !dropped.length && g.join(' ') !== w.join(' ')) out.push(`${name} reordered`);
      }
    }
    return out;
  };
  const candidates = (served ?? '').split(/,\s*/).map((p) => p.trim()).filter(Boolean).map(describe);
  if (!candidates.length) return 'no Content-Security-Policy was served';
  const closest = candidates.reduce((a, b) => (b.length < a.length ? b : a));
  const text = closest.join('; ');
  return withSource(`served policy ${text || 'differs only in spacing or case'}`);
}

/**
 * The /assets/* files a script or stylesheet refers to: Vite's lazy chunks (`import("./X-hash.js")`),
 * its preload list (`"assets/X-hash.js"`), CSS `url(/assets/…)`, and a bare name in
 * `new URL("X-hash.wasm", import.meta.url)` (the IPFS build's WebAssembly, base './'). All sit beside the file itself.
 * @param {string} text
 * @returns {string[]}
 */
export function referencedAssets(text) {
  const out = new Set();
  for (const [, name] of text.matchAll(/(?:\/assets\/|["'`(]assets\/|["'`(]\.\/|URL\(\s*["'`])([\w.-]+\.[a-z0-9]+)(?=["'`)?#])/g)) {
    if (HASHED.test(name)) out.add(`/assets/${name}`);
  }
  return [...out];
}

/**
 * Live files against the fresh build: every live file must be in the build with the same bytes.
 * @param {Map<string, string>} live path → sha256 hex of what the site served
 * @param {Map<string, string>} local path → sha256 hex of the build's file (absent when the build has none)
 * @returns {{ ok: string[]; missing: string[]; differ: string[] }}
 */
export function compareAssets(live, local) {
  const ok = [], missing = [], differ = [];
  for (const [path, hash] of [...live].sort(([a], [b]) => a.localeCompare(b))) {
    const want = local.get(path);
    if (want === undefined) missing.push(path);
    else if (want !== hash) differ.push(path);
    else ok.push(path);
  }
  return { ok, missing, differ };
}

/**
 * Walks from the pages' files through everything they refer to, fetching each once.
 * @param {string[]} start paths to begin with
 * @param {(path: string) => Promise<string | null>} readText a file's text, or null when it cannot be read as text
 * @param {number} [limit] stop after this many files (a runaway guard; the site has a few hundred)
 * @returns {Promise<string[]>} every path reached, in the order reached
 */
export async function crawlAssets(start, readText, limit = 2000) {
  const seen = new Set(start);
  const queue = [...start];
  while (queue.length && seen.size <= limit) {
    const path = queue.shift();
    if (!/\.(?:js|css)$/.test(path)) continue;
    const text = await readText(path);
    if (text === null) continue;
    for (const next of referencedAssets(text)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}
