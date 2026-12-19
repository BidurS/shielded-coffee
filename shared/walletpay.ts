/**
 * Pay with your wallet (beta): the rules of the Shielded Coffee wallet flow, kept free of the
 * AnomaPay SDK, React and the DOM so the repo-root tests can check every one of them.
 *
 * The flow (src/pages/CoffeeWalletPay.tsx, src/lib/walletPay/) deposits a tip
 * straight into the creator's Pay Address in one action: it consumes a throwaway "wrap" resource
 * that pulls the tokens from the supporter's wallet through Permit2, and creates one resource
 * owned by the keys in the creator's Pay Address. AnomaPay's server builds the proof and submits
 * it. Nothing is held in between: no temporary keyring, no seed, no second step.
 *
 * What may go wrong, and what here stops it:
 * - a spender, token or logic other than Anoma's: every address and key the signature names is
 *   pinned below and checked against AnomaPay's /configuration/all, which is never trusted alone;
 * - a bigger loss than one small tip: only the page's own suggested amounts, and at most MAX_TIP;
 * - paying twice: one Permit2 signature at a time (the pending lock below), until it has a final
 *   status or its deadline has passed;
 * - a creator who cannot find the tip: the keys sent to AnomaPay are checked, byte for byte,
 *   against the Pay Address the page shows (the signed root binds the owner and value keys, not
 *   the discovery key, so this is the only place it is checked);
 * - a resource that is not the creator's: its value and label references (what the signed root
 *   commits to) are recomputed here from the Pay Address and the pins, without the SDK.
 */

import { PAY_ADDRESS_BYTES, payAddressBytes, type CoffeePage } from './anomapay';

// ── Switch ───────────────────────────────────────────────────────────────────────────────────

/**
 * On: real BNB Chain USDT tips made through this panel settled through AnomaPay's relayers and
 * arrived in the recipient's AnomaPay account. Set to false to hide the panel; `?walletpay=1`
 * still shows it then.
 */
export const WALLET_PAY_ENABLED = true;

/** Is the wallet panel shown? `search` is a URL query string (`?walletpay=1`), from the router or the page. */
export function walletPayOn(searches: (string | null | undefined)[], enabled: boolean = WALLET_PAY_ENABLED): boolean {
  if (enabled) return true;
  return searches.some((s) => !!s && new URLSearchParams(s).get('walletpay') === '1');
}

/**
 * The tip page's one query read: whether the beta panel is shown (the router's search, which holds
 * the query inside the hash route on the IPFS copy, and the page's own). It only shows or hides the
 * panel; nothing in a query reaches the payee, token or amounts (tests/coffee.test.ts).
 */
export const walletPayRequested = (routerSearch: string): boolean =>
  walletPayOn([routerSearch, (globalThis as { location?: { search?: string } }).location?.search]);

// ── Pinned values ───────────────────────────────────────────────────────────────────────────

/** The canonical Permit2 contract (same address on every chain; AnomaPay's app bundle names it too). */
export const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

/** The highest tip the beta takes, in whole tokens, whatever the page asks. */
export const MAX_TIP = 25;

/** How long a Permit2 signature stays valid: 30 minutes, as in AnomaPay's own deposit. */
export const PERMIT_SECONDS = 30 * 60;

export interface TokenPin {
  /** ERC-20 contract, or null while unknown (the panel then refuses to run) */
  address: string | null;
  decimals: number | null;
}

export interface ChainPin {
  chainId: number;
  /** AnomaPay's name for the chain: the `{network}` of POST /transactions/{network} and of token ids */
  network: string;
  name: string;
  /** Anoma's V2 Protocol Adapter (proxy) on this chain: read before any approval or signature (adapterState) */
  protocolAdapter: string | null;
  /** Anoma's V2 ERC-20 forwarder on this chain: the only Permit2 spender a signature may name */
  forwarder: string | null;
  /** The V2 ERC-20 resource logic's verifying key (its logic reference), hex without 0x */
  transferLogicVerifyingKey: string | null;
  /** Block explorer for the settlement link */
  explorer: string;
  /**
   * What wallet_addEthereumChain (EIP-3085) needs when the supporter's wallet lacks the chain: the
   * wallet's own name for it, its gas token and one public RPC (the same one Gnoma Explorer's chain
   * registry lists; tests/walletpay-polish.test.ts keeps a copy). chainId and the explorer come from
   * the fields above (addChainParams), never a second copy.
   */
  addChain: { chainName: string; nativeCurrency: { name: string; symbol: string; decimals: number }; rpcUrl: string };
  /** by lower-case symbol */
  tokens: Record<string, TokenPin>;
}

