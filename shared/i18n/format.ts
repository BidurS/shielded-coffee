/**
 * Numbers and dates in a language, all through Intl. The same code runs in the app and the tests
 * (which pin the English output). Shared with Gnoma Explorer, so it has formatters the coffee pages
 * do not use. Times are always UTC and say so. Hashes, addresses, ENS names and token symbols
 * are never passed through a formatter; prices are always US dollars, never converted.
 */
import { LOCALE_META, type Locale } from './locales';

export interface Fmt {
  locale: Locale;
  int: (n: number | null | undefined) => string;
  compact: (n: number) => string;
  usd: (n: number) => string;
  usdCompact: (n: number) => string;
  /** Signed percentage, e.g. +12.3%. */
  pct: (n: number, digits?: number) => string;
  /** A plain decimal number with up to `max` fraction digits. */
  dec: (n: number, max?: number, min?: number) => string;
  /** Base-unit integer string → human amount. */
  units: (amount: string | null | undefined, decimals: number, maxFrac?: number) => string;
  /** Full UTC date and time, e.g. 2026-11-19 04:34:12 UTC. */
  dateTime: (ts: number) => string;
  /** "Oct 7, 2025", in UTC. */
  asOf: (ts: number) => string;
  /** A UTC day number (days since the epoch). */
  day: (day: number, opts?: Intl.DateTimeFormatOptions) => string;
  /** Compact UTC timestamp for tables: "Sep 27, 04:34 UTC" (year shown when not the current one). */
  shortUtc: (ts: number) => string;
  /** Compact "3h 5m ago". */
  ago: (ts: number, now?: number) => string;
  /** A duration in seconds, compact: "45s", "3m", "2h 5m", "4d". */
  duration: (s: number) => string;
  /** "A, B and C". */
  list: (items: string[], type?: 'conjunction' | 'disjunction') => string;
}

/** Relative-time words per language; the compact shape ("3h 5m ago") survives in each. */
const AGO: Record<Locale, { s: string; m: string; hm: string; d: string; mo: string; y: string }> = {
  en: { s: '{n}s ago', m: '{n}m ago', hm: '{h}h {m}m ago', d: '{n}d ago', mo: '{n}mo ago', y: '{n}y ago' },
  zh: { s: '{n}秒前', m: '{n}分钟前', hm: '{h}小时{m}分钟前', d: '{n}天前', mo: '{n}个月前', y: '{n}年前' },
  ko: { s: '{n}초 전', m: '{n}분 전', hm: '{h}시간 {m}분 전', d: '{n}일 전', mo: '{n}개월 전', y: '{n}년 전' },
  vi: { s: '{n} giây trước', m: '{n} phút trước', hm: '{h} giờ {m} phút trước', d: '{n} ngày trước', mo: '{n} tháng trước', y: '{n} năm trước' },
};
const DUR: Record<Locale, { s: string; m: string; h: string; hm: string; d: string }> = {
  en: { s: '{n}s', m: '{n}m', h: '{n}h', hm: '{h}h {m}m', d: '{n}d' },
  zh: { s: '{n}秒', m: '{n}分钟', h: '{n}小时', hm: '{h}小时{m}分钟', d: '{n}天' },
  ko: { s: '{n}초', m: '{n}분', h: '{n}시간', hm: '{h}시간 {m}분', d: '{n}일' },
  vi: { s: '{n} giây', m: '{n} phút', h: '{n} giờ', hm: '{h} giờ {m} phút', d: '{n} ngày' },
};
const fill = (s: string, v: Record<string, number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k]));

const cache = new Map<Locale, Fmt>();

