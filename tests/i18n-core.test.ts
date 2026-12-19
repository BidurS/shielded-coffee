import { describe, expect, it } from 'vitest';
import { createT } from '../src/i18n/core';
import { ko } from '../src/i18n/messages/ko';
import { zh } from '../src/i18n/messages/zh';
import { IcuError, parse, render } from '../shared/i18n/icu';

describe('the ICU subset', () => {
  it('renders values, plurals with #, selects and =N options', () => {
    const n = parse('{n, plural, =0 {none} one {# item} other {# items}} on {chain}');
    expect(render(n, { n: 0, chain: 'Base' }, 'en').join('')).toBe('none on Base');
    expect(render(n, { n: 1, chain: 'Base' }, 'en').join('')).toBe('1 item on Base');
    expect(render(n, { n: 12345, chain: 'Base' }, 'en').join('')).toBe('12,345 items on Base');
    const s = parse('{per, select, day {per day} other {per period}}');
    expect(render(s, { per: 'day' }, 'en').join('')).toBe('per day');
    expect(render(s, { per: 'twoWeeks' }, 'en').join('')).toBe('per period');
  });

  it('formats a number value in the language and leaves a string value as it is', () => {
    expect(render(parse('{n} blocks'), { n: 1234567 }, 'en').join('')).toBe('1,234,567 blocks');
    expect(render(parse('{n} blocks'), { n: '0x12' }, 'zh').join('')).toBe('0x12 blocks');
  });

  it('hands tags to the caller, never as HTML', () => {
    type Tag = { name: string; kids: unknown[] };
    const out = render<Tag>(parse('see <link>the {page}</link> or <b/>'), { page: 'docs' }, 'en', (name, kids) => ({ name, kids }));
    expect(out).toEqual(['see ', { name: 'link', kids: ['the docs'] }, ' or ', { name: 'b', kids: [] }]);
    expect(render(parse('<b>x</b>'), {}, 'en').join('')).toBe('x');
  });

  it("quotes braces and tags with an apostrophe; a plain apostrophe is literal", () => {
    expect(render(parse("Anoma's '{'n'}' ''ok''"), {}, 'en').join('')).toBe("Anoma's {n} 'ok'");
  });

  it('rejects malformed messages', () => {
    for (const bad of ['{n', '{n, plural, one {x}}', '<a>x', 'a}', '{n, date}']) expect(() => parse(bad), bad).toThrow(IcuError);
  });

  it('shows a missing value as its name instead of dropping it', () => {
    expect(render(parse('to {who}'), {}, 'en').join('')).toBe('to {who}');
  });
});

describe('t()', () => {
  it('translates, and falls back to English for a key the language lacks', () => {
    const t = createT('zh', { 'cof.title': '屏蔽咖啡' } as never);
    expect(t('cof.title')).toBe('屏蔽咖啡');
    expect(t('cof.b.realMoney')).toBe('Payments are real and final. Try a small amount first.');
    expect(t.dyn('no.such.key')).toBe('no.such.key');
    expect(t.has('cof.b.realMoney')).toBe(true);
    expect(t.has('no.such.key')).toBe(false);
  });

  it('formats numbers in the language', () => {
    expect(createT('en', null)('cof.b.count', { n: 1200, max: 2000 })).toBe('1,200 / 2,000');
    expect(createT('zh', zh)('cof.b.count', { n: 3, max: 40 })).toBe('3 / 40');
  });

  it('never touches names, addresses or symbols passed as values', () => {
    const what = `0x${'ab'.repeat(20)}`;
    expect(createT('zh', zh)('cof.copiedWhat', { what })).toBe(`已复制：${what}`);
    expect(createT('ko', ko)('cof.p.title', { name: '{x} <b>' })).toBe('{x} <b>에게 비공개로 후원하기');
  });
});