/**
 * Values a wallet tip depends on, pinned in code. A null is a value nobody has confirmed yet: the
 * panel says "not enabled yet" until it is filled in.
 *
 * - protocolAdapter: the V2 Protocol Adapter proxy on BNB Chain in Anoma's published deployments.json
 *   (anoma/pa-evm crates/bindings/deployments.json). Gnoma Explorer's chain registry, which is not
 *   part of this repository, carries the same value; tests/walletpay.test.ts keeps a copy of it and
 *   checks the two are equal. checkConfig compares it with AnomaPay's `protocolAdapterAddress` when
 *   AnomaPay sends one.
 * - forwarder: the BNB Chain V2 forwarder in the same deployments.json, copied and checked the same
 *   way in tests/walletpay.test.ts.
 * - transferLogicVerifyingKey: the V2 ERC-20 resource logic (image ID from
 *   anoma/anomapay-erc20-resource #38), the logic of every V2 ERC-20 resource on BNB Chain.
 * - tokens: Binance-Peg USDT and USDC on BNB Chain, 18 decimals each.
 * - network `bsc`: AnomaPay's own token ids (`bsc:usdc` in its app) and FALLBACK_TOKENS.
 */
export const PINS: Record<string, ChainPin> = {
  bsc: {
    chainId: 56,
    network: 'bsc',
    name: 'BNB Chain',
    protocolAdapter: '0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b',
    forwarder: '0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607',
    transferLogicVerifyingKey: 'bcab4a348e091a47923a602d09d79077ff8a31f227355c9acdf628b6900db9f3',
    explorer: 'https://bscscan.com',
    addChain: { chainName: 'BNB Smart Chain', nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, rpcUrl: 'https://bsc-dataseed.bnbchain.org' },
    tokens: {
      usdt: { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
      usdc: { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
    },
  },
};

export interface TipPins {
  chain: ChainPin & { protocolAdapter: string; forwarder: string; transferLogicVerifyingKey: string };
  token: { symbol: string; address: string; decimals: number };
}

export type PinsFor = { ok: true; pins: TipPins } | { ok: false; reason: 'unsupported' | 'notEnabled' };

/** The pins for a token id (`bsc:usdt`): unsupported when the chain or token has none, notEnabled while one is null. */
export function pinsFor(tokenId: string): PinsFor {
  const [network, symbol = ''] = tokenId.toLowerCase().split(':');
  const chain = Object.hasOwn(PINS, network) ? PINS[network] : undefined;
  const token = chain && Object.hasOwn(chain.tokens, symbol) ? chain.tokens[symbol] : undefined;
  if (!chain || !token) return { ok: false, reason: 'unsupported' };
  const { protocolAdapter, forwarder, transferLogicVerifyingKey } = chain;
  if (!protocolAdapter || !forwarder || !transferLogicVerifyingKey || !token.address || token.decimals === null) return { ok: false, reason: 'notEnabled' };
  return { ok: true, pins: { chain: { ...chain, protocolAdapter, forwarder, transferLogicVerifyingKey }, token: { symbol, address: token.address, decimals: token.decimals } } };
}

/** The wallet_addEthereumChain (EIP-3085) parameter for a pinned chain: chainId and explorer from the pin itself. */
export const addChainParams = (chain: Pick<ChainPin, 'chainId' | 'explorer' | 'addChain'>) => ({
  chainId: `0x${chain.chainId.toString(16)}`,
  chainName: chain.addChain.chainName,
  nativeCurrency: { ...chain.addChain.nativeCurrency },
  rpcUrls: [chain.addChain.rpcUrl],
  blockExplorerUrls: [chain.explorer],
});

// ── Amount ──────────────────────────────────────────────────────────────────────────────────

/** Whole tokens ("2.5") to base units, exactly; null for anything that is not a plain decimal. */
export function toUnits(amount: string, decimals: number): bigint | null {
  const m = /^(\d{1,7})(?:\.(\d{1,18}))?$/.exec(amount);
  if (!m || (m[2]?.length ?? 0) > decimals) return null;
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt((m[2] ?? '').padEnd(decimals, '0') || '0');
}

export type TipAmount = { ok: true; units: bigint } | { ok: false; reason: 'notOffered' | 'overCap' | 'bad' };

/**
 * The amount a wallet tip may be for: one of the page's own suggested amounts (never a typed one),
 * above zero and at most MAX_TIP.
 */
export function tipAmount(page: Pick<CoffeePage, 'amounts'>, amount: string, decimals: number): TipAmount {
  if (!page.amounts.includes(amount)) return { ok: false, reason: 'notOffered' };
  const units = toUnits(amount, decimals);
  if (units === null || units <= 0n) return { ok: false, reason: 'bad' };
  if (units > BigInt(MAX_TIP) * 10n ** BigInt(decimals)) return { ok: false, reason: 'overCap' };
  return { ok: true, units };
}

// ── AnomaPay's configuration, checked against the pins ─────────────────────────────────────

const hex = (s: unknown) => (typeof s === 'string' ? s.toLowerCase().replace(/^0x/, '') : null);

export type ConfigCheck =
  | { ok: true; network: string }
  | { ok: false; reason: 'noChain' | 'disabled' | 'chainId' | 'adapter' | 'forwarder' | 'logic' | 'token' | 'decimals' };

/**
 * AnomaPay's /configuration/all for the tip's chain, accepted only when its forwarder, transfer
 * logic verifying key and token (address and decimals) are exactly the pinned ones, and so is its
 * protocol adapter when it names one (AnomaPay's app reads `protocolAdapterAddress`). A mismatch
 * stops the flow before any wallet prompt: AnomaPay may have upgraded, or the answer was changed.
 */
export function checkConfig(body: unknown, pins: TipPins): ConfigCheck {
  const configs = (body as { configurations?: unknown } | null)?.configurations;
  if (!Array.isArray(configs)) return { ok: false, reason: 'noChain' };
  const c = configs.find((x) => typeof x?.chain === 'string' && x.chain.toLowerCase() === pins.chain.network) as Record<string, unknown> | undefined;
  if (!c) return { ok: false, reason: 'noChain' };
  if (c.enabled !== true || c.testnet === true) return { ok: false, reason: 'disabled' };
  if (c.chainId !== pins.chain.chainId) return { ok: false, reason: 'chainId' };
  if (c.protocolAdapterAddress !== undefined && hex(c.protocolAdapterAddress) !== hex(pins.chain.protocolAdapter)) return { ok: false, reason: 'adapter' };
  if (hex(c.forwarderAddress) !== hex(pins.chain.forwarder)) return { ok: false, reason: 'forwarder' };
  if (hex(c.transferLogicVerifyingKey) !== hex(pins.chain.transferLogicVerifyingKey)) return { ok: false, reason: 'logic' };
  const tokens = Array.isArray(c.tokens) ? (c.tokens as Record<string, unknown>[]) : [];
  const t = tokens.find((x) => hex(x?.address) === hex(pins.token.address));
  if (!t) return { ok: false, reason: 'token' };
  if (t.decimals !== pins.token.decimals) return { ok: false, reason: 'decimals' };
  return { ok: true, network: c.chain as string };
}

// ── The creator's keys, and the request checked against them ───────────────────────────────

export interface PayKeys {
  authority: Uint8Array;
  discovery: Uint8Array;
  encryption: Uint8Array;
  nullifierKeyCommitment: Uint8Array;
}

/** The four public keys of a checked Pay Address (33 + 33 + 33 + 32 bytes), or null when it is not one. */
export function payKeys(address: string): PayKeys | null {
  const b = payAddressBytes(address);
  if (!b || b.length !== PAY_ADDRESS_BYTES) return null;
  return { authority: b.slice(0, 33), discovery: b.slice(33, 66), encryption: b.slice(66, 99), nullifierKeyCommitment: b.slice(99, 131) };
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromHexText = (h: string) => (/^(?:[0-9a-fA-F]{2})+$/.test(h) ? Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16)) : null);
const same = (a: Uint8Array | null, b: Uint8Array) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * A public key as the request carries it, back to its bytes. The SDK writes keys with
 * arm-bindings' PublicKey.toBase64(): base64 of the JSON string of the key's hex ("026BDA…"),
 * not base64 of the bytes. Read independently of the SDK, so a wrong key cannot pass by
 * being checked with the code that wrote it.
 */
export function witnessKeyBytes(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  try {
    const text = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(fromB64(value)));
    return typeof text === 'string' ? fromHexText(text) : null;
  } catch {
    return null;
  }
}

