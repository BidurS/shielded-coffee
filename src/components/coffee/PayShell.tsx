import { Check, Globe, Monitor, Moon, Sun } from 'lucide-react';
import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { LOCALE_META, LOCALES, type Locale } from '../../../shared/i18n/locales';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Skeleton, StatusRegion } from '@/components/ui';
import { LogoMark } from '@/components/Logo';
import { cx } from '@/lib/cx';
import { usePrefs, type Theme } from '@/lib/prefs-context';
import { useI18n, useT } from '@/i18n/context';

/**
 * The minimal shell of the Shielded Coffee pages (/coffee and /labs/coffee; src/main.tsx). On the
 * live site it sits beside the explorer's own shell; here it is the whole app (the explorer's
 * "Experiments /" crumb and "Back to explorer" link are left out). A payment page carries nothing but the payment:
 * no search, nav, tab bar, price, mode toggle or footer of links. Language and theme stay one tap
 * away. Nothing here sticks: the only fixed bars are the tip page's pay bar and the builder's
 * link-ready bar.
 */
export default function PayShell() {
  const { pathname } = useLocation();
  // The builder is at /labs/coffee (as on exploreanoma.com) and at the root of this standalone app (both with a language prefix).
  const builder = /^(?:\/(?:zh|ko|vi))?(?:\/labs\/coffee)?\/?$/.test(pathname);
  const main = useRef<HTMLElement>(null);
  const t = useT();
  // As the explorer's Shell does: a client-side move (the tip page's "Make your own" link) starts
  // at the top, with focus on the page rather than on a link that is gone. Not on first load.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    const a = document.activeElement;
    if (!(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) main.current?.focus({ preventScroll: true });
  }, [pathname]);
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
        className="skip-link rounded-lg border border-line bg-surface px-3 py-2 text-[13.5px] font-medium text-fg focus:shadow-pop"
      >
        {t('shell.skip')}
      </a>
      <PayHeader variant={builder ? 'builder' : 'tip'} />
      <main ref={main} id="main" tabIndex={-1} className="flex-1">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<div className="gutter mx-auto max-w-[1040px] py-8"><Skeleton className="h-[60vh] w-full rounded-xl" /></div>}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      {!builder && <PayFooter />}
      <StatusRegion />
    </div>
  );
}

/**
 * The header. `inert` draws the same header in the builder's preview, where nothing in it acts.
 */
export function PayHeader({ variant, inert }: { variant: 'tip' | 'builder'; inert?: boolean }) {
  const t = useT();
  const builder = variant === 'builder';
  return (
    <header className={cx(builder && 'border-b border-line bg-surface')}>
      <div className={cx('gutter mx-auto flex h-14 items-center gap-3', builder ? 'max-w-[1360px]' : 'max-w-[1040px]')}>
        {builder ? (
          <nav aria-label={t('cof.shell.crumbLabel')} className="flex min-w-0 items-center gap-2.5 text-[15px] leading-[22px]">
            <LogoMark className="size-[26px] shrink-0" />
            <span aria-current="page" className="whitespace-nowrap font-semibold text-fg">{t('cof.shell.name')}</span>
          </nav>
        ) : (
          <div className="flex min-w-0 items-center gap-2.5">
            <LogoMark className="size-[26px] shrink-0" />
            {/* "by Gnoma" is hidden whole where it does not fit (it never ends in an ellipsis). */}
            <span className="whitespace-nowrap text-[15px] font-semibold leading-[22px] text-fg">
              {t('cof.shell.name')} <span className="hidden font-normal text-fg-3 min-[460px]:inline">{t('cof.shell.by')}</span>
            </span>
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <LanguageButton inert={inert} />
          <ThemeButton inert={inert} />
        </div>
      </div>
    </header>
  );
}

const CODE: Record<Locale, string> = { en: 'EN', zh: '中文', ko: '한국어', vi: 'VI' };
const iconBtn = 'relative inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-fg-2 transition hover:bg-surface-2 hover:text-fg';

/**
 * The language: a globe and the current code opening a short list of the four languages. A choice
 * applies only on click or Enter, never while arrowing (a closed native select changes on every
 * arrow press in some browsers, and a language change remounts the page and clears the builder).
 */
function LanguageButton({ inert }: { inert?: boolean }) {
  const { t, locale, switchTo } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const listId = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (inert) return <span aria-hidden className={iconBtn}><Globe className="size-[18px]" /> <span className="hidden min-[360px]:inline">{CODE[locale]}</span></span>;
  return (
    <div ref={box} className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}>
      <button ref={btn} type="button" aria-expanded={open} aria-controls={listId} aria-label={`${t('cof.shell.lang')}: ${LOCALE_META[locale].native}`} onClick={() => setOpen(!open)} className={iconBtn}>
        <Globe aria-hidden className="size-[18px]" />
        <span aria-hidden className="hidden min-[360px]:inline">{CODE[locale]}</span>
      </button>
      {open && (
        <ul id={listId} aria-label={t('cof.shell.lang')} className="absolute right-0 top-full z-40 mt-1 min-w-[160px] rounded-xl border border-line bg-surface p-1 shadow-pop">
          {LOCALES.map((l) => (
            <li key={l}>
              <button
                type="button"
                lang={LOCALE_META[l].tag}
                aria-current={l === locale ? 'true' : undefined}
                onClick={() => {
                  setOpen(false);
                  if (l !== locale) switchTo(l as Locale);
                }}
                className={cx('flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-[15px] text-fg hover:bg-surface-2', l === locale && 'font-semibold')}
              >
                {LOCALE_META[l].native}
                {l === locale && <Check aria-hidden className="size-4 text-fg-2" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** System → Light → Dark. Dim, aurora and contrast (chosen in the explorer's display settings) are honoured, and the next tap returns to System. */
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system', dim: 'system', aurora: 'system', contrast: 'system' };

function ThemeButton({ inert }: { inert?: boolean }) {
  const { theme, set } = usePrefs();
  const t = useT();
  const Icon = theme === 'system' ? Monitor : theme === 'light' || theme === 'contrast' ? Sun : Moon;
  if (inert) return <span aria-hidden className={iconBtn}><Icon className="size-[18px]" /></span>;
  return (
    <button type="button" onClick={() => set('theme', NEXT[theme])} aria-label={t('cof.shell.theme', { mode: t.dyn(`settings.theme.${theme}`) })} className={iconBtn}>
      <Icon aria-hidden className="size-[18px]" />
    </button>
  );
}

function PayFooter() {
  const t = useT();
  // A link with no page in it already offers "Make your own" in its notice: one call to action, not two.
  const { hash, pathname } = useLocation();
  // An ENS name link's page (/coffee/<name>.eth) has no fragment, and offers it too.
  const tipPage = hash.length > 1 || /\/coffee\/[^/]+$/.test(pathname);
  return (
    <footer className="gutter mx-auto mt-10 flex w-full max-w-[1040px] flex-col gap-2 pb-[calc(9rem+var(--safe-b))] pt-6 lg:pb-8 text-[13px] leading-5 text-fg-2 sm:flex-row sm:items-center sm:justify-between">
      {tipPage && <Link to="/labs/coffee" className="tap self-start font-medium text-fg underline underline-offset-[3px]">{t('cof.shell.make')}</Link>}
      <p>{t('cof.shell.foot')}</p>
    </footer>
  );
}
