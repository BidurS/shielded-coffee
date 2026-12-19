/**
 * After `tsc`: give every relative import in dist/ its file extension.
 *
 * The package is compiled with the repository's own shared/ code (rootDir '../..'), and shared/ is
 * written for bundlers (Vite): `import { CHAINS } from './chains'`. tsc keeps specifiers as they
 * are, so without this step dist/shared/*.d.ts would carry extensionless imports, which Node's ESM
 * loader rejects at run time and TypeScript rejects under `moduleResolution: node16 | nodenext`
 * (TS2835), leaving a consumer with `any` where the API's types should be. A specifier that
 * already ends in .js is left alone; a directory import becomes
 * `<dir>/index.js`, as Node would not guess it either.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]*)\2/g;

/**
 * The source with each relative specifier made explicit. `exists(path)` says whether a file is
 * there (relative to the importing file's directory), so the right one of `x.js` and `x/index.js` is picked.
 */
export function addExtensions(source, exists = () => true) {
  return source.replace(SPECIFIER, (whole, lead, quote, spec) => {
    if (/\.(?:m?js|cjs|json)$/.test(spec)) return whole;
    const target = !exists(`${spec}.js`) && exists(`${spec}/index.js`) ? `${spec}/index.js` : `${spec}.js`;
    return `${lead}${quote}${target}${quote}`;
  });
}

/** Every .js and .d.ts file under `dir`, rewritten in place. Returns how many changed. */
export function fixDir(dir) {
  let changed = 0;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      changed += fixDir(path);
      continue;
    }
    if (!/\.(?:js|d\.ts)$/.test(name)) continue;
    const before = readFileSync(path, 'utf8');
    const after = addExtensions(before, (spec) => existsSync(resolve(dirname(path), spec)));
    if (after !== before) {
      writeFileSync(path, after);
      changed++;
    }
  }
  return changed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  console.log(`fix-imports: ${fixDir(dist)} files given explicit extensions`);
}