// secp256k1, only to turn a compressed public key into the 65-byte form the value reference hashes.
const SECP_P = 2n ** 256n - 2n ** 32n - 977n;
const modPow = (b: bigint, e: bigint, m: bigint) => {
  let r = 1n;
  for (b %= m; e > 0n; e >>= 1n, b = (b * b) % m) if (e & 1n) r = (r * b) % m;
  return r;
};
const be32 = (n: bigint) => Uint8Array.from({ length: 32 }, (_, i) => Number((n >> BigInt(8 * (31 - i))) & 0xffn));

/** A compressed secp256k1 public key (33 bytes) as 0x04 ‖ x ‖ y, or null when it is not a point. */
export function uncompressKey(pk: Uint8Array): Uint8Array | null {
  if (pk.length !== 33 || (pk[0] !== 2 && pk[0] !== 3)) return null;
  const x = bytesToBigInt(pk.slice(1));
  if (x >= SECP_P) return null;
  const y2 = (((x * x) % SECP_P) * x + 7n) % SECP_P;
  let y = modPow(y2, (SECP_P + 1n) / 4n, SECP_P);
  if ((y * y) % SECP_P !== y2) return null;
  if ((y & 1n) !== BigInt(pk[0] & 1)) y = SECP_P - y;
  return Uint8Array.from([4, ...be32(x), ...be32(y)]);
}

