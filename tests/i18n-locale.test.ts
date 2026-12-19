import { describe, expect, it } from 'vitest';
import { localeOf, stripLocale, withLocale } from '../shared/i18n/locales';

describe('language prefixes', () => {
  it('read the language off a path, English when there is none', () => {
    expect(localeOf('/zh')).toBe('zh');
    expect(localeOf('/ko/txs')).toBe('ko');
    expect(localeOf('/VI/status')).toBe('vi');
    expect(localeOf('/txs')).toBe('en');
    expect(localeOf('/zhx')).toBe('en');
    expect(localeOf('/zh-hans')).toBe('en');
  });

  it('strip and add the prefix without touching the rest', () => {
    expect(stripLocale('/zh')).toBe('/');
    expect(stripLocale('/zh/')).toBe('/');
    expect(stripLocale('/zh/tx/0xAB?x=1')).toBe('/tx/0xAB?x=1');
    expect(stripLocale('/zh?x=1')).toBe('/?x=1');
    expect(withLocale('/', 'zh')).toBe('/zh');
    expect(withLocale('/txs', 'ko')).toBe('/ko/txs');
    expect(withLocale('/vi/txs', 'en')).toBe('/txs');
    expect(withLocale('/zh/txs', 'vi')).toBe('/vi/txs');
    expect(withLocale('/?q=1', 'zh')).toBe('/zh?q=1');
  });
});
