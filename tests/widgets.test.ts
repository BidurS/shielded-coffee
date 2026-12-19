import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coffeeEmbedUrl, contrastRatio, contrastText, embedQuery, normalizeAccent, parseCoffeeStyle, relativeLuminance } from '../src/lib/widgets';
import { embedPrefsAt } from '../src/lib/prefs-context';

/**
 * The tip button's shared option rules (src/lib/widgets.ts): accents, the hash-route query, contrast,
 * framing headers, and the pre-paint theme script (public/theme-boot.js). Ported from the Gnoma
 * Explorer's widget tests, keeping the parts that concern the coffee button.
 */
const O = 'https://exploreanoma.com';

describe('button options', () => {
  it('read accents as 3 or 6 hex digits, with or without # (or %23), and nothing else', () => {
    expect(['7c3aed', '#7C3AED', '%237c3aed', 'ABC', '#abc'].map(normalizeAccent)).toEqual(['#7c3aed', '#7c3aed', '#7c3aed', '#aabbcc', '#aabbcc']);
    expect(['red', '#12345', '1234567', 'url(x)', ';}', '#7c3aed80', 'rgb(0,0,0)', ' 7c3aed', '7c3aed;', '', undefined, 123].map(normalizeAccent)).toEqual(Array(12).fill(undefined));
    // In the address: six lower-case digits, no '#', which would cut the address at the fragment.
    expect(coffeeEmbedUrl(O, 'PAYLOAD', { accent: '#ABC' })).toBe(`${O}/embed/coffee?accent=aabbcc#PAYLOAD`);
    expect(parseCoffeeStyle(new URLSearchParams('accent=%237c3aed')).accent).toBe('#7c3aed');
  });

  it('read options from the hash route on the IPFS copy', () => {
    expect(embedQuery({ search: '?theme=dark', hash: '' }).get('theme')).toBe('dark');
    expect(embedQuery({ search: '', hash: '#/embed/coffee?theme=dark&accent=abc#PAYLOAD' }).get('accent')).toBe('abc');
    expect(embedQuery({ search: '', hash: '#/embed/coffee?theme=dark#PAYLOAD?theme=light' }).get('theme')).toBe('dark');
    // A fragment that is only a page (not a hash route) carries no options.
    expect([...embedQuery({ search: '', hash: '#abc?theme=dark' }).keys()]).toEqual([]);
  });

});

describe('contrast', () => {
  it('computes WCAG luminance and ratios', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
    expect(relativeLuminance('#000')).toBe(0);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 6);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#0000ff', '#ffffff')).toBeCloseTo(8.59, 2);
    expect(contrastRatio('#1f4fd8', '#ffffff')).toBeGreaterThan(4.5);
    expect(contrastRatio('red', '#fff')).toBeNaN();
  });

  it('picks black or white text that reads at least 4.5:1 on any accent', () => {
    for (const c of ['#777777', '#ffff00', '#0000ff', '#000080', '#ffffff', '#000000', '#7c3aed', '#5fe3c0', '#808080', '#767676']) {
      expect(contrastRatio(c, contrastText(c)), c).toBeGreaterThanOrEqual(4.5);
    }
    expect([contrastText('#ffff00'), contrastText('#000080'), contrastText('#ffffff'), contrastText('#000000')]).toEqual(['#000000', '#ffffff', '#000000', '#ffffff']);
    // Exhaustively over a grid of colours.
    for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
      const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
      expect(contrastRatio(hex, contrastText(hex))).toBeGreaterThanOrEqual(4.58);
    }
  });
});

describe('framing', () => {
  const rules = headerRules(readFileSync(join(__dirname, '..', 'public', '_headers'), 'utf8'));

  it('denies framing by other sites for every page', () => {
    const all = rules.get('/*') ?? [];
    expect(all).toContain('X-Frame-Options: SAMEORIGIN');
    // A frame-ancestors directive here could not be lifted for the widgets (a second CSP header is intersected, not replaced).
    expect(all.find((h) => h.startsWith('Content-Security-Policy:'))).not.toMatch(/frame-ancestors/);
  });

  it('lifts it for /embed/* alone', () => {
    const lifted = [...rules].filter(([, hs]) => hs.includes('! X-Frame-Options')).map(([path]) => path);
    expect(lifted).toEqual(['/embed/*']);
    expect(rules.get('/embed/*')).toContain('Cross-Origin-Resource-Policy: cross-origin');
  });
});

