/**
 * The supporter's browser wallet, through the EIP-1193 provider it injects (window.ethereum), and
 * AnomaPay's server, called straight from the browser. No wallet SDK, no WalletConnect and no RPC
 * host in between: every chain read and write goes through the wallet, so the payment page's
 * connect-src stays the site plus AnomaPay's two servers.
 *
 * No alias imports (@/, @shared/) on purpose: the repo-root tests import this file.
 */
import { getAddress } from 'viem';
import { ANOMAPAY_BACKEND } from '../../../shared/anomapay';
import {
  adapterState, addChainParams, erc20, PA_CALLS, pendingName, pendingState, permit2Data, permitTypedData, readPending, readRequestId, readResult, readUint, watchGivesUp, writePending, clearPending,
  type AdapterState, type ChainPin, type KeyValue, type PendingTip, type TipPins, type TipResult,
} from '../../../shared/walletpay';

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
}

export const injectedWallet = (): Eip1193 | null => {
  const eth = (globalThis as unknown as { ethereum?: Eip1193 }).ethereum;
  return eth && typeof eth.request === 'function' ? eth : null;
};

export type WalletErrorCode =
  | 'noWallet' | 'rejected' | 'wrongChain' | 'unknownChain' | 'walletBusy' | 'blocked' | 'unreachable' | 'notFound' | 'refused' | 'short' | 'timeout' | 'locked'
  /** Anoma's Protocol Adapter, or the verifier it is pinned to, is paused */
  | 'paused'
  /** the Protocol Adapter could not be read through the wallet: the flow stops (fail closed) */
  | 'adapterUnreadable';

export class WalletError extends Error {
  readonly code: WalletErrorCode;
  constructor(code: WalletErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'WalletError';
    this.code = code;
  }
}

/** A provider's error message, from an Error or a plain {code, message} object. */
export const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : String(e);

/**
 * "This wallet does not know the chain": EIP-1193 4902, or (MetaMask Mobile and some others) an
 * internal error -32603 that carries the 4902 inside, in data.originalError.
 */
export function unknownChainError(e: unknown): boolean {
  const err = e as { code?: unknown; data?: { originalError?: { code?: unknown } } } | null;
  if (err?.code === 4902) return true;
  return err?.code === -32603 && err.data?.originalError?.code === 4902;
}

async function ask(w: Eip1193, method: string, params?: unknown[]): Promise<unknown> {
  try {
    return await w.request({ method, params });
  } catch (e) {
    const code = (e as { code?: number })?.code;
    // EIP-1193 4001: the user said no; 4902: the wallet does not know the chain; -32002: a request is already open in the wallet.
    if (code === 4001) throw new WalletError('rejected');
    if (unknownChainError(e)) throw new WalletError('unknownChain');
    if (code === -32002) throw new WalletError('walletBusy');
    throw new WalletError('refused', messageOf(e).slice(0, 200));
  }
}

/**
 * The connected account, EIP-55 checksummed (viem getAddress), as AnomaPay's own app sends it: its
 * wagmi connector checksums what eth_requestAccounts returns, and that string becomes the deposit's
 * senderWalletAddress, the field AnomaPay's server screens. Wallets usually return it lowercase.
 * Every later use (the request, the signer, the approval and the lock) takes this one string.
 */
export async function connect(w: Eip1193): Promise<string> {
  const accounts = await ask(w, 'eth_requestAccounts');
  const a = Array.isArray(accounts) ? accounts[0] : null;
  if (typeof a !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(a)) throw new WalletError('noWallet');
  return getAddress(a.toLowerCase());
}

export const chainIdOf = async (w: Eip1193): Promise<number> => Number(BigInt(String(await ask(w, 'eth_chainId'))));

/**
 * Asks the wallet to switch to the tip's chain; the supporter may refuse. When the wallet does not
 * know the chain, it is asked to add it (wallet_addEthereumChain, EIP-3085, from the pins:
 * addChainParams) and the switch is tried once more; the supporter sees and may refuse both. A
 * refusal is 'rejected'; a wallet that still lacks the chain after that is 'unknownChain'.
 */
export async function switchChain(w: Eip1193, chain: Pick<ChainPin, 'chainId' | 'explorer' | 'addChain'>, onAdd?: () => void): Promise<void> {
  const target = [{ chainId: `0x${chain.chainId.toString(16)}` }];
  try {
    await ask(w, 'wallet_switchEthereumChain', target);
  } catch (e) {
    if (!(e instanceof WalletError && e.code === 'unknownChain')) throw e;
    onAdd?.();
    await ask(w, 'wallet_addEthereumChain', [addChainParams(chain)]);
    // Some wallets switch as they add; asking again is harmless, and says whether the chain is there now.
    await ask(w, 'wallet_switchEthereumChain', target);
  }
  if ((await chainIdOf(w)) !== chain.chainId) throw new WalletError('wrongChain');
}

