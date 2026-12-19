import { Coffee } from 'lucide-react';
import { useMemo } from 'react';
import { cx } from '@/lib/cx';
import { qrPath } from '@/lib/qr';
import { useT } from '@/i18n/context';

/**
 * A QR code drawn as one SVG path from the module matrix (no HTML injected, CSP-safe). Always dark
 * on white, in every theme, so phone cameras read it.
 */
export function Qr({ text, loading, label, large }: { text: string | null; loading?: boolean; label?: string; large?: boolean }) {
  const path = useMemo(() => (text ? qrPath(text) : null), [text]);
  const t = useT();
  return (
    <div className={cx('relative shrink-0 rounded-2xl border border-line bg-white p-2.5 shadow-card', large ? 'size-[248px]' : path && path.n > 60 ? 'size-[184px]' : 'size-[152px]')}>
      {path ? (
        <svg viewBox={`0 0 ${path.n} ${path.n}`} className="size-full" role="img" aria-label={label ?? t('sup.qr')} shapeRendering="crispEdges">
          <path d={path.d} fill="#0e1116" />
        </svg>
      ) : (
        <div className={cx('size-full rounded-lg', loading ? 'skeleton' : 'bg-surface-2')} />
      )}
      {path && (
        <span aria-hidden className="absolute left-1/2 top-1/2 inline-flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg border-2 border-white bg-[#0e1116]">
          <Coffee className="size-4 text-white" />
        </span>
      )}
    </div>
  );
}