describe('look detection', () => {
  // public/theme-boot.js, run against a location: the data-theme and data-density it sets.
  const prepaint = readFileSync(join(__dirname, '..', 'public', 'theme-boot.js'), 'utf8');
  const runPrepaint = (loc: { pathname: string; search: string; hash: string }, saved: Record<string, string> = {}) => {
    const dataset: Record<string, string> = {};
    new Function('location', 'localStorage', 'document', 'URLSearchParams', prepaint)(loc, { getItem: (k: string) => saved[k] ?? null }, { documentElement: { dataset } }, URLSearchParams);
    return dataset;
  };

  it('read a widget\'s theme and density the same way before and after first paint, on every route', () => {
    const cases = [
      { pathname: '/embed/coffee', search: '?theme=dark&density=compact', hash: '' },
      { pathname: '/', search: '', hash: '#/embed/coffee?theme=dim&density=compact' },
      { pathname: '/ipfs/bafyx/', search: '', hash: '#/embed/coffee?theme=dark&density=compact' },
      { pathname: '/ipfs/bafyx/', search: '', hash: '#/embed/coffee?theme=aurora&preview=1#PAYLOAD?theme=light' },
      { pathname: '/', search: '', hash: '#/embed/coffee?theme=dim#PAYLOAD' },
      { pathname: '/embed/coffee', search: '', hash: '#PAYLOAD' },
    ];
    for (const loc of cases) {
      const prefs = embedPrefsAt(loc);
      const q = embedQuery(loc);
      expect(prefs, JSON.stringify(loc)).not.toBeNull();
      expect(prefs!.theme, JSON.stringify(loc)).toBe(q.get('theme') ?? 'system');
      expect(prefs!.density).toBe(q.get('density') === 'compact' ? 'compact' : 'comfortable');
      const ds = runPrepaint(loc, { 'gnoma:theme': 'contrast', 'gnoma:density': 'compact' });
      expect(ds.theme, JSON.stringify(loc)).toBe(prefs!.theme === 'system' ? undefined : prefs!.theme);
      expect(ds.density, JSON.stringify(loc)).toBe(prefs!.density === 'compact' ? 'compact' : undefined);
    }
    // Not a widget: the saved choice, in both places.
    expect(embedPrefsAt({ pathname: '/coffee', search: '?theme=dark', hash: '' })).toBeNull();
    expect(embedPrefsAt({ pathname: '/', search: '', hash: '#/coffee?theme=dark' })).toBeNull();
    expect(runPrepaint({ pathname: '/coffee', search: '?theme=dark', hash: '' }, { 'gnoma:theme': 'contrast' }).theme).toBe('contrast');
  });
});

/** public/_headers as path rule → header lines (comments dropped). */
function headerRules(text: string): Map<string, string[]> {
  const rules = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of text.split('\n')) {
    if (/^\s*#/.test(line) || !line.trim()) continue;
    if (!/^\s/.test(line)) rules.set(line.trim(), (current = []));
    else current?.push(line.trim());
  }
  return rules;
}

describe('framing', () => {
  const rules = headerRules(readFileSync(join(__dirname, '..', 'public', '_headers'), 'utf8'));

  it('denies framing by other sites for every page', () => {
    const all = rules.get('/*') ?? [];
    expect(all).toContain('X-Frame-Options: SAMEORIGIN');
    // A frame-ancestors directive here could not be lifted for the widgets (a second CSP header is intersected, not replaced).
    expect(all.find((h) => h.startsWith('Content-Security-Policy:'))).not.toMatch(/frame-ancestors/);
  });

  it('lifts it for /embed/* alone', () => {
    const lifted = [...rules].filter(([, hs]) => hs.includes('! X-Frame-Options')).map(([path]) => path);
    expect(lifted).toEqual(['/embed/*']);
    expect(rules.get('/embed/*')).toContain('Cross-Origin-Resource-Policy: cross-origin');
  });
});

