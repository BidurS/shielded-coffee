/**
 * The languages the pages are offered in, and how a language is carried in a URL.
 *
 * English is the source of truth and the fallback, and its pages are unprefixed (/coffee). Every
 * other language puts its code first (/zh/coffee, /ko/labs/coffee, /vi/coffee; on a hash-routed
 * build #/zh/coffee), so each page has its own shareable address. The app strips the prefix with the
 * router's basename.
 */

export const LOCALES = ['en', 'zh', 'ko', 'vi'] as const;
export type Locale = (typeof LOCALES)[number];
export type TranslatedLocale = Exclude<Locale, 'en'>;
export const TRANSLATED_LOCALES: readonly TranslatedLocale[] = ['zh', 'ko', 'vi'];

export interface LocaleMeta {
  /** BCP 47 tag for <html lang> and hreflang. */
  tag: string;
  /** Locale given to Intl formatters. */
  intl: string;
  /** og:locale value. */
  og: string;
  /** The language's own name, shown in the picker. */
  native: string;
  /** English name (for titles and screen readers). */
  english: string;
  /** URL prefix ('' for English). */
  prefix: string;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: { tag: 'en', intl: 'en-US', og: 'en_US', native: 'English', english: 'English', prefix: '' },
  zh: { tag: 'zh-Hans', intl: 'zh-CN', og: 'zh_CN', native: '简体中文', english: 'Simplified Chinese', prefix: '/zh' },
  ko: { tag: 'ko', intl: 'ko-KR', og: 'ko_KR', native: '한국어', english: 'Korean', prefix: '/ko' },
  vi: { tag: 'vi', intl: 'vi-VN', og: 'vi_VN', native: 'Tiếng Việt', english: 'Vietnamese', prefix: '/vi' },
};

export const isLocale = (x: unknown): x is Locale => typeof x === 'string' && (LOCALES as readonly string[]).includes(x);

const PREFIX = /^\/(zh|ko|vi)(?=[/?#]|$)/i;

/** The language a path is in: its prefix, else English. Accepts a hash route without the '#'. */
export function localeOf(path: string): Locale {
  const m = PREFIX.exec(path);
  return m ? (m[1].toLowerCase() as Locale) : 'en';
}

/** The path without its language prefix: /zh → /, /zh/coffee → /coffee, /coffee → /coffee. */
export function stripLocale(path: string): string {
  const m = PREFIX.exec(path);
  if (!m) return path;
  const rest = path.slice(m[0].length);
  return rest === '' || rest[0] === '?' || rest[0] === '#' ? `/${rest}` : rest;
}

/** An unprefixed path in a language: ('/coffee', 'zh') → /zh/coffee, ('/', 'zh') → /zh. */
export function withLocale(path: string, locale: Locale): string {
  const bare = stripLocale(path.startsWith('/') ? path : `/${path}`);
  const prefix = LOCALE_META[locale].prefix;
  if (!prefix) return bare;
  if (bare === '/') return prefix;
  if (bare.startsWith('/?') || bare.startsWith('/#')) return prefix + bare.slice(1);
  return prefix + bare;
}
