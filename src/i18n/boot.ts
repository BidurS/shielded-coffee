/**
 * Before React mounts: which language the page is in, and its messages.
 *
 * The URL decides (/zh/…, or #/zh/… on the IPFS build), so a shared link opens in its language.
 * An unprefixed URL opens in English, unless the reader chose another language on this browser
 * before: then the address is rewritten to that language's (client-side only, so crawlers, which
 * keep no storage, always see the English page as English). A language is never chosen from the
 * browser's settings on its own; LanguageSuggest only offers it.
 */
import { isLocale, LOCALE_META, localeOf, stripLocale, withLocale, type Locale } from '../../shared/i18n/locales';
import type { Messages } from './core';
import { setActiveLocale } from './state';

export const HASH_ROUTER = import.meta.env.VITE_ROUTER === 'hash';
export const LANG_KEY = 'gnoma:lang';
export const SUGGESTED_KEY = 'gnoma:lang-suggested';

/** The route path as the app sees it, prefix included (the hash on the IPFS build). */
export const routePath = () => (HASH_ROUTER ? location.hash.replace(/^#/, '') || '/' : location.pathname);

export function storedLocale(): Locale | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

export function storeLocale(locale: Locale) {
  try {
    localStorage.setItem(LANG_KEY, locale);
    localStorage.setItem(SUGGESTED_KEY, '1');
  } catch {
    /* storage blocked: the URL still carries the language */
  }
}

/** The address of the current page in another language (path, query and fragment kept). */
export function urlIn(locale: Locale): string {
  if (HASH_ROUTER) return `${location.pathname}${location.search}#${withLocale(routePath(), locale)}`;
  return withLocale(location.pathname, locale) + location.search + location.hash;
}

export async function loadMessages(locale: Locale): Promise<Partial<Messages> | null> {
  switch (locale) {
    case 'zh':
      return (await import('./messages/zh')).zh;
    case 'ko':
      return (await import('./messages/ko')).ko;
    case 'vi':
      return (await import('./messages/vi')).vi;
    default:
      return null;
  }
}

export const isEmbed = (path: string) => /^\/embed\//.test(stripLocale(path));

/**
 * A widget's language: ?lang= on its address (the Developers page writes the language it was copied
 * from), else English. Widgets keep their unprefixed /embed/ address, the only one other sites may frame.
 */
export function embedLocale(path: string): Locale {
  // On the IPFS build the query sits inside the hash route, before any fragment of its own (/embed/coffee?lang=zh#…).
  const query = HASH_ROUTER ? (path.split('?')[1] ?? '').split('#')[0] : location.search.slice(1);
  const lang = new URLSearchParams(query).get('lang');
  return isLocale(lang) ? lang : 'en';
}

export async function boot(): Promise<{ locale: Locale; messages: Partial<Messages> | null }> {
  const path = routePath();
  // Widgets on other sites stay unprefixed; ?lang= picks their language, never the reader's stored choice.
  let locale: Locale;
  if (isEmbed(path)) {
    locale = embedLocale(path);
    let embedMessages: Partial<Messages> | null = null;
    try {
      embedMessages = await loadMessages(locale);
    } catch {
      /* English beats a blank widget */
    }
    setActiveLocale(locale, embedMessages);
    return { locale, messages: embedMessages };
  }
  locale = localeOf(path);
  if (locale === 'en') {
    const stored = storedLocale();
    if (stored && stored !== 'en') {
      history.replaceState(history.state, '', urlIn(stored));
      locale = stored;
    }
  }
  let messages: Partial<Messages> | null = null;
  try {
    messages = await loadMessages(locale);
  } catch {
    // A chunk that failed to load: English text under the language's address beats a blank page.
  }
  setActiveLocale(locale, messages);
  return { locale, messages };
}

export const prefixOf = (locale: Locale) => LOCALE_META[locale].prefix;
