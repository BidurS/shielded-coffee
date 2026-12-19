import { describe, expect, it } from 'vitest';
import { fmtFor } from '../shared/i18n/format';

// 2026-11-19 04:34:12 UTC
const TS = Date.UTC(2026, 10, 19, 4, 34, 12) / 1000;

describe('English formatting is what the site printed before translations', () => {
  const f = fmtFor('en');
  it('numbers', () => {
    expect(f.int(1234567)).toBe('1,234,567');
    expect(f.int(null)).toBe('—');
    expect(f.compact(9999)).toBe('9,999');
    expect(f.compact(12_345)).toBe('12.3K');
    expect(f.usd(1234.4)).toBe('$1,234');
    expect(f.usd(0.013032)).toBe('$0.01303');
    // The pre-translation formatter, verbatim: its exact output ("$2.5M" or "$2.50M") depends on the runtime's ICU.
    expect(f.usdCompact(2_500_000)).toBe(new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(2_500_000));
    expect(f.pct(12.345)).toBe('+12.3%');
    expect(f.pct(-3)).toBe('-3.0%');
    expect(f.units('1500000', 6)).toBe('1.5');
  });
  it('dates, always UTC', () => {
    expect(f.dateTime(TS)).toBe('2026-11-19 04:34:12 UTC');
    expect(f.asOf(TS)).toBe('Nov 19, 2026');
    expect(f.shortUtc(TS)).toMatch(/^Nov 19(, 2026)?, 04:34 UTC$/);
  });
  it('relative times and lists', () => {
    expect(f.ago(TS - 45, TS)).toBe('45s ago');
    expect(f.ago(TS - 3 * 3600 - 300, TS)).toBe('3h 5m ago');
    expect(f.duration(7500)).toBe('2h 5m');
    expect(f.list(['A', 'B', 'C'])).toBe('A, B and C');
    expect(f.list(['A'])).toBe('A');
  });
});

describe('other languages format through Intl', () => {
  it('Chinese', () => {
    const f = fmtFor('zh');
    expect(f.int(1234567)).toBe('1,234,567');
    expect(f.compact(12_345)).toBe('1.2万');
    expect(f.dateTime(TS)).toBe('2026/11/19 04:34:12 UTC');
    expect(f.ago(TS - 3 * 3600 - 300, TS)).toBe('3小时5分钟前');
    expect(f.list(['A', 'B', 'C'])).toBe('A、B和C');
  });
  it('Korean', () => {
    const f = fmtFor('ko');
    expect(f.compact(12_345)).toBe('1.2만');
    expect(f.ago(TS - 120, TS)).toBe('2분 전');
    expect(f.asOf(TS)).toContain('2026');
  });
  it('Vietnamese uses its own separators', () => {
    const f = fmtFor('vi');
    expect(f.int(1234567)).toBe('1.234.567');
    expect(f.dec(1.5, 1, 1)).toBe('1,5');
    expect(f.ago(TS - 86_400 * 2, TS)).toBe('2 ngày trước');
  });
  it('keep prices in US dollars', () => {
    for (const l of ['zh', 'ko', 'vi'] as const) expect(fmtFor(l).usd(1234)).toMatch(/US\$|\$/);
  });
});
