/**
 * Land on a page anchor ("#live", "#exchange-flows") after a client-side navigation. The router
 * does not scroll to one on its own (Shell scrolls to the top on every navigation, and the page's
 * data loads after it), and a link to the page already open changes nothing: wait for the element,
 * briefly, then scroll to it. A target with no `#` is left alone.
 */
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function landOn(to: string): void {
  const at = to.indexOf('#');
  if (at < 0) return;
  const id = to.slice(at + 1);
  if (!id) return;
  let tries = 0;
  const tick = () => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    else if (++tries < 40) setTimeout(tick, 100);
  };
  setTimeout(tick, 50);
}