const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b)));
const addrBytes = (a: string) => (/^0x[0-9a-fA-F]{40}$/.test(a) ? fromHexText(a.slice(2)) : null);

/** What the creator's resource must commit to, as the request carries it (base64 of 32 bytes). */
export interface CreatorRefs {
  /** sha256(authority key, uncompressed ‖ encryption key): the owner of the created resource */
  valueRef: string;
  /** sha256(forwarder ‖ token): the token both resources are */
  labelRef: string;
}

/**
 * The value and label references of a tip's resources, computed from the Pay Address and the pins
 * alone, the way the V2 ERC-20 logic defines them (the SDK's calculateValueRefFromAuth and
 * calculateLabelRef), but without the SDK, so its output is checked rather than trusted.
 */
export async function creatorRefs(payAddress: string, forwarder: string, token: string): Promise<CreatorRefs> {
  const keys = payKeys(payAddress);
  const auth = keys && uncompressKey(keys.authority);
  const fw = addrBytes(forwarder);
  const tk = addrBytes(token);
  if (!keys || !auth || !fw || !tk) throw new TipCheckError('payAddress');
  return {
    valueRef: toB64(await sha256(Uint8Array.from([...auth, ...keys.encryption]))),
    labelRef: toB64(await sha256(Uint8Array.from([...fw, ...tk]))),
  };
}

/** The SDK's Parameters, as far as these checks read them. */
export interface WireParameters {
  resources: ({ consumed: Record<string, unknown> } | { created: Record<string, unknown> })[];
}

export class TipCheckError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`wallet tip check failed: ${code}`);
    this.name = 'TipCheckError';
    this.code = code;
  }
}

/**
 * The last check before the wallet is asked to sign, and again before the request is sent: the
 * request has exactly one wrap from this wallet and one resource for the creator, for exactly
 * this amount of the pinned token, and every key it gives AnomaPay for the creator (discovery,
 * encryption, authority and the nullifier key commitment) is the Pay Address's own, byte for byte.
 * The created resource's value reference and both resources' label references must equal `refs`
 * (creatorRefs, computed without the SDK). Throws TipCheckError on anything else.
 */
