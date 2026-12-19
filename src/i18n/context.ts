import { createContext, useContext } from 'react';
import { fmtFor, type Fmt } from '../../shared/i18n/format';
import { LOCALE_META, type Locale } from '../../shared/i18n/locales';
import { createT, type T } from './core';

export interface I18n {
  locale: Locale;
  t: T;
  fmt: Fmt;
  /** A site path in the current language, for a raw href (router links get the prefix themselves). */
  href: (path: string) => string;
  /** Change language: remembered, the address moves to the same page in that language. */
  switchTo: (locale: Locale) => void;
}

const fallback: I18n = { locale: 'en', t: createT('en', null), fmt: fmtFor('en'), href: (p) => p, switchTo: () => undefined };

export const I18nContext = createContext<I18n>(fallback);

export const useI18n = (): I18n => useContext(I18nContext);
/**
 * A lang attribute for translated text that may sit inside an English-only block, or undefined in
 * English (where it would only repeat the page's).
 */
export const useLangAttr = (): string | undefined => {
  const { locale } = useContext(I18nContext);
  return locale === 'en' ? undefined : LOCALE_META[locale].tag;
};
/** Shorthand for components that only need messages. */
export const useT = (): T => useContext(I18nContext).t;
