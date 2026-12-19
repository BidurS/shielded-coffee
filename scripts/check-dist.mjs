#!/usr/bin/env node
/**
 * After a build: the checks that only make sense on built files.
 *  - every HTML file runs no inline script (the payment-page policy in public/_headers allows none:
 *    it carries no 'unsafe-inline' and no hashes) and loads scripts only from its own origin;
 *  - the build carries _headers with the payment-page policy, and build.json.
 *   node scripts/check-dist.mjs [dist]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
const problems = [];
const html = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? html(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : []));

for (const file of html(dist)) {
  const text = readFileSync(file, 'utf8');
  for (const [tag, attrs, body] of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;
    const src = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!src && body.trim()) problems.push(`${file}: inline script ${tag.slice(0, 60)}…`);
    if (src && /^(https?:)?\/\//i.test(src)) problems.push(`${file}: script from another origin: ${src}`);
  }
}
if (!existsSync(join(dist, 'build.json'))) problems.push('no build.json');
const headers = existsSync(join(dist, '_headers')) ? readFileSync(join(dist, '_headers'), 'utf8') : '';
if (!/script-src 'self' 'wasm-unsafe-eval'/.test(headers)) problems.push('no payment-page policy in _headers');
if (/unsafe-inline'[^;]*;?/.test(headers.split('\n').filter((l) => /script-src/.test(l)).map((l) => /script-src [^;]*/.exec(l)?.[0] ?? '').join('\n'))) problems.push("'unsafe-inline' in a script-src");

if (problems.length) {
  for (const p of problems) console.error(`check-dist: ${p}`);
  process.exit(1);
}
console.log(`check-dist: ${dist} runs no inline script and carries the payment-page policy`);