export function assertTipRequest(params: WireParameters, o: { payAddress: string; wallet: string; token: string; units: bigint; refs: CreatorRefs }): void {
  const keys = payKeys(o.payAddress);
  if (!keys) throw new TipCheckError('payAddress');
  const consumed = params.resources.filter((r): r is { consumed: Record<string, unknown> } => 'consumed' in r).map((r) => r.consumed);
  const created = params.resources.filter((r): r is { created: Record<string, unknown> } => 'created' in r).map((r) => r.created);
  if (params.resources.length !== 2 || consumed.length !== 1 || created.length !== 1 || !('consumed' in params.resources[0])) throw new TipCheckError('shape');
  const [c] = consumed;
  const [k] = created;
  const cr = c.resource as Record<string, unknown> | undefined;
  const kr = k.resource as Record<string, unknown> | undefined;
  if (!cr || !kr) throw new TipCheckError('shape');
  const wrap = (c.witnessData as Record<string, Record<string, unknown>> | undefined)?.TokenTransferEphemeralWrap;
  if (!wrap || hex(wrap.senderWalletAddress) !== hex(o.wallet) || hex(wrap.tokenContractAddress) !== hex(o.token)) throw new TipCheckError('wrap');
  if (cr.isEphemeral !== true || BigInt(String(cr.quantity)) !== o.units) throw new TipCheckError('wrapAmount');
  const to = (k.witnessData as Record<string, Record<string, unknown>> | undefined)?.TokenTransferPersistent;
  if (!to || hex(to.tokenContractAddress) !== hex(o.token)) throw new TipCheckError('receiver');
  if (!same(witnessKeyBytes(to.receiverDiscoveryPublicKey), keys.discovery)) throw new TipCheckError('discoveryKey');
  if (!same(witnessKeyBytes(to.receiverEncryptionPublicKey), keys.encryption)) throw new TipCheckError('encryptionKey');
  if (!same(witnessKeyBytes(to.receiverAuthorizationVerifyingKey), keys.authority)) throw new TipCheckError('authorityKey');
  if (typeof kr.nkCommitment !== 'string' || kr.nkCommitment !== toB64(keys.nullifierKeyCommitment)) throw new TipCheckError('nullifierKeyCommitment');
  if (kr.isEphemeral !== false || BigInt(String(kr.quantity)) !== o.units) throw new TipCheckError('amount');
  if (kr.logicRef !== cr.logicRef) throw new TipCheckError('logic');
  if (kr.valueRef !== o.refs.valueRef) throw new TipCheckError('valueRef');
  if (kr.labelRef !== o.refs.labelRef || cr.labelRef !== o.refs.labelRef) throw new TipCheckError('labelRef');
}

/**
 * The request body as AnomaPay's app sends it: each resource's own fields in snake_case, the rest
 * (nullifierKey, witnessData) as they are, bigints as decimal strings.
 */
export function wireBody(params: WireParameters): string {
  const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).replace(/^_/, '');
  const one = ({ resource, ...rest }: Record<string, unknown>) => ({ ...rest, resource: Object.fromEntries(Object.entries(resource as Record<string, unknown>).map(([k, v]) => [snake(k), v])) });
  const body = { resources: params.resources.map((r) => ('consumed' in r ? { consumed: one(r.consumed) } : { created: one(r.created) })) };
  return JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
}

// ── Permit2 ─────────────────────────────────────────────────────────────────────────────────

/**
 * The EIP-712 types AnomaPay's app signs a deposit with (its bundle: PermitWitnessTransferFrom with
 * `witnessTypeName: 'Witness'`, `witnessType: { Witness: [{ name: 'actionTreeRoot', type: 'bytes32' }] }`),
 * copied field for field. The forwarder checks the signature against the witness type string these
 * types make. PERMIT2_WITNESS_TYPE and encodeType below exist for tests/walletpay.test.ts only: it
 * derives the string from these types and compares it with the one copied from AnomaPay's bundle.
 */
export const PERMIT2_TYPES = {
  PermitWitnessTransferFrom: [
    { name: 'permitted', type: 'TokenPermissions' },
    { name: 'spender', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'witness', type: 'Witness' },
  ],
  TokenPermissions: [
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint256' },
  ],
  Witness: [{ name: 'actionTreeRoot', type: 'bytes32' }],
} as const;

export const PERMIT2_WITNESS_TYPE =
  'PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,Witness witness)TokenPermissions(address token,uint256 amount)Witness(bytes32 actionTreeRoot)';

/** EIP-712 encodeType: the primary type, then the types it uses in alphabetical order. */
export function encodeType(types: Record<string, readonly { name: string; type: string }[]>, primary: string): string {
  const deps = new Set<string>();
  const walk = (t: string) => {
    for (const f of types[t] ?? []) {
      const base = f.type.replace(/\[\d*\]$/, '');
      if (types[base] && base !== primary && !deps.has(base)) {
        deps.add(base);
        walk(base);
      }
    }
  };
  walk(primary);
  const one = (t: string) => `${t}(${types[t].map((f) => `${f.type} ${f.name}`).join(',')})`;
  return [primary, ...[...deps].sort()].map(one).join('');
}