const call = async (w: Eip1193, to: string, data: string | null): Promise<bigint> => {
  if (!data) throw new WalletError('refused', 'bad call');
  const v = readUint(await ask(w, 'eth_call', [{ to, data }, 'latest']));
  if (v === null) throw new WalletError('unreachable', 'eth_call');
  return v;
};

export const balanceOf = (w: Eip1193, token: string, owner: string) => call(w, token, erc20.balanceOf(owner));
export const allowanceOf = (w: Eip1193, token: string, owner: string, spender: string) => call(w, token, erc20.allowance(owner, spender));

/**
 * Reads the chain's Protocol Adapter through the wallet (eth_call): paused(), riscZeroVerifierPaused()
 * and RISC_ZERO_VERIFIER_SELECTOR(). A read that throws counts as unreadable, never as "not paused".
 */
export async function readAdapter(w: Eip1193, adapter: string): Promise<AdapterState> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(adapter)) return { ok: false, reason: 'unreadable' };
  const read = (data: string) => w.request({ method: 'eth_call', params: [{ to: adapter, data }, 'latest'] }).catch(() => null);
  const [paused, verifierPaused, selector] = await Promise.all([read(PA_CALLS.paused), read(PA_CALLS.riscZeroVerifierPaused), read(PA_CALLS.riscZeroVerifierSelector)]);
  return adapterState({ paused, verifierPaused, selector });
}

/**
 * The adapter pre-check: runs before the Permit2 approval and again before the signature. Throws
 * WalletError 'paused' while the adapter or its verifier is paused, 'adapterUnreadable' when the reads
 * fail; nothing has been approved or signed at either point.
 */
export async function assertAdapterLive(w: Eip1193, adapter: string): Promise<void> {
  const r = await readAdapter(w, adapter);
  if (!r.ok) throw new WalletError(r.reason === 'paused' ? 'paused' : 'adapterUnreadable');
}

/** approve(Permit2, exactly the tip), then waits for its receipt. Never an unlimited approval. */
export async function approveExact(w: Eip1193, o: { token: string; owner: string; spender: string; units: bigint; decimals: number; signal: AbortSignal }): Promise<void> {
  const data = erc20.approve(o.spender, o.units, o.decimals);
  if (!data) throw new WalletError('refused', 'approve');
  const hash = await ask(w, 'eth_sendTransaction', [{ from: o.owner, to: o.token, data }]);
  if (typeof hash !== 'string') throw new WalletError('refused', 'approve');
  for (let i = 0; i < 150; i++) {
    if (o.signal.aborted) throw new WalletError('timeout');
    const r = (await ask(w, 'eth_getTransactionReceipt', [hash])) as { status?: string } | null;
    if (r?.status === '0x1') return;
    if (r?.status === '0x0') throw new WalletError('refused', 'approve reverted');
    await new Promise((ok) => setTimeout(ok, 2000));
  }
  throw new WalletError('timeout');
}

