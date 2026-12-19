import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Shielded Coffee colour roles (src/index.css) exist in every theme, and the two that carry
 * accessibility promises hold them: control borders at 3:1 against the surface (WCAG 1.4.11), and
 * the light theme's "simulated" badge text at 4.5:1 on its own tint.
 */
const css = readFileSync(join(__dirname, '..', 'src', 'index.css'), 'utf8');

/** Every declaration under a selector, across all of its blocks in the file (later ones win). */
function declarations(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))) {
    for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(d[1], d[2].trim());
  }
  return out;
}

const THEMES = [':root', ':root:not([data-theme])', ':root[data-theme="dark"]', ':root[data-theme="dim"]', ':root[data-theme="aurora"]', ':root[data-theme="contrast"]'];
const ROLES = ['--field-line', '--slip-line', '--accent-tint', '--critical-soft', '--warning-soft', '--shadow-dock'];

function luminance(hex: string): number {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** Composites an `rgb(r g b / a)` tint over a hex background. */
function over(tint: string, bg: string): string {
  const m = tint.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/);
  if (!m) return tint;
  const a = Number(m[4]);
  const base = [0, 2, 4].map((i) => parseInt(bg.replace('#', '').slice(i, i + 2), 16));
  return `#${[1, 2, 3].map((i, j) => Math.round(Number(m[i]) * a + base[j] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}

describe('coffee design tokens', () => {
  it.each(THEMES)('%s defines every coffee role', (theme) => {
    const d = declarations(theme);
    for (const role of ROLES) expect(d.get(role), `${theme} ${role}`).toBeTruthy();
  });

  it.each(THEMES)('%s: control borders reach 3:1 against the surface', (theme) => {
    const own = declarations(theme);
    const root = declarations(':root');
    const surface = own.get('--surface') ?? root.get('--surface')!;
    const line = own.get('--field-line')!;
    expect(line).toMatch(/^#[0-9a-f]{6}$/i);
    expect(ratio(line, surface)).toBeGreaterThanOrEqual(3);
  });

  it('light "simulated" badges read at 4.5:1 on their tint', () => {
    const root = declarations(':root');
    expect(ratio(root.get('--sim')!, over(root.get('--sim-soft')!, root.get('--surface')!))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps a visible selected state in forced colours', () => {
    expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*\[role="radio"\]\[aria-checked="true"\][\s\S]*Highlight/);
  });

  it('exposes the roles to Tailwind', () => {
    for (const role of ['field-line', 'slip-line', 'accent-tint', 'critical-soft', 'warning-soft']) expect(css).toContain(`--color-${role}: var(--${role});`);
  });
});