export interface PermitInput {
  chainId: number;
  token: string;
  units: bigint;
  spender: string;
  nonce: bigint;
  deadline: number;
  /** 0x + 64 hex: the action tree root the signature binds */
  actionTreeRoot: string;
}

/** The eth_signTypedData_v4 payload: domain {name: 'Permit2', chainId, verifyingContract}, no version. */
export function permitTypedData(p: PermitInput) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(p.actionTreeRoot)) throw new TipCheckError('root');
  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      ...PERMIT2_TYPES,
    },
    primaryType: 'PermitWitnessTransferFrom' as const,
    domain: { name: 'Permit2', chainId: p.chainId, verifyingContract: PERMIT2 },
    message: {
      permitted: { token: p.token, amount: p.units.toString() },
      spender: p.spender,
      nonce: p.nonce.toString(),
      deadline: p.deadline.toString(),
      witness: { actionTreeRoot: p.actionTreeRoot.toLowerCase() },
    },
  };
}

/** The permit2Data the request carries: base64 of the 32 nonce bytes and of the 65-byte signature. */
export function permit2Data(nonce: Uint8Array, deadline: number, signature: string): { nonce: string; deadline: number; signature: string } {
  const sig = /^0x[0-9a-fA-F]{130}$/.test(signature) ? fromHexText(signature.slice(2)) : null;
  if (nonce.length !== 32 || !sig) throw new TipCheckError('signature');
  return { nonce: toB64(nonce), deadline, signature: toB64(sig) };
}

export const bytesToBigInt = (b: Uint8Array): bigint => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);

// ── ERC-20 calls, through the wallet ───────────────────────────────────────────────────────

const word = (v: bigint | string) => (typeof v === 'bigint' ? v.toString(16) : v.toLowerCase().replace(/^0x/, '')).padStart(64, '0');
const isAddr = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

export const erc20 = {
  balanceOf: (owner: string) => (isAddr(owner) ? `0x70a08231${word(owner)}` : null),
  allowance: (owner: string, spender: string) => (isAddr(owner) && isAddr(spender) ? `0xdd62ed3e${word(owner)}${word(spender)}` : null),
  /** Never more than the tip: there is no "unlimited" approval in this flow. */
  approve: (spender: string, units: bigint, decimals: number) =>
    isAddr(spender) && units >= 0n && units <= BigInt(MAX_TIP) * 10n ** BigInt(decimals) ? `0x095ea7b3${word(spender)}${word(units)}` : null,
};

/** A uint256 eth_call answer, or null. */
export const readUint = (result: unknown): bigint | null => (typeof result === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(result) ? BigInt(result) : null);

// ── The Protocol Adapter, read through the wallet before anything is approved or signed ─────

/**
 * The V2 Protocol Adapter's view functions this flow reads. They are the same in ProtocolAdapter v2.0.1
 * and v2.0.2 (VERSION() on BNB Chain answers "2.0.2" since Anoma's upgrade of 2026-12-16; the proxy
 * address did not change, and anoma-app-sdk is still 2.0.1 with the same transfer logic key):
 * - paused(): the adapter's own pause; execute() reverts while it is set;
 * - riscZeroVerifierPaused(): the pause of the verifier the adapter is pinned to. It asks the RISC Zero
 *   router for the verifier of the adapter's own selector and returns that verifier's paused(), so the
 *   router address is not needed here; once the router has removed the selector the call reverts,
 *   which the reader treats as a failed read (fail closed);
 * - RISC_ZERO_VERIFIER_SELECTOR(): the selector every seal must carry, read to confirm the answer is
 *   an adapter's at all (a non-zero bytes4).
 */
export const PA_CALLS = {
  paused: '0x5c975abb',
  riscZeroVerifierPaused: '0x67353122',
  riscZeroVerifierSelector: '0xe35a5d2f',
} as const;

/** An ABI bool: exactly one 32-byte word, 0 or 1; anything else is null. */
export function readBool(result: unknown): boolean | null {
  if (typeof result !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(result)) return null;
  const v = BigInt(result);
  return v === 0n ? false : v === 1n ? true : null;
}

