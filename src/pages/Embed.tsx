import { lazy, useEffect } from 'react';
import { Navigate, useParams } from 'react-router-dom';

/**
 * /embed/coffee#<page>: the Shielded Coffee tip button, a page made for an <iframe> on other sites.
 * It reads nothing: the page is in the fragment. `?theme=light|dark|dim|contrast|aurora` fixes the
 * theme; without it the button follows the viewer's system setting. The other look options are
 * listed and checked in lib/widgets.ts. Framing by other sites is allowed for /embed/* alone
 * (public/_headers).
 */
const CoffeeButton = lazy(() => import('@/pages/CoffeeButton'));

export default function Embed() {
  const { widget } = useParams();
  // Search engines should index the pages, not the button.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return widget === 'coffee' ? <CoffeeButton /> : <Navigate to="/" replace />;
}
