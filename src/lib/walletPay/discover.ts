/**
 * Which browser wallets are installed: EIP-6963 (Multi Injected Provider Discovery). Each wallet
 * answers an 'eip6963:requestProvider' event with an 'eip6963:announceProvider' event carrying its
 * name, icon, reverse-DNS id and its own EIP-1193 provider, so a supporter with two wallets picks
 * one instead of whichever won window.ethereum. With none announced, window.ethereum is the one.
 *
 * Everything a wallet announces is data from another extension: the name is shown as text (React
 * escapes it), the icon only as an <img> src and only when it is a data:image/ URI (the page's
 * img-src allows data:, and an image cannot run script), never as HTML.
 *
 * No alias imports (@/, @shared/) on purpose: the repo-root tests import this file.
 */
import { shortText } from '../../../shared/walletpay';
import type { Eip1193 } from './wallet';

export interface WalletOption {
  /** EIP-6963 rdns (io.metamask), or 'injected' for window.ethereum */
  id: string;
  name: string;
  /** a data:image/ URI, or null for the generic icon */
  icon: string | null;
  provider: Eip1193;
}

/** Longest icon accepted (characters of the data: URI); wallets send a few kilobytes. */
const ICON_MAX = 64 * 1024;
const NAME_MAX = 40;

/** A wallet's icon as the page may show it: a data:image/ URI of a common raster or SVG type, else null. */
export function safeIcon(icon: unknown): string | null {
  if (typeof icon !== 'string' || icon.length > ICON_MAX) return null;
  // An <img> never runs script, whatever the image; the src is set as an attribute by React, never as markup.
  return /^data:image\/(?:png|svg\+xml|webp|jpeg|gif)[;,]/i.test(icon) && shortText(icon, ICON_MAX) === icon ? icon : null;
}

/** One announcement, checked; null when it is not a usable EIP-6963 provider detail. */
export function readAnnouncement(detail: unknown): WalletOption | null {
  const d = detail as { info?: { uuid?: unknown; name?: unknown; icon?: unknown; rdns?: unknown }; provider?: { request?: unknown } } | null;
  const info = d?.info;
  const provider = d?.provider;
  if (!info || !provider || typeof provider.request !== 'function') return null;
  if (typeof info.rdns !== 'string' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(info.rdns) || info.rdns.length > 100) return null;
  const name = typeof info.name === 'string' ? shortText(info.name, NAME_MAX) : '';
  if (!name) return null;
  return { id: info.rdns.toLowerCase(), name, icon: safeIcon(info.icon), provider: provider as Eip1193 };
}

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;

/**
 * Asks installed wallets to announce themselves and collects the answers for `waitMs` (most answer
 * at once). One entry per rdns, first announcement wins. Asking prompts nothing in any wallet.
 */
export async function discoverWallets(o: { target?: Target; waitMs?: number } = {}): Promise<WalletOption[]> {
  const target = o.target ?? (typeof (globalThis as { dispatchEvent?: unknown }).dispatchEvent === 'function' ? (globalThis as unknown as Target) : null);
  if (!target) return [];
  const found = new Map<string, WalletOption>();
  const onAnnounce = (e: Event) => {
    const w = readAnnouncement((e as CustomEvent).detail);
    if (w && !found.has(w.id)) found.set(w.id, w);
  };
  target.addEventListener('eip6963:announceProvider', onAnnounce);
  try {
    target.dispatchEvent(new Event('eip6963:requestProvider'));
    await new Promise((ok) => setTimeout(ok, o.waitMs ?? 300));
  } finally {
    target.removeEventListener('eip6963:announceProvider', onAnnounce);
  }
  return [...found.values()];
}

/** The wallet chosen this session (its rdns), in sessionStorage: the picker shows once per visit. */
export const CHOSEN_KEY = 'gnoma.walletpay.wallet.v1';

export type WalletChoice =
  | { k: 'one'; wallet: WalletOption }
  | { k: 'pick'; wallets: WalletOption[] }
  | { k: 'none' };

/**
 * What to use: none announced → window.ethereum (if any); one → it; several → the one chosen
 * earlier this session if it is still there, else the supporter picks.
 */
export function chooseWallet(announced: WalletOption[], injected: Eip1193 | null, chosen: string | null): WalletChoice {
  if (announced.length === 0) return injected ? { k: 'one', wallet: { id: 'injected', name: 'Browser wallet', icon: null, provider: injected } } : { k: 'none' };
  if (announced.length === 1) return { k: 'one', wallet: announced[0] };
  const again = chosen ? announced.find((w) => w.id === chosen) : undefined;
  return again ? { k: 'one', wallet: again } : { k: 'pick', wallets: announced };
}