/** An ABI bytes4: one 32-byte word, left-aligned, the rest zero, not all zero; 0x + 8 hex lower-case, or null. */
export function readBytes4(result: unknown): string | null {
  if (typeof result !== 'string' || !/^0x[0-9a-fA-F]{8}0{56}$/.test(result)) return null;
  const s = result.slice(0, 10).toLowerCase();
  return s === '0x00000000' ? null : s;
}

export type AdapterState = { ok: true; selector: string } | { ok: false; reason: 'paused' | 'unreadable' };

/**
 * May a wallet tip go ahead, by the adapter's own answers? Only when all three reads came back well
 * formed and neither pause is set. A read that failed or came back malformed is 'unreadable': the
 * flow stops then too (fail closed), it only says so differently.
 */
export function adapterState(r: { paused: unknown; verifierPaused: unknown; selector: unknown }): AdapterState {
  const paused = readBool(r.paused);
  const verifierPaused = readBool(r.verifierPaused);
  const selector = readBytes4(r.selector);
  if (paused === true || verifierPaused === true) return { ok: false, reason: 'paused' };
  if (paused === null || verifierPaused === null || selector === null) return { ok: false, reason: 'unreadable' };
  return { ok: true, selector };
}

/**
 * Does a message from AnomaPay (a refused request or a failed one) say the settlement contract would
 * not take the proof because its verifier changed or is paused, or the adapter itself is paused?
 * Then the panel words it as a pause, not as an unknown error.
 */
export const settlementPaused = (error: unknown): boolean =>
  typeof error === 'string' &&
  /RiscZeroVerifierSelectorMismatch|RiscZeroVerifierPaused|selector[\s_-]*mismatch|verifier[\s_-]*(?:is[\s_-]*)?paused|EnforcedPause|0x78a2221c|0x25ae6eaa|0xd93c0665/i.test(error);

// ── One signature in flight ────────────────────────────────────────────────────────────────

export interface PendingTip {
  /** the wallet that signed */
  wallet: string;
  /** chain id and token, so a resume names the right ones */
  chainId: number;
  token: string;
  units: string;
  /** the Permit2 nonce (decimal) and deadline (unix seconds) */
  nonce: string;
  deadline: number;
  /** AnomaPay's request id, once it took the request */
  requestId?: string;
  /** a final answer, once there is one; unknown: AnomaPay stopped answering about it */
  status?: 'completed' | 'failed' | 'unknown';
  txHash?: string;
  /**
   * Who the tip is for: the Pay Address fingerprint's two ends and the page's name (at most
   * PENDING_NAME_MAX characters). Added 2026-12; older records lack them and still read. The lock
   * itself stays global (one signature in flight per browser, whoever it is for): these only let
   * another creator's page say whose tip is in progress, and keep "Your last wallet tip" to the
   * page it was for.
   */
  head?: string;
  tail?: string;
  name?: string;
}

/** The most of a page's name a pending record keeps. */
export const PENDING_NAME_MAX = 40;
const FINGER_END = /^[0-9A-Za-z]{1,16}$/;
/** A page's name as a pending record keeps it: control characters out, trimmed, at most PENDING_NAME_MAX characters. */
export const pendingName = (name: string): string => shortText(name, PENDING_NAME_MAX);

/** Text from elsewhere (a link, a wallet extension) cut to `max` characters: control characters out, trimmed. */
export function shortText(text: string, max: number): string {
  const kept = [...text].filter((c) => {
    const n = c.codePointAt(0) ?? 0;
    return n > 0x1f && (n < 0x7f || n > 0x9f);
  });
  return [...kept.join('').trim()].slice(0, max).join('');
}

export const PENDING_KEY = 'gnoma.walletpay.pending.v1';

/** Just the part of localStorage this uses, so tests can pass a Map. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readPending(store: KeyValue): PendingTip | null {
  try {
    const raw = JSON.parse(store.getItem(PENDING_KEY) ?? 'null') as PendingTip | null;
    if (!raw || typeof raw !== 'object' || typeof raw.nonce !== 'string' || typeof raw.deadline !== 'number' || typeof raw.wallet !== 'string') return null;
    // The recipient fields are optional and only describe the record: a malformed one is dropped, never the lock.
    const { head, tail, name, ...rest } = raw;
    const out: PendingTip = rest;
    if (typeof head === 'string' && typeof tail === 'string' && FINGER_END.test(head) && FINGER_END.test(tail)) Object.assign(out, { head, tail });
    if (typeof name === 'string' && pendingName(name)) out.name = pendingName(name);
    return out;
  } catch {
    return null;
  }
}

/** Is a pending (or last) tip for the page with this fingerprint? A record without one (written before 2026-12) is for no page. */
export const sameRecipient = (p: Pick<PendingTip, 'head' | 'tail'> | null, head: string, tail: string): boolean =>
  !!p?.head && !!p.tail && p.head === head && p.tail === tail;

