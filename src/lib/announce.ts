/**
 * The page's one polite live region (components/ui.tsx StatusRegion registers it) and the
 * clipboard, shared by every copy button.
 */
let statusEl: HTMLElement | null = null;

/** StatusRegion hands its element over here on mount, and null on unmount. */
export function setStatusRegion(el: HTMLElement | null, owner?: HTMLElement | null) {
  if (el) statusEl = el;
  else if (!owner || statusEl === owner) statusEl = null;
}

/** Says `text` to screen readers once. Cleared first and set on the next frame, so the same words twice are read twice. */
export function announce(text: string) {
  if (typeof document === 'undefined') return;
  if (!statusEl || !statusEl.isConnected) {
    statusEl = Object.assign(document.createElement('div'), { className: 'sr-only' });
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(statusEl);
  }
  const el = statusEl;
  el.textContent = '';
  requestAnimationFrame(() => (el.textContent = text));
}

/** Writes to the clipboard; false where the browser refuses (no permission, an insecure origin). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Selects an element's text so a person can copy it by hand when the browser refused. */
export function selectText(el: HTMLElement | null) {
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
