#!/usr/bin/env node
/**
 * Is a deployment serving exactly the code its commit builds to? A served file that was swapped, a
 * script added to a page, or a payment page's policy loosened (a compromised deploy pipeline, host
 * account or edge Worker) fails this check, so tampering with what people run is noticed.
 *
 *   npm run build                                   a fresh build of the commit the site claims (build.json)
 *   node scripts/verify-live.mjs --base https://tips.example.org [--dist dist] [--sha <commit>] [--static]
 *   node scripts/verify-live.mjs --ipfs --base https://<name>.eth.limo --dist dist-ipfs --sha <commit>
 *
 * --base is required: there is no default host. --static checks a plain static host that applies
 * public/_headers as written (every matching rule's policy must be served); without it the payment
 * pages are expected the way an edge Worker running src/csp.ts serves them (the strict rule alone,
 * script-src pinned to <origin>/assets/, 'wasm-unsafe-eval' on the tip page only), which is how
 * exploreanoma.com serves them.
 *
 * Reads / and every Shielded Coffee page (/coffee, /labs/coffee, /embed/coffee in each language),
 * each payment page twice: as a plain visit and as a visitor arriving from a link on another site
 * (how shared tip links arrive), both with a browser's headers, so a server answering the checker
 * differently has to try harder. No redirect is followed: a page or file that redirects fails.
 * For each page:
 * - its HTML may load only files of the build (fonts are self-hosted), and has no <base>, refresh
 *   or frames; no analytics beacon or other third-party script.
 *   An inline script without one of the build's hashes (this build has none) fails where the build's
 *   policies are not served (and always on the IPFS copy, which has none); where they are, the
 *   browser blocks it, so it is listed only;
 * - its Content-Security-Policy must contain each policy the build's _headers gives it (skipped with
 *   --ipfs: a gateway does not serve _headers);
 * then every file the pages load, every chunk those refer to, and every script at the top of the
 * build (/theme-boot.js) are downloaded and compared, sha256 against sha256, with the build.
 * Exit 1 on any difference, or when build.json names another commit than the build (or than --sha).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { checkPage, compareAssets, crawlAssets, expectedPolicies, headerRules, missingPolicies, PAYMENT_PAGE, policyChange, PAYMENT_PAGES } from './lib/verify-live.mjs';

const arg = (flag, fallback) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : fallback; };
const ipfs = process.argv.includes('--ipfs');
const staticHost = process.argv.includes('--static');
const baseArg = arg('--base', null);
if (!baseArg || !/^https?:\/\//.test(baseArg)) {
  console.error('verify-live: --base <https://host> is required (there is no default host)');
  process.exit(2);
}
const base = baseArg.replace(/\/+$/, '');
const dist = resolve(arg('--dist', join(new URL('..', import.meta.url).pathname, ipfs ? 'dist-ipfs' : 'dist')));
const wantSha = arg('--sha', null);
// The IPFS copy routes by hash: every page is its index.html.
const PAGES = ipfs ? ['/'] : ['/', ...PAYMENT_PAGES];
const origin = new URL(base).origin;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (msg) => { console.error(`verify-live: ${msg}`); process.exit(1); };

// A current desktop Chrome, as far as the headers go. Node's fetch() rewrites Sec-Fetch-Mode, so
// requests go out through https.request, which sends exactly these and follows no redirect.
const BROWSER = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept-language': 'en-US,en;q=0.9',
  'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"macOS"',
};
const DOCUMENT = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-user': '?1', 'upgrade-insecure-requests': '1' };
const VISITS = {
  direct: { ...DOCUMENT, 'sec-fetch-site': 'none' },
  // Arriving from a post on another site, the way a shared tip link is opened.
  'from a link': { ...DOCUMENT, 'sec-fetch-site': 'cross-site', referer: 'https://t.co/' },
};
const subresource = (path) => /\.css$/.test(path)
  ? { accept: 'text/css,*/*;q=0.1', 'sec-fetch-dest': 'style', 'sec-fetch-mode': 'no-cors', 'sec-fetch-site': 'same-origin', referer: `${base}/` }
  // The wallet panel's WebAssembly, as WebAssembly.instantiateStreaming(fetch(…)) asks for it.
  : /\.wasm$/.test(path)
    ? { accept: '*/*', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin', referer: `${base}/`, origin }
    : { accept: '*/*', 'sec-fetch-dest': 'script', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin', referer: `${base}/`, origin };

function get(path, headers) {
  return new Promise((done, reject) => {
    const request = base.startsWith('http:') ? httpRequest : httpsRequest;
    const req = request(`${base}${path}`, { headers: { ...BROWSER, ...headers }, timeout: 20_000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        try {
          let bytes = Buffer.concat(chunks);
          const enc = String(res.headers['content-encoding'] ?? '').trim();
          if (enc === 'gzip') bytes = gunzipSync(bytes);
          else if (enc === 'br') bytes = brotliDecompressSync(bytes);
          else if (enc === 'deflate') bytes = inflateSync(bytes);
          const status = res.statusCode ?? 0;
          const one = (h) => (Array.isArray(h) ? h.join(', ') : h ?? null);
          done({ ok: status >= 200 && status < 300, status, type: String(res.headers['content-type'] ?? ''), csp: one(res.headers['content-security-policy']), location: one(res.headers.location), bytes });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end();
  });
}
const status = (res) => `HTTP ${res.status}${res.location ? ` → ${res.location}` : ''} ${res.type}`;

// The commit the site says it runs, against the commit the local build came from (and the one asked for).
if (!existsSync(join(dist, 'build.json'))) fail(`no build in ${dist}: run npm run build${ipfs ? ':ipfs' : ''} first`);
const localSha = JSON.parse(readFileSync(join(dist, 'build.json'), 'utf8')).sha;
const claimed = await get('/build.json', { accept: 'application/json', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin' }).catch((e) => fail(`${base}/build.json: ${e.message}`));
if (!claimed.ok) fail(`${base}/build.json: ${status(claimed)}`);
const liveSha = JSON.parse(claimed.bytes.toString('utf8')).sha;
console.log(`verify-live: ${base} says it runs ${liveSha}; the build in ${dist} is ${localSha}`);
if (wantSha && liveSha !== wantSha) fail(`the site now claims ${liveSha}, not ${wantSha} as it did a moment ago (a deploy in between?): run this again`);
if (liveSha !== localSha) fail(`the site claims ${liveSha} but the build is ${localSha}: build the claimed commit (git checkout ${liveSha}) and run this again`);

// What the build allows: its files, the outside URLs its own pages load, its inline-script hashes, its header rules.
const isFile = (path) => {
  if (path.includes('..') || path.endsWith('/')) return false;
  let file;
  try {
    file = join(dist, decodeURIComponent(path));
  } catch {
    return false;
  }
  return file.startsWith(dist) && existsSync(file) && statSync(file).isFile() && !/\.html$/.test(file) && !/\/_headers$|\/_redirects$/.test(file);
};
const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'assets' ? [] : htmlFiles(join(dir, e.name))) : e.name.endsWith('.html') ? [join(dir, e.name)] : []));
const external = new Set();
for (const file of htmlFiles(dist)) {
  const html = readFileSync(file, 'utf8');
  for (const [, value] of html.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    if (/^https:\/\//.test(value) && new URL(value).origin !== origin) external.add(new URL(value).href);
  }
}
const headersText = existsSync(join(dist, '_headers')) ? readFileSync(join(dist, '_headers'), 'utf8') : '';
// This build runs no inline script (scripts/check-dist.mjs), so usually there are no hashes: any inline script on a page is then reported.
const hashes = new Set(headersText.match(/'sha256-[A-Za-z0-9+/=]+'/g) ?? []);
if (!ipfs && !headersText) fail(`no _headers in ${dist}: not a finished build`);
const rules = headerRules(headersText);

const problems = [];
const notes = [];
const start = new Set();
for (const page of PAGES) {
  const payment = PAYMENT_PAGE.test(page);
  for (const [visit, headers] of Object.entries(payment ? VISITS : { direct: VISITS.direct })) {
    const at = `${base}${page} (${visit})`;
    const res = await get(page, headers).catch((e) => fail(`${at}: ${e.message}`));
    if (!res.ok || !res.type.includes('text/html')) {
      problems.push(`${at}: ${status(res)}`);
      continue;
    }
    const { problems: found, files, inline } = checkPage(res.bytes.toString('utf8'), { origin, pageUrl: `${base}${page}`, isFile, external, hashes, beacon: false });
    found.forEach((p) => problems.push(`${at}: ${p}`));
    if (!files.some((f) => f.startsWith('/assets/'))) problems.push(`${at}: loads no /assets/ file: not the app's page`);
    files.forEach((p) => start.add(p));
    const unpoliced = ipfs ? ['no policy on the IPFS copy'] : missingPolicies(res.csp, expectedPolicies(rules, page, origin, { worker: !staticHost }));
    if (!ipfs) for (const p of unpoliced) problems.push(`${at}: served without the policy ${p.slice(0, 60)}…: ${policyChange(res.csp, p)}`);
    // An inline script without the build's hash is blocked by the build's policies; where they are in force it is only noted.
    for (const p of inline) (unpoliced.length ? problems : notes).push(`${at}: ${p}`);
  }
}
// Scripts at the top of the build: /theme-boot.js runs on every page before first paint.
for (const f of readdirSync(dist)) if (/\.m?js$/.test(f)) start.add(`/${f}`);

// Each file is fetched once: its hash is taken and, for scripts and stylesheets, its text crawled.
const live = new Map();
const fetched = new Map();
async function fetchAsset(path) {
  if (!fetched.has(path)) {
    fetched.set(path, (async () => {
      try {
        const res = await get(path, subresource(path));
        // A missing hashed file falls back to the app's index.html with a 200: an HTML answer is not the file.
        if (!res.ok || res.type.includes('text/html')) {
          problems.push(`${path}: ${status(res)}`);
          return null;
        }
        live.set(path, sha256(res.bytes));
        return res.bytes.toString('utf8');
      } catch (e) {
        problems.push(`${path}: ${e.message}`);
        return null;
      }
    })());
  }
  return fetched.get(path);
}
const reached = await crawlAssets([...start], fetchAsset);
await Promise.all(reached.map(fetchAsset));

const local = new Map([...live.keys()].filter(isFile).map((p) => [p, sha256(readFileSync(join(dist, p)))]));
const { ok, missing, differ } = compareAssets(live, local);
console.log(`verify-live: ${PAGES.length} page(s) load ${start.size} file(s) directly, ${reached.length} in all; ${ok.length} match the build`);
for (const p of missing) console.error(`  NOT IN BUILD  ${p}`);
for (const p of differ) console.error(`  DIFFERENT     ${p} (live ${live.get(p).slice(0, 12)}…, build ${local.get(p).slice(0, 12)}…)`);
for (const p of notes) console.log(`  BLOCKED       ${p} (the served policy stops it)`);
for (const p of problems) console.error(`  PROBLEM       ${p}`);
if (missing.length || differ.length || problems.length) fail(`${missing.length} file(s) not in the build, ${differ.length} different, ${problems.length} other problem(s)`);
console.log('verify-live: every page runs only the build of the claimed commit, byte for byte, under its policies');
