import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
const FONT_HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit|fonts\.bunny/;

describe('fonts are served from this site', () => {
  it('no page asks a font host for anything, and no policy allows one', () => {
    expect(read('index.html')).not.toMatch(FONT_HOSTS);
    expect(read('public', '_headers')).not.toMatch(FONT_HOSTS);
    expect(read('src', 'csp.ts')).not.toMatch(FONT_HOSTS);
  });

  it('declares five local faces (variable sans in three scripts, mono 400 and 500), woff2 only', () => {
    const css = read('src', 'fonts.css');
    expect(css.match(/@font-face/g)).toHaveLength(5);
    expect(css).not.toMatch(/https?:\/\//);
    for (const u of css.match(/url\('([^']+)'\)/g) ?? []) expect(u).toMatch(/\.woff2'\)$/);
    expect(read('src', 'main.tsx')).toMatch(/import '\.\/fonts\.css';\nimport '\.\/index\.css';/);
  });
});
