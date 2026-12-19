/**
 * The language the formatters in lib/format.ts and the few plain functions that print words (chart
 * period notes) use. Set before the app renders (boot) and before every language change re-renders
 * it (I18nProvider, which remounts the router), never during render.
 */
import { fmtFor, type Fmt } from '../../shared/i18n/format';
import { LOCALE_META, type Locale } from '../../shared/i18n/locales';
import { createT, type Messages, type T } from './core';

let current: Locale = 'en';
let currentFmt: Fmt = fmtFor('en');
let currentT: T = createT('en', null);

export function setActiveLocale(locale: Locale, messages: Partial<Messages> | null = null) {
  current = locale;
  currentFmt = fmtFor(locale);
  currentT = createT(locale, messages);
  if (typeof document !== 'undefined') document.documentElement.lang = LOCALE_META[locale].tag;
}

export const activeLocale = (): Locale => current;
export const activeFmt = (): Fmt => currentFmt;
/** Messages for code outside components; components use useT(). */
export const activeT = (): T => currentT;