export function fmtFor(locale: Locale): Fmt {
  const hit = cache.get(locale);
  if (hit) return hit;
  const tag = LOCALE_META[locale].intl;
  const en = locale === 'en';
  const intFmt = new Intl.NumberFormat(tag);
  const compactFmt = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 });
  const usdFmt = new Intl.NumberFormat(tag, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  // Sub-dollar amounts keep four significant digits: $0.01303.
  const usdSmallFmt = new Intl.NumberFormat(tag, { style: 'currency', currency: 'USD', maximumSignificantDigits: 4 });
  const usdCompactFmt = new Intl.NumberFormat(tag, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
  const decCache = new Map<string, Intl.NumberFormat>();
  const dec = (n: number, max = 2, min = 0) => {
    const k = `${max}:${min}`;
    let f = decCache.get(k);
    if (!f) decCache.set(k, (f = new Intl.NumberFormat(tag, { maximumFractionDigits: max, minimumFractionDigits: min })));
    return f.format(n);
  };
  const pctCache = new Map<number, Intl.NumberFormat>();
  const timeFmt = new Intl.DateTimeFormat(en ? 'en-GB' : tag, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' });
  const fullFmt = new Intl.DateTimeFormat(tag, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC', hourCycle: 'h23' });
  const listCache = new Map<string, Intl.ListFormat>();
  const ago = AGO[locale];
  const dur = DUR[locale];
  const f: Fmt = {
    locale,
    int: (n) => (n === null || n === undefined ? '—' : intFmt.format(n)),
    compact: (n) => (Math.abs(n) < 10_000 ? intFmt.format(n) : compactFmt.format(n)),
    usd: (n) => (Math.abs(n) >= 1 ? usdFmt.format(n) : usdSmallFmt.format(n)),
    usdCompact: (n) => usdCompactFmt.format(n),
    pct: (n, digits = 1) => {
      if (en) return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
      let p = pctCache.get(digits);
      if (!p) pctCache.set(digits, (p = new Intl.NumberFormat(tag, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: 'exceptZero' })));
      return p.format(n / 100);
    },
    dec,
    units: (amount, decimals, maxFrac = 4) => {
      if (!amount) return '—';
      const v = unitsToNumber(amount, decimals);
      if (v === 0) return '0';
      if (Math.abs(v) >= 1_000_000) return compactFmt.format(v);
      return v.toLocaleString(tag, { maximumFractionDigits: v >= 100 ? 2 : maxFrac });
    },
    dateTime: (ts) => (en ? new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : `${fullFmt.format(new Date(ts * 1000))} UTC`),
    asOf: (ts) => new Date(ts * 1000).toLocaleDateString(tag, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
    day: (day, opts = { month: 'short', day: 'numeric' }) => new Date(day * 86_400_000).toLocaleDateString(tag, { ...opts, timeZone: 'UTC' }),
    shortUtc: (ts) => {
      const d = new Date(ts * 1000);
      const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
      const date = d.toLocaleDateString(tag, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
      return `${date}, ${timeFmt.format(d)} UTC`;
    },
    ago: (ts, now = Date.now() / 1000) => {
      const s = Math.max(0, Math.floor(now - ts));
      if (s < 60) return fill(ago.s, { n: s });
      const m = Math.floor(s / 60);
      if (m < 60) return fill(ago.m, { n: m });
      const h = Math.floor(m / 60);
      if (h < 24) return fill(ago.hm, { h, m: m % 60 });
      const d = Math.floor(h / 24);
      if (d < 30) return fill(ago.d, { n: d });
      const mo = Math.floor(d / 30);
      return mo < 12 ? fill(ago.mo, { n: mo }) : fill(ago.y, { n: Math.floor(d / 365) });
    },
    duration: (sec) => {
      const s = Math.max(0, Math.round(sec));
      if (s < 60) return fill(dur.s, { n: s });
      const m = Math.floor(s / 60);
      if (m < 60) return fill(dur.m, { n: m });
      const h = Math.floor(m / 60);
      if (h < 24) return m % 60 ? fill(dur.hm, { h, m: m % 60 }) : fill(dur.h, { n: h });
      return fill(dur.d, { n: Math.floor(h / 24) });
    },
    list: (items, type = 'conjunction') => {
      // English as the site has always written it: "A, B and C", no serial comma.
      if (en) return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ${type === 'conjunction' ? 'and' : 'or'} ${items[items.length - 1]}`;
      let lf = listCache.get(type);
      if (!lf) listCache.set(type, (lf = new Intl.ListFormat(tag, { style: 'long', type })));
      return lf.format(items);
    },
  };
  cache.set(locale, f);
  return f;
}

export function unitsToNumber(amount: string, decimals: number): number {
  const neg = amount.startsWith('-');
  const digits = neg ? amount.slice(1) : amount;
  const padded = digits.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals);
  const frac = padded.slice(padded.length - decimals, padded.length - decimals + 8);
  const n = Number(`${whole}.${frac || '0'}`);
  return neg ? -n : n;
}
