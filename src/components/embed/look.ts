import { useEffect, useState, type RefObject } from 'react';
import { normalizeAccent, sizeReporter, type EmbedTheme } from '@/lib/widgets';

/**
 * What the widgets (pages/Embed.tsx, pages/CoffeeButton.tsx) need from the page around them to
 * apply a host's look: the theme's surface colour, to judge an accent's contrast against; a
 * transparent background; and resize=1's height reports. Values reach the DOM only through
 * style.setProperty / style properties with already-normalised '#rrggbb' values, never as CSS text.
 */

/** The theme's surface as '#rrggbb', read from the page (undefined when it cannot be parsed: callers then assume the worst). */
export function themeSurface(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return normalizeAccent(getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
}

/** The surface, read again when the theme or (under auto) the viewer's light/dark setting changes. */
export function useThemeSurface(theme: EmbedTheme): string | undefined {
  const [surface, setSurface] = useState<string | undefined>(themeSurface);
  useEffect(() => {
    const read = () => setSurface(themeSurface());
    read();
    const mq = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', read);
    return () => mq?.removeEventListener('change', read);
  }, [theme]);
  return surface;
}

/**
 * bg=transparent: the page and body let the host show through. A browser paints an opaque backdrop
 * behind a frame whose colour scheme differs from its <iframe> element's, so a dark theme (index.css
 * sets color-scheme: dark for dark, dim and aurora) drew a black box on every host that declares no
 * scheme, dark sites included. Here the page's scheme is pinned to light, as is the snippet's
 * <iframe> (lib/widgets.ts frame), and the theme's colours come only from its tokens: the widget is
 * see-through on any host. The creator chose the theme to match their site ("Your site is").
 */
export function useTransparent(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const els = [document.documentElement, document.body];
    for (const el of els) {
      el.style.background = 'transparent';
      el.style.backgroundImage = 'none';
    }
    document.documentElement.style.colorScheme = 'light';
    return () => {
      for (const el of els) {
        el.style.background = '';
        el.style.backgroundImage = '';
      }
      document.documentElement.style.colorScheme = '';
    };
  }, [on]);
}

/**
 * resize=1 in a frame: reports the content's height to the parent page, at most once per animation
 * frame and only when it changed (lib/widgets.ts sizeReporter). Outbound only, to any origin: the
 * height is no secret and the widget cannot know its host. Nothing listens for messages here.
 */
export function useSizeReports(on: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || window.parent === window || typeof ResizeObserver === 'undefined') return;
    const report = sizeReporter((msg) => window.parent.postMessage(msg, '*'), (fn) => requestAnimationFrame(fn));
    const ro = new ResizeObserver(() => report(el.getBoundingClientRect().height));
    ro.observe(el);
    report(el.getBoundingClientRect().height);
    return () => ro.disconnect();
  }, [on, ref]);
}
