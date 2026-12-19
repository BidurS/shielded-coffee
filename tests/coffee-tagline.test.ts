import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coffee as enCoffee } from '../src/i18n/messages/en/coffee';
import { coffee as koCoffee } from '../src/i18n/messages/ko/coffee';
import { coffee as viCoffee } from '../src/i18n/messages/vi/coffee';
import { coffee as zhCoffee } from '../src/i18n/messages/zh/coffee';

/** Shielded Coffee's tagline ("Get tipped. Keep your wallet to yourself."): in the app, in every language, and in the page head. */
const TAGLINE = 'Get tipped. Keep your wallet to yourself.';
const ROOT = join(__dirname, '..');
const SHELL = readFileSync(join(ROOT, 'index.html'), 'utf8');
const meta = (html: string, re: RegExp) => re.exec(html)?.[1];

describe('Shielded Coffee tagline', () => {
  it('is the English line and is translated, short and plain in every language', () => {
    expect(enCoffee['cof.tagline']).toBe(TAGLINE);
    for (const [lang, m] of Object.entries({ zh: zhCoffee, ko: koCoffee, vi: viCoffee })) {
      expect(m['cof.tagline'], lang).toBeTruthy();
      expect(m['cof.tagline'], lang).not.toBe(TAGLINE);
      expect(m['cof.tagline'], lang).not.toMatch(/[<{]/);
      expect(m['cof.tagline'].length, lang).toBeLessThanOrEqual(60);
    }
  });

  it('leads the title and meta description of the app shell', () => {
    expect(meta(SHELL, /<title>([^<]*)<\/title>/)).toBe(`Shielded Coffee: ${TAGLINE}`);
    const description = meta(SHELL, /<meta name="description" content="([^"]*)"/)!;
    expect(description.startsWith(TAGLINE)).toBe(true);
    expect(description.length).toBeLessThanOrEqual(160);
  });

  it('heads the builder', () => {
    const builder = readFileSync(join(ROOT, 'src', 'pages', 'Coffee.tsx'), 'utf8');
    const fn = builder.slice(builder.indexOf('export function CoffeeBuilder'));
    expect(fn.indexOf("t('cof.tagline')")).toBeGreaterThan(-1);
    expect(fn.indexOf("t('cof.tagline')")).toBeLessThan(fn.indexOf("t('cof.b.h1')}</h1>"));
  });
});
