import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Skeleton } from '@/components/ui';
import { PrefsProvider } from '@/lib/prefs';
import { useI18n } from '@/i18n/context';
import { boot, isEmbed, prefixOf, routePath } from '@/i18n/boot';
import { I18nProvider } from '@/i18n/I18nProvider';
import './fonts.css';
import './index.css';

/*
 * Shielded Coffee: three pages and nothing else.
 *   /labs/coffee     the creator's builder (also served at /)
 *   /coffee#<page>   the tip page; the whole page is in the URL fragment, which no server sees
 *   /coffee/<name>.eth  an ENS name link's tip page: the Pay Address from the name's `anomapay`
 *                    text record, read through Gnoma's API (src/lib/coffee-links.ts)
 *   /coffee/pair#<key>  pairs a local agent's signing key with this browser (gnoma-pay-mcp pair)
 *   /embed/coffee    the tip button other sites frame
 * Each also under /zh, /ko and /vi. `vite build --mode ipfs` routes in the hash instead (#/coffee#…),
 * for hosts that cannot rewrite deep links (IPFS gateways).
 */
const Router = import.meta.env.VITE_ROUTER === 'hash' ? HashRouter : BrowserRouter;
const PayShell = lazy(() => import('@/components/coffee/PayShell'));
const CoffeeBuilder = lazy(() => import('@/pages/Coffee').then((m) => ({ default: m.CoffeeBuilder })));
const CoffeePage = lazy(() => import('@/pages/Coffee').then((m) => ({ default: m.CoffeePage })));
const CoffeeEnsPage = lazy(() => import('@/pages/Coffee').then((m) => ({ default: m.CoffeeEnsPage })));
// Pairing an agent's key with this browser (gnoma-pay-mcp pair): its own chunk, no network call.
const CoffeePair = lazy(() => import('@/components/coffee/PairPage'));
const Embed = lazy(() => import('@/pages/Embed'));

const Fallback = () => <Skeleton className="h-[60vh] w-full rounded-xl" />;

function App() {
  // The language prefix (/zh, /ko, /vi) is the router's basename: every route and link below is
  // written unprefixed and gets it automatically. A language change remounts the router (key).
  const { locale } = useI18n();
  return (
    <PrefsProvider>
      <Router key={locale} basename={(!isEmbed(routePath()) && prefixOf(locale)) || undefined}>
        <Suspense fallback={<Fallback />}>
          <Routes>
            {/* The button for other sites: no chrome around it. */}
            <Route path="embed/:widget" element={<Embed />} />
            <Route element={<PayShell />}>
              <Route path="coffee" element={<CoffeePage />} />
              <Route path="coffee/pair" element={<CoffeePair />} />
              <Route path="coffee/:name" element={<CoffeeEnsPage />} />
              <Route path="labs/coffee" element={<CoffeeBuilder />} />
              <Route index element={<CoffeeBuilder />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Router>
    </PrefsProvider>
  );
}

// After a deploy, an open tab may request a lazy chunk that no longer exists.
// Reload once to pick up the new build (guarded so it can never loop).
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem('coffee:reloaded') ?? 0);
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem('coffee:reloaded', String(Date.now()));
  } catch {
    /* storage blocked: still reload once per page load */
  }
  event.preventDefault();
  location.reload();
});

// The language (and its messages) is settled before the first render, so a translated page never flashes English.
void boot().then(({ locale, messages }) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider locale={locale} messages={messages}>
        <App />
      </I18nProvider>
    </StrictMode>,
  ),
);
