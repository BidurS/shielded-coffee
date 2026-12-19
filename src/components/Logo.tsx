/**
 * The Gnoma mark (brand direction A · Signal): a squared G on an ink tile, its spur capped by one
 * cobalt square. The tile follows the theme's ink, so it inverts in dark themes; the square stays
 * brand cobalt everywhere.
 */
export function LogoMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" className={className} aria-hidden>
      <rect width="56" height="56" rx="12" fill="var(--fg)" />
      <path d="M38 20.5A12 12 0 1 0 40 30H29" fill="none" stroke="var(--bg)" strokeWidth="5" strokeLinecap="square" />
      <rect x="36" y="27.5" width="5" height="5" fill="#1f4fd8" />
    </svg>
  );
}
