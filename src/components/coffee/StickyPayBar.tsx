import { TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { Fingerprint } from '@/components/ui';
import { useT } from '@/i18n/context';

/**
 * Phones and tablets: when the slip's Pay slot is scrolled out of view, a bar at the bottom keeps the
 * fingerprint and the same Pay link together (never two Pay buttons visible at once). While the
 * Other field has the keyboard open, it rides above the keyboard (visualViewport). In the region
 * block it becomes a warning row that leads back to the options.
 */
export function StickyPayBar({ slot, head, tail, blocked, onSeeOptions, children }: {
  /** The slip's Pay slot, watched for leaving the viewport. */
  slot: RefObject<HTMLElement | null>;
  head: string;
  tail: string;
  blocked: boolean;
  onSeeOptions: () => void;
  /** The Pay button, the same component and link as in the slip. */
  children: ReactNode;
}) {
  const t = useT();
  const [away, setAway] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 1023px)').matches);
  const [lift, setLift] = useState(0);

  useEffect(() => {
    const mq = matchMedia('(max-width: 1023px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    const el = slot.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [slot]);

  // Above the on-screen keyboard while a field of the slip is focused.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.hasAttribute('data-coffee-other');
      setLift(typing ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0);
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  if (!narrow || !away) return null;
  return (
    <section aria-label={t('cof.p.payRegion')} className="dock fixed inset-x-0 z-30 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]" style={{ bottom: lift }}>
      <div className="mx-auto max-w-[560px]">
        {blocked ? (
          <div className="flex items-center gap-3">
            <TriangleAlert aria-hidden className="size-[18px] shrink-0 text-warning-fg" />
            <p className="min-w-0 flex-1 text-[13px] leading-5 text-fg">{t('cof.p.blockedTitle')}</p>
            <button type="button" onClick={onSeeOptions} className="cbtn cbtn-line shrink-0">{t('cof.p.seeOptions')}</button>
          </div>
        ) : (
          <>
            <Fingerprint head={head} tail={tail} size="sm" className="mb-2" />
            {children}
          </>
        )}
      </div>
    </section>
  );
}
