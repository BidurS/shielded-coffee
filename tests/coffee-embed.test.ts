import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COFFEE_LOOK_DEFAULT, COFFEE_STYLE_DEFAULT, EMBED_START } from '../src/lib/coffee-embed';
import { COFFEE_LABELS, COFFEE_LAYOUTS, COFFEE_SIZE_STYLE, coffeeFrame, normalizeCoffeeStyle, parseCoffeeStyle } from '../src/lib/widgets';

const read = (p: string) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const q = (s: string) => new URLSearchParams(s);

/**
 * The coffee button's redesign keeps every published snippet working: the same parameter names and
 * values, the same frame sizes, the same label ids (only their words changed), and an old snippet
 * with no ?layout= still draws the card it was made with.
 */
describe('coffee embed compatibility', () => {
  it('keeps the label ids old snippets carry', () => {
    expect([...COFFEE_LABELS]).toEqual(['tip', 'coffee', 'support', 'thanks', 'custom']);
    expect(parseCoffeeStyle(q('label=coffee')).label).toBe('coffee');
    expect(parseCoffeeStyle(q('label=custom&text=Hello')).text).toBe('Hello');
  });

  it('still reads a snippet with no layout as the card, at the old frame size', () => {
    const s = parseCoffeeStyle(q(''));
    expect(s.layout).toBe('card');
    expect(coffeeFrame(s).height).toBe(COFFEE_LAYOUTS.card.height.md);
  });

  it('keeps every frame size', () => {
    expect(COFFEE_LAYOUTS.button.height).toEqual({ sm: 52, md: 56, lg: 68 });
    expect(COFFEE_LAYOUTS.card.height).toEqual({ sm: 148, md: 156, lg: 176 });
    expect(COFFEE_LAYOUTS.link.height).toEqual({ sm: 32, md: 36, lg: 44 });
  });

  it('reads every old parameter as before', () => {
    const s = parseCoffeeStyle(q('layout=row&size=lg&icon=heart&align=center&note=0&via=0&theme=dark&accent=7c3aed&bg=transparent&radius=full'));
    expect(s).toMatchObject({ layout: 'row', size: 'lg', icon: 'heart', align: 'center', note: false, via: false, theme: 'dark', accent: '#7c3aed', bg: 'transparent', radius: 'full' });
  });

  it('makes new snippets a button on a light site, see-through', () => {
    expect(COFFEE_STYLE_DEFAULT.layout).toBe('button');
    expect(COFFEE_LOOK_DEFAULT).toMatchObject({ theme: 'light', bg: 'transparent' });
    const s = normalizeCoffeeStyle({ ...EMBED_START.base, ...EMBED_START.look });
    expect(s).toMatchObject({ layout: 'button', theme: 'light', bg: 'transparent' });
  });

  it('keeps the 13 px floor in the button text', () => {
    for (const z of Object.values(COFFEE_SIZE_STYLE)) expect(z.font).toBeGreaterThanOrEqual(13);
  });

  it('wires ?resize=1 into the coffee button and lets touch reach 44 px', () => {
    const src = read('pages/CoffeeButton.tsx');
    expect(src).toMatch(/const fit = query\.get\('resize'\) === '1';/);
    expect(src).toMatch(/useSizeReports\(fit, root\)/);
    // Under resize=1 the root has no min-height, so the frame can shrink to the content.
    expect(src).toMatch(/const fill = fit \? '' : 'min-h-screen'/);
    expect(src).not.toMatch(/className=\{?[`"]flex min-h-screen/);
    expect(src).toContain('min-h-(--h)');
    expect(src).toContain('pointer-coarse:min-h-11');
    expect(src).not.toMatch(/minHeight:/);
  });

  it('says "Send a coffee", not another product\'s phrase', () => {
    for (const lang of ['en', 'zh', 'ko', 'vi']) expect(read(`i18n/messages/${lang}/coffee.ts`)).not.toMatch(/buy me a coffee/i);
    expect(read('i18n/messages/en/coffee.ts')).toContain('"cof.e.label.coffee": "Send a coffee"');
  });
});
