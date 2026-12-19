import { createContext, useContext } from 'react';

/** system follows the OS light/dark setting; the others are fixed palettes (see index.css). */
export type Theme = 'system' | 'light' | 'dark' | 'dim' | 'aurora' | 'contrast';
export type Density = 'comfortable' | 'compact';
/** auto = cards on phones, table on larger screens. */
export type ListView = 'auto' | 'list' | 'grid';
export type TimeFormat = 'relative' | 'absolute';
/**
 * live      — only real, indexed on-chain data. Roadmap features show what they are and when.
 * simulated — roadmap features (Labs) come alive with clearly-marked simulated data.
 * Explorer pages always show live data in both modes.
 */
export type DataMode = 'live' | 'simulated';

export interface PrefValues {
  theme: Theme;
  density: Density;
  view: ListView;
  time: TimeFormat;
  mode: DataMode;
}

export const PREF_OPTIONS: { [K in keyof PrefValues]: readonly PrefValues[K][] } = {
  theme: ['system', 'light', 'dark', 'dim', 'aurora', 'contrast'],
  density: ['comfortable', 'compact'],
  view: ['auto', 'list', 'grid'],
  time: ['relative', 'absolute'],
  mode: ['live', 'simulated'],
};

export const PREF_DEFAULTS: PrefValues = { theme: 'system', density: 'comfortable', view: 'auto', time: 'relative', mode: 'live' };

export interface Prefs extends PrefValues {
  set: <K extends keyof PrefValues>(key: K, value: PrefValues[K]) => void;
  /** Shorthands kept for readability at call sites. */
  setTheme: (t: Theme) => void;
  setMode: (m: DataMode) => void;
}

export const PrefsContext = createContext<Prefs | null>(null);

export function usePrefs(): Prefs {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs outside PrefsProvider');
  return ctx;
}

/**
 * A widget in someone else's page: its look is the host's choice in the widget's own address
 * (?theme=, ?density=, ?time=), else the defaults (the theme follows the viewer's system setting);
 * never this origin's saved choices. Null when `loc` is not a widget. The same test and query as
 * index.html's pre-paint script and lib/widgets.ts embedQuery: a widget is /embed/… or, on the IPFS
 * copy, #/embed/… under any gateway path (/ipfs/<cid>/#/embed/…), with its query inside the hash
 * route, before any fragment of its own (#/embed/coffee?theme=dark#…).
 */
export function embedPrefsAt(loc: { pathname: string; search: string; hash: string }): Pick<PrefValues, 'theme' | 'density' | 'time'> | null {
  if (!/^\/embed\//.test(loc.pathname) && !/^#\/embed\//.test(loc.hash)) return null;
  const q = new URLSearchParams(loc.search || (loc.hash.startsWith('#/') ? (loc.hash.split('?')[1] ?? '').split('#')[0] : ''));
  const pick = <K extends 'theme' | 'density' | 'time'>(k: K, fallback: PrefValues[K]): PrefValues[K] => {
    const v = q.get(k);
    return v && (PREF_OPTIONS[k] as readonly string[]).includes(v) && v !== 'system' ? (v as PrefValues[K]) : fallback;
  };
  return { theme: pick('theme', 'system'), density: pick('density', 'comfortable'), time: pick('time', 'relative') };
}