export const writePending = (store: KeyValue, p: PendingTip) => store.setItem(PENDING_KEY, JSON.stringify(p));
export const clearPending = (store: KeyValue) => store.removeItem(PENDING_KEY);

/** A minute past the deadline, for clocks that disagree. */
const SLACK = 60;

/**
 * May a new signature be asked for?
 * - free: nothing is pending, the last one has an answer (completed, failed, or unknown, which the
 *   page shows and makes the supporter acknowledge), or it never reached AnomaPay and its deadline
 *   has passed;
 * - resume: AnomaPay took the last one and has not answered finally: follow it, do not sign again.
 *   This does not lapse with time: only following it (watchTip, which gives up as 'lost' once the
 *   deadline is well past) ends it, so a tip that may have settled is never forgotten silently;
 * - wait: a signature was made but never reached AnomaPay (the page closed): it stays usable by
 *   whoever holds it until its deadline, so no second one until then.
 * The lock lives in this origin's localStorage: exploreanoma.com and an IPFS gateway each keep their own.
 */
export function pendingState(p: PendingTip | null, nowSeconds: number): 'free' | 'resume' | 'wait' {
  if (!p || p.status) return 'free';
  if (p.requestId) return 'resume';
  return nowSeconds > p.deadline + SLACK ? 'free' : 'wait';
}

/** When a 'wait' lock lifts (unix seconds), for a timer that re-renders the page then. */
export const waitEnds = (p: PendingTip) => p.deadline + SLACK + 1;

/**
 * How long to keep following an accepted request: until five minutes past its Permit2 deadline
 * (after that the forwarder refuses the permit, so nothing more can settle), or three "not found"
 * answers in a row (AnomaPay dropped it). Either way the answer is 'lost': unknown, not failed.
 */
export const WATCH_GRACE = 5 * 60;
export function watchGivesUp(o: { nowSeconds: number; deadline: number; notFound: number }): boolean {
  return o.notFound >= 3 || o.nowSeconds > o.deadline + WATCH_GRACE;
}

// ── AnomaPay's answers ──────────────────────────────────────────────────────────────────────

export type TipResult =
  | { state: 'completed'; txHash: string | null }
  | { state: 'failed'; error: string }
  | { state: 'pending'; status: string }
  | { state: 'lost' };

/**
 * GET /transactions/{requestId}, read by AnomaPay's own app's rule: final only when `status` is
 * 'completed' or 'failed'; `error` is only the message of a failed one. Anything else (a retry
 * error while proving included) is still pending: a request with a live signature is never
 * called failed early, or the supporter could sign a second tip while the first can still settle.
 */
export function readResult(body: unknown): TipResult {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.status === 'completed') {
    const h = typeof b.transactionHash === 'string' && /^(?:0x)?[0-9a-fA-F]{64}$/.test(b.transactionHash) ? b.transactionHash : null;
    return { state: 'completed', txHash: h ? `0x${h.replace(/^0x/, '').toLowerCase()}` : null };
  }
  if (b.status === 'failed') return { state: 'failed', error: typeof b.error === 'string' && b.error ? b.error.slice(0, 300) : 'failed' };
  return { state: 'pending', status: typeof b.status === 'string' ? b.status.slice(0, 40) : 'pending' };
}

/**
 * Is a message from AnomaPay its address screening refusing the paying wallet ("The transaction was
 * rejected by address screening.")? The check is AnomaPay's, on its server; the panel only words it.
 */
export const screeningRejection = (error: unknown): boolean => typeof error === 'string' && /\baddress screening\b|\bscreening\b.*\b(rejected|declined|blocked)\b|\b(rejected|declined|blocked)\b.*\bscreening\b/i.test(error);

/** POST /transactions/{network}: the request id, or null. */
export const readRequestId = (body: unknown): string | null => {
  const id = (body as { requestId?: unknown } | null)?.requestId;
  return typeof id === 'string' && /^[\w-]{1,80}$/.test(id) ? id : null;
};
