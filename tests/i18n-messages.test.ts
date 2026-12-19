import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/messages/en';
import { ko } from '../src/i18n/messages/ko';
import { vi } from '../src/i18n/messages/vi';
import { zh } from '../src/i18n/messages/zh';
import { coffeeMessages } from '../src/i18n/lazy/coffee';
import { walletPayMessages } from '../src/i18n/lazy/walletpay';
import { agentTipMessages } from '../src/i18n/lazy/agenttip';
import { GLOSSARY_EXEMPT, PROTECTED, TERMS } from '../shared/i18n/glossary';
import { parse, shape, type Shape } from '../shared/i18n/icu';
import type { TranslatedLocale } from '../shared/i18n/locales';

/**
 * Every translation must say the same thing structurally as the English it translates: the same
 * keys, the same arguments, plural/select arguments and rich-text tags, the same protected names
 * and the glossary's rendering of Anoma's terms.
 */
/** Tables that ship in a page's own chunk (src/i18n/lazy.ts): checked with the rest, as one set. */
const LAZY = [coffeeMessages, walletPayMessages, agentTipMessages];
const LANGS: Record<TranslatedLocale, Record<string, string>> = {
  zh: Object.assign({}, zh, ...LAZY.map((t) => t.zh)),
  ko: Object.assign({}, ko, ...LAZY.map((t) => t.ko)),
  vi: Object.assign({}, vi, ...LAZY.map((t) => t.vi)),
};
const EN = Object.assign({}, en, ...LAZY.map((t) => t.en)) as Record<string, string>;

describe('chunk-local message tables', () => {
  it('never reuse a key of the main messages or of one another', () => {
    const seen = new Set(Object.keys(en));
    for (const t of LAZY) for (const k of Object.keys(t.en)) {
      expect(seen.has(k), k).toBe(false);
      seen.add(k);
    }
  });
});
const sorted = (s: Set<string>) => [...s].sort();
const shapeOf = (src: string): Shape => shape(parse(src));

describe('English messages', () => {
  it('all parse', () => {
    for (const [k, v] of Object.entries(EN)) expect(() => parse(v), k).not.toThrow();
  });
});

describe.each(Object.entries(LANGS))('%s messages', (lang, msgs) => {
  it('have exactly the English keys', () => {
    expect(Object.keys(msgs).sort()).toEqual(Object.keys(EN).sort());
  });

  it('all parse', () => {
    for (const [k, v] of Object.entries(msgs)) expect(() => parse(v), `${lang} ${k}`).not.toThrow();
  });

  it('use the same arguments, plural and select arguments and tags as English', () => {
    for (const [k, v] of Object.entries(msgs)) {
      const a = shapeOf(EN[k]);
      const b = shapeOf(v);
      expect({ k, args: sorted(b.args), plurals: sorted(b.plurals), selects: sorted(b.selects), tags: sorted(b.tags) }).toEqual({
        k,
        args: sorted(a.args),
        plurals: sorted(a.plurals),
        selects: sorted(a.selects),
        tags: sorted(a.tags),
      });
    }
  });

  it('keep names, symbols and protocol terms of art untranslated', () => {
    for (const [k, v] of Object.entries(msgs)) {
      for (const name of PROTECTED) if (EN[k].includes(name)) expect(v, `${lang} ${k}: ${name}`).toContain(name);
      // Hex, API paths and code in the English stay byte for byte.
      for (const code of EN[k].match(/0x[0-9a-f…]+|\/api\/v2\/[\w/{}.-]+|\/(?:watch|list|unwatch|settings|test|stop|pause|resume)\b|x-gnoma-signature|HMAC-SHA256|emergencyStop\(\)|VERSION\(\)/g) ?? [])
        expect(v, `${lang} ${k}: ${code}`).toContain(code);
    }
  });

  it("render Anoma's terms as the glossary does", () => {
    const misses: string[] = [];
    for (const [k, v] of Object.entries(msgs)) {
      if (GLOSSARY_EXEMPT.has(k)) continue;
      for (const term of TERMS) {
        if (!term.en.test(EN[k])) continue;
        const ok = term.tr[lang as TranslatedLocale].forms.some((f: string) => v.toLowerCase().includes(f.toLowerCase())) || term.en.test(v);
        if (!ok) misses.push(`${k} (${term.id})`);
      }
    }
    expect(misses).toEqual([]);
  });

  it('are not left in English by accident', () => {
    // A few strings are legitimately the same in every language: names, formats and terms of art.
    const SAME_OK = new Set(['cof.title', 'cof.shell.name', 'cof.b.count', 'cof.e.via', 'cof.copyWhat.address', 'cof.b.pageSummary', 'cof.b.markdown', 'cof.b.token', 'cof.w.beta', 'cof.ls.ensPh', 'cof.agent.label']);
    const same = Object.keys(EN).filter((k) => msgs[k] === EN[k] && !SAME_OK.has(k));
    expect(same).toEqual([]);
  });
});