export async function signTypedData(w: Eip1193, owner: string, typed: object): Promise<string> {
  const sig = await ask(w, 'eth_signTypedData_v4', [owner, JSON.stringify(typed)]);
  if (typeof sig !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new WalletError('refused', 'signature');
  return sig;
}

// ── The one signature ─────────────────────────────────────────────────────────────────────

/** Raised by sendTip: `signed` says whether a Permit2 signature exists (it may still be used until its deadline). */
export class TipSendError extends Error {
  readonly signed: boolean;
  readonly inner: unknown;
  constructor(inner: unknown, signed: boolean) {
    super(messageOf(inner));
    this.name = 'TipSendError';
    this.inner = inner;
    this.signed = signed;
  }
}

export interface SendTip {
  wallet: string;
  network: string;
  units: bigint;
  deadline: number;
  /** 32 random bytes: the Permit2 nonce */
  nonce: Uint8Array;
  /** the action tree root the signature binds */
  root: string;
  /** who the tip is for, kept with the lock so another creator's page can say whose tip is in progress */
  recipient?: { head: string; tail: string; name: string };
  /** the request with the signed permit in, re-checked (TipDraft.finish then wireBody) */
  finish(permit: { nonce: string; deadline: number; signature: string }): string;
}

/**
 * The single-signature sequence, in the order the double-payment rule needs it:
 * 1. refuse while another signature is pending (pendingState is not 'free');
 * 2. the same wallet and chain as at the review, and the Protocol Adapter and its verifier not paused
 *    (assertAdapterLive, read again here: a review may have sat open for minutes);
 * 3. write the lock, then ask the wallet to sign;
 * 4. a refusal (or any error before a signature exists) clears the lock;
 * 5. once signed, the lock stays whatever happens: until AnomaPay's request id is stored with it,
 *    and from then until a final answer.
 * Returns the stored record (with requestId). Throws TipSendError, which says whether a signature exists.
 */
export async function sendTip(
  d: { w: Eip1193; store: KeyValue; now: () => number; submit: (network: string, body: string) => Promise<string>; onStep?: (s: 'sign' | 'submit') => void },
  o: { pins: TipPins; token: string; tip: SendTip },
): Promise<PendingTip> {
  const { w, store } = d;
  const { pins, tip } = o;
  if (pendingState(readPending(store), d.now()) !== 'free') throw new TipSendError(new WalletError('locked'), false);
  let record: PendingTip = { wallet: tip.wallet, chainId: pins.chain.chainId, token: o.token, units: tip.units.toString(), nonce: '', deadline: tip.deadline };
  if (tip.recipient) {
    const name = pendingName(tip.recipient.name);
    record = { ...record, head: tip.recipient.head, tail: tip.recipient.tail, ...(name ? { name } : {}) };
  }
  let signed = false;
  try {
    if ((await connect(w)).toLowerCase() !== tip.wallet.toLowerCase()) throw new WalletError('refused', 'wallet changed');
    if ((await chainIdOf(w)) !== pins.chain.chainId) throw new WalletError('wrongChain');
    await assertAdapterLive(w, pins.chain.protocolAdapter);
    const nonce = tip.nonce.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
    record = { ...record, nonce: nonce.toString() };
    const typed = permitTypedData({ chainId: pins.chain.chainId, token: pins.token.address, units: tip.units, spender: pins.chain.forwarder, nonce, deadline: tip.deadline, actionTreeRoot: tip.root });
    writePending(store, record);
    d.onStep?.('sign');
    const signature = await signTypedData(w, tip.wallet, typed);
    signed = true;
    const body = tip.finish(permit2Data(tip.nonce, tip.deadline, signature));
    d.onStep?.('submit');
    const requestId = await d.submit(tip.network, body);
    record = { ...record, requestId };
    writePending(store, record);
    return record;
  } catch (e) {
    if (!signed) clearPending(store);
    throw new TipSendError(e, signed);
  }
}

// ── AnomaPay ────────────────────────────────────────────────────────────────────────────────

async function backend(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${ANOMAPAY_BACKEND}${path}`, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) });
  } catch {
    throw new WalletError('unreachable');
  }
  if (res.status === 451) throw new WalletError('blocked');
  if (res.status === 404) throw new WalletError('notFound');
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) throw new WalletError('refused', `${res.status} ${typeof body === 'object' && body && 'message' in body ? String((body as { message: unknown }).message).slice(0, 200) : ''}`);
  return body;
}

/** GET /configuration/all: checked against the pins by the caller (checkConfig), never trusted as it is. */
export const fetchConfig = () => backend('/configuration/all', { headers: { accept: 'application/json' } });

/** POST /transactions/{network}: AnomaPay proves and submits; returns its request id. */
export async function submitTip(network: string, body: string): Promise<string> {
  if (!/^[a-z0-9-]{2,24}$/.test(network)) throw new WalletError('refused', 'network');
  const id = readRequestId(await backend(`/transactions/${network}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }));
  if (!id) throw new WalletError('refused', 'no request id');
  return id;
}

/**
 * GET /transactions/{requestId} every two seconds until a final answer, or 'lost' once watchGivesUp
 * (well past the Permit2 deadline, or AnomaPay no longer knows the request). Lost contact shows as
 * the status 'unreachable' meanwhile. 451 is thrown: AnomaPay refuses this region.
 */
export async function watchTip(
  requestId: string,
  o: { deadline: number; now: () => number; onStatus: (s: string) => void; signal: AbortSignal; get?: (path: string) => Promise<unknown>; pause?: () => Promise<void> },
): Promise<TipResult> {
  const get = o.get ?? ((path: string) => backend(path, { headers: { accept: 'application/json' } }));
  const pause = o.pause ?? (() => new Promise<void>((ok) => setTimeout(ok, 2000)));
  let notFound = 0;
  for (;;) {
    if (o.signal.aborted) throw new WalletError('timeout');
    let r: TipResult;
    try {
      r = readResult(await get(`/transactions/${encodeURIComponent(requestId)}`));
      notFound = 0;
    } catch (e) {
      if (e instanceof WalletError && e.code === 'blocked') throw e;
      notFound = e instanceof WalletError && e.code === 'notFound' ? notFound + 1 : 0;
      r = { state: 'pending', status: 'unreachable' };
    }
    if (r.state !== 'pending') return r;
    if (watchGivesUp({ nowSeconds: o.now(), deadline: o.deadline, notFound })) return { state: 'lost' };
    o.onStatus(r.status);
    await pause();
  }
}
