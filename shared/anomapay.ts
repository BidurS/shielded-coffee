/**
 * AnomaPay helpers that need no server: checking a Pay Address, and building the links that
 * open the official app (https://anomapay.app) with a payment already filled in. Everything here
 * is plain byte work, so it runs the same in the Worker, the browser and the IPFS copy, and keeps
 * working when Gnoma's own server is down.
 *
 * The formats follow the published SDK (@anomaorg/anoma-app-sdk 2.0.1, src/keys/payAddress.ts)
 * and the app's own code (its payment-request route `/$audience/pay/$data`), not the docs site,
 * which still describes an older Base64URL format.
 *
 * - A Pay Address is base58 of 135 bytes: the four public keys (33 + 33 + 33 + 32) and a
 *   big-endian CRC32 of them. The CRC catches typos only; it proves nothing about who owns it.
 * - A payment request is base58( 135 Pay Address bytes ‖ utf8("<network>:<symbol>|<amount>") ),
 *   opened at https://anomapay.app/personal/pay/<data>. The amount is in whole tokens ("5",
 *   "2.5"), the way the app's form reads it; the token id is lower-case, e.g. `bsc:usdt`.
 */

import { FINGERPRINT_CHARS } from './fingerprint';
import { UNSAFE_TEXT } from './text';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_INDEX = new Map([...B58].map((c, i) => [c, i]));

export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
}

/** Throws on any character outside the base58 alphabet. */
export function base58Decode(text: string): Uint8Array {
  let zeros = 0;
  while (zeros < text.length && text[zeros] === '1') zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < text.length; i++) {
    const value = B58_INDEX.get(text[i]);
    if (value === undefined) throw new Error('not base58');
    let carry = value;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  bytes.reverse().forEach((b, i) => (out[zeros + i] = b));
  return out;
}

let CRC_TABLE: Uint32Array | undefined;
/** CRC-32 (IEEE 802.3), the same one the SDK's `crc-32` package computes. */
export function crc32(bytes: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export const PAY_ADDRESS_BYTES = 135;
const KEY_BYTES = PAY_ADDRESS_BYTES - 4;

/** The 135 raw bytes of a Pay Address, or null when it is not one (bad characters, length or CRC). */
export function payAddressBytes(address: string): Uint8Array | null {
  const text = address.trim();
  // 135 bytes is 184 or 185 base58 characters; refuse anything far off before doing big-number work.
  if (text.length < 150 || text.length > 200) return null;
  let bytes: Uint8Array;
  try {
    bytes = base58Decode(text);
  } catch {
    return null;
  }
  if (bytes.length !== PAY_ADDRESS_BYTES) return null;
  const crc = new DataView(bytes.buffer, bytes.byteOffset + KEY_BYTES, 4).getUint32(0);
  return crc === crc32(bytes.subarray(0, KEY_BYTES)) ? bytes : null;
}

export const isPayAddress = (address: string): boolean => payAddressBytes(address) !== null;

/** What is wrong with a pasted Pay Address, so a creator is told the cause rather than "invalid". */
export type PayAddressProblem = 'short' | 'long' | 'chars' | 'checksum';

/**
 * Why `input` is not a Pay Address, or null when it is one: characters outside base58 ('chars'),
 * cut short or more than one address ('short', 'long', by length: a Pay Address is 184 or 185
 * characters), or the right length and alphabet with a wrong byte length or CRC ('checksum', a
 * changed character). isPayAddress stays the one test of validity; this only names the cause.
 */
export function payAddressProblem(input: string): PayAddressProblem | null {
  const text = input.trim();
  if (isPayAddress(text)) return null;
  if ([...text].some((c) => !B58_INDEX.has(c))) return 'chars';
  if (text.length < 184) return 'short';
  if (text.length > 185) return 'long';
  return 'checksum';
}

/** Builds a Pay Address from its four public keys (131 bytes), adding the CRC. For tests and tools. */
export function encodePayAddress(keys: Uint8Array): string {
  if (keys.length !== KEY_BYTES) throw new Error(`expected ${KEY_BYTES} key bytes`);
  const out = new Uint8Array(PAY_ADDRESS_BYTES);
  out.set(keys);
  new DataView(out.buffer).setUint32(KEY_BYTES, crc32(keys));
  return base58Encode(out);
}

/**
 * A short, readable stand-in for a 184-character address: the first and last six characters.
 * Shown next to the full address so a swapped address is easier to spot; never a substitute for it.
 */
export const payAddressShort = (address: string): string => {
  const a = address.trim();
  return a.length > 16 ? `${a.slice(0, 6)}…${a.slice(-6)}` : a;
};

/** `<network>:<symbol>`, lower case, as the app names tokens. */
export const TOKEN_ID = /^[a-z0-9-]{2,24}:[a-z0-9.]{1,16}$/;
/** A whole-token amount: digits, at most one dot, at most 18 decimals, above zero, at most 1,000,000. */
export const AMOUNT = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,18})?$/;

export function isAmount(amount: string): boolean {
  if (!AMOUNT.test(amount)) return false;
  const value = Number(amount);
  return value > 0 && value <= 1_000_000;
}

export interface PayRequest {
  payAddress: string;
  /** e.g. `bsc:usdt` */
  token: string;
  /** whole tokens, e.g. "5" */
  amount: string;
}

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

/** The `<data>` part of an anomapay.app payment-request link. Throws on a bad address, token or amount. */
export function encodePayRequest({ payAddress, token, amount }: PayRequest): string {
  const address = payAddressBytes(payAddress);
  if (!address) throw new Error('not a Pay Address');
  if (!TOKEN_ID.test(token)) throw new Error('not a token id');
  if (!isAmount(amount)) throw new Error('not an amount');
  const tail = utf8.encode(`${token}|${amount}`);
  const out = new Uint8Array(address.length + tail.length);
  out.set(address);
  out.set(tail, address.length);
  return base58Encode(out);
}

/** Reads a payment request back, or null when any part is malformed. */
export function decodePayRequest(data: string): PayRequest | null {
  let bytes: Uint8Array;
  try {
    if (data.length > 400) return null;
    bytes = base58Decode(data.trim());
  } catch {
    return null;
  }
  if (bytes.length <= PAY_ADDRESS_BYTES) return null;
  const payAddress = base58Encode(bytes.subarray(0, PAY_ADDRESS_BYTES));
  if (!isPayAddress(payAddress)) return null;
  let tail: string;
  try {
    tail = fromUtf8.decode(bytes.subarray(PAY_ADDRESS_BYTES));
  } catch {
    return null;
  }
  const parts = tail.split('|');
  if (parts.length !== 2 || !TOKEN_ID.test(parts[0]) || !isAmount(parts[1])) return null;
  return { payAddress, token: parts[0], amount: parts[1] };
}

export const ANOMAPAY_APP = 'https://anomapay.app';

/**
 * Where a payer signs in before paying: the app's root, nothing else. anomapay.app drops a payment
 * request when it has to ask for a sign-in first (the recipient and amount are gone afterwards), so
 * the coffee pages offer this plain link to sign in up front, then the payer comes back and opens
 * the request again. It never carries an address, token or amount.
 */
export const ANOMAPAY_SIGN_IN = `${ANOMAPAY_APP}/`;

/** Opens the official app on a filled-in payment: recipient, token and amount, read-only. */
export const anomapayPayUrl = (request: PayRequest): string =>
  `${ANOMAPAY_APP}/personal/pay/${encodePayRequest(request)}`;

/** Opens the app's send form with the recipient (and token) filled in; the payer types the amount. */
export function anomapaySendUrl(payAddress: string, token?: string): string {
  if (!isPayAddress(payAddress)) throw new Error('not a Pay Address');
  const query = new URLSearchParams({ address: payAddress.trim() });
  if (token && TOKEN_ID.test(token)) query.set('token', token);
  return `${ANOMAPAY_APP}/personal/send?${query}`;
}

/**
 * Tokens a tip can be asked in before the live list loads, or when AnomaPay's server refuses the
 * visitor's region. `bsc:usdc` appears in the app's own code; the others follow its naming. The
 * live list (from the backend's /configuration/all) replaces these whenever it can be read.
 */
export const FALLBACK_TOKENS: readonly { id: string; symbol: string; network: string; label: string }[] = [
  { id: 'bsc:usdt', symbol: 'USDT', network: 'bsc', label: 'USDT · BNB Chain' },
  { id: 'bsc:usdc', symbol: 'USDC', network: 'bsc', label: 'USDC · BNB Chain' },
  { id: 'ethereum:usdc', symbol: 'USDC', network: 'ethereum', label: 'USDC · Ethereum' },
  { id: 'ethereum:usdt', symbol: 'USDT', network: 'ethereum', label: 'USDT · Ethereum' },
];

// ── AnomaPay's live token list ──────────────────────────────────────────────────────────────

export interface AnomaPayToken {
  /** `<network>:<symbol>`, lower case, e.g. `bsc:usdt` */
  id: string;
  symbol: string;
  network: string;
  /** ERC-20 contract on that chain (absent for the built-in fallback list) */
  address?: string;
  decimals?: number;
  label: string;
}

const NETWORK_LABEL: Record<string, string> = {
  bsc: 'BNB Chain', ethereum: 'Ethereum', arbitrum: 'Arbitrum', base: 'Base', monad: 'Monad', stable: 'Stable',
};
export const networkLabel = (network: string) => NETWORK_LABEL[network] ?? network;

interface RawConfig {
  configurations?: {
    chain?: unknown; enabled?: unknown; testnet?: unknown;
    tokens?: { symbol?: unknown; address?: unknown; decimals?: unknown }[];
  }[];
}

/** Reads the backend's chain list: enabled mainnets only, tokens named the way the app names them. */
export function parseConfig(body: unknown): AnomaPayToken[] | null {
  const configs = (body as RawConfig | null)?.configurations;
  if (!Array.isArray(configs)) return null;
  const tokens: AnomaPayToken[] = [];
  for (const c of configs) {
    if (c?.enabled !== true || c.testnet === true || typeof c.chain !== 'string' || !Array.isArray(c.tokens)) continue;
    for (const t of c.tokens as { symbol?: unknown; address?: unknown; decimals?: unknown }[]) {
      if (typeof t?.symbol !== 'string') continue;
      const id = `${c.chain}:${t.symbol.toLowerCase()}`;
      if (!TOKEN_ID.test(id)) continue;
      tokens.push({
        id, symbol: t.symbol, network: c.chain,
        address: typeof t.address === 'string' ? t.address : undefined,
        decimals: typeof t.decimals === 'number' ? t.decimals : undefined,
        label: `${t.symbol} · ${networkLabel(c.chain)}`,
      });
    }
  }
  return tokens.length ? tokens : null;
}

/** AnomaPay's servers, as the live app calls them (the docs' anoma.money hosts no longer resolve). */
export const ANOMAPAY_BACKEND = 'https://pay.v2.prod.heliax.app';
export const ANOMAPAY_INDEXER = 'https://galileo.v2.prod.heliax.app';

// ── Shielded Coffee links ────────────────────────────────────────────────────────────────────
//
// A creator's tip page lives entirely in the link: `/coffee#<payload>`. The part after `#` never
// reaches any server, so Gnoma stores nothing, and the same link works on the IPFS copy.

export interface CoffeePage {
  /** the creator's Pay Address */
  to: string;
  /** what the page calls them; plain text, at most 40 characters */
  name: string;
  /** default token id, e.g. `bsc:usdt` */
  token: string;
  /** one to four suggested amounts, whole tokens */
  amounts: string[];
  /** an optional one-line note; plain text, at most 140 characters */
  note?: string;
}

export const COFFEE_NAME_MAX = 40;
export const COFFEE_NOTE_MAX = 140;
// UNSAFE_TEXT (shared/text.ts): control and format characters, separators and the Hangul fillers,
// any of which could make a name look blank or read as something else.

const cleanText = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim().length <= max && !UNSAFE_TEXT.test(value) ? value.trim() : null;

/** Checks every field; returns a clean copy or null. Used on both ends, so a bad link never renders. */
export function checkCoffeePage(page: unknown): CoffeePage | null {
  if (!page || typeof page !== 'object') return null;
  const p = page as Record<string, unknown>;
  const to = typeof p.to === 'string' && isPayAddress(p.to) ? p.to.trim() : null;
  const name = cleanText(p.name, COFFEE_NAME_MAX);
  const token = typeof p.token === 'string' && TOKEN_ID.test(p.token) ? p.token : null;
  const amounts = Array.isArray(p.amounts) && p.amounts.length >= 1 && p.amounts.length <= 4
    && p.amounts.every((a) => typeof a === 'string' && isAmount(a)) ? (p.amounts as string[]) : null;
  const note = p.note === undefined || p.note === '' ? undefined : cleanText(p.note, COFFEE_NOTE_MAX);
  if (!to || !name || !token || !amounts || note === null) return null;
  return note ? { to, name, token, amounts, note } : { to, name, token, amounts };
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Version 1: base64url of compact JSON. Short keys keep the link a reasonable length. */
export function encodeCoffeePage(page: CoffeePage): string {
  const clean = checkCoffeePage(page);
  if (!clean) throw new Error('not a valid coffee page');
  const compact = { v: 1, t: clean.to, n: clean.name, k: clean.token, a: clean.amounts, ...(clean.note ? { m: clean.note } : {}) };
  return toBase64Url(utf8.encode(JSON.stringify(compact)));
}

/**
 * Version 2, the compact link: base64url of a binary layout, about two thirds the length of
 * version 1 (the Pay Address is carried as its 135 raw bytes instead of 185 base58 characters
 * inside JSON). Nothing else changes: the page is still only in the fragment, and decodeCoffeePage
 * runs the same checkCoffeePage on what it reads.
 *
 *   offset 0         0x02                version
 *   offset 1..135    135 bytes           the Pay Address as payAddressBytes gives it: four public
 *                                        keys and their CRC-32, so a changed or cut link fails the
 *                                        CRC like a mistyped address does
 *   then, in order, each a length and that many bytes (the length is an unsigned LEB128 varint:
 *   one byte below 128, two bytes up to 16,383):
 *                    token id            ASCII, e.g. `bsc:usdt`
 *                    1 byte: n (1..4)    how many amounts follow
 *                    n × amount          ASCII decimal, e.g. `2.5`
 *                    name                UTF-8
 *                    note                UTF-8; length 0 means no note
 *   end              nothing may follow
 *
 * Every byte is accounted for: a short read, a varint past two bytes, invalid UTF-8 or bytes left
 * over make the link invalid rather than "repaired".
 */
export const COFFEE_V2 = 2;

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export function encodeCoffeePageCompact(page: CoffeePage): string {
  const clean = checkCoffeePage(page);
  const to = clean && payAddressBytes(clean.to);
  if (!clean || !to) throw new Error('not a valid coffee page');
  const out: number[] = [COFFEE_V2, ...to];
  const field = (bytes: Uint8Array) => {
    let n = bytes.length;
    while (n >= 0x80) {
      out.push((n & 0x7f) | 0x80);
      n >>>= 7;
    }
    out.push(n, ...bytes);
  };
  field(ascii(clean.token));
  out.push(clean.amounts.length);
  for (const a of clean.amounts) field(ascii(a));
  field(utf8.encode(clean.name));
  field(utf8.encode(clean.note ?? ''));
  return toBase64Url(Uint8Array.from(out));
}

/** Reads a version 2 layout (bytes[0] is already known to be 2); null on any irregularity. */
function readCompact(bytes: Uint8Array): CoffeePage | null {
  let at = 1 + PAY_ADDRESS_BYTES;
  if (bytes.length < at) return null;
  const to = base58Encode(bytes.subarray(1, at));
  const length = (): number | null => {
    let n = 0;
    for (let shift = 0; shift < 14; shift += 7) {
      if (at >= bytes.length) return null;
      const b = bytes[at++];
      n |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return n;
    }
    return null;
  };
  const take = (): Uint8Array | null => {
    const n = length();
    if (n === null || at + n > bytes.length) return null;
    const part = bytes.subarray(at, at + n);
    at += n;
    return part;
  };
  const text = (part: Uint8Array | null) => (part === null ? null : fromUtf8.decode(part));
  const token = text(take());
  if (token === null || at >= bytes.length) return null;
  const count = bytes[at++];
  if (count < 1 || count > 4) return null;
  const amounts: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = text(take());
    if (a === null) return null;
    amounts.push(a);
  }
  const name = text(take());
  const note = text(take());
  if (name === null || note === null || at !== bytes.length) return null;
  // The same checks a version 1 link gets: the address's CRC, the token's form, the amounts, the text.
  const page = checkCoffeePage({ to, name, token, amounts, note: note === '' ? undefined : note });
  // A layout whose text checkCoffeePage would trim is not one encodeCoffeePageCompact writes.
  return page && page.name === name && (page.note ?? '') === note ? page : null;
}

export function decodeCoffeePage(payload: string): CoffeePage | null {
  if (!payload || payload.length > 1500 || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
  try {
    const bytes = fromBase64Url(payload);
    if (bytes[0] === COFFEE_V2) return readCompact(bytes);
    const raw = JSON.parse(fromUtf8.decode(bytes)) as Record<string, unknown>;
    if (raw.v !== 1) return null;
    return checkCoffeePage({ to: raw.t, name: raw.n, token: raw.k, amounts: raw.a, note: raw.m });
  } catch {
    return null;
  }
}

/** The site a tip page link points at, and its IPFS copy (hash routing: `/#/coffee#<payload>`). */
export const COFFEE_WEB_ORIGIN = 'https://exploreanoma.com';
export const COFFEE_IPFS_ORIGIN = 'https://gnoma.eth.limo';

/**
 * The links a creator shares: the page on the site and the same page on the IPFS copy, in the
 * language the creator made it in (`/zh/coffee#…`, `/#/zh/coffee#…`; English has no prefix).
 */
export function coffeeLinks(payload: string, o: { origin?: string; lang?: string } = {}): { web: string; ipfs: string } {
  const prefix = o.lang && /^(zh|ko|vi)$/.test(o.lang) ? `/${o.lang}` : '';
  return { web: `${o.origin ?? COFFEE_WEB_ORIGIN}${prefix}/coffee#${payload}`, ipfs: `${COFFEE_IPFS_ORIGIN}/#${prefix}/coffee#${payload}` };
}

/**
 * The payload in a URL fragment as the router hands it over (`#<payload>`, from both /coffee#… and,
 * on the IPFS copy, /#/coffee#…). Anything up to a last `#` is dropped (a whole `#/coffee#…` pasted
 * where only the fragment was expected), and so is punctuation a chat app glued to the end of the
 * link; nothing else is repaired.
 */
export function coffeePayloadOf(hash: string): string {
  const text = hash.trim();
  return text.slice(text.lastIndexOf('#') + 1).replace(/[^A-Za-z0-9_-]+$/, '');
}

/** The tip page a fragment describes, or null when it is missing, cut short or changed. */
export const readCoffeeHash = (hash: string): CoffeePage | null => decodeCoffeePage(coffeePayloadOf(hash));

export { FINGERPRINT_CHARS };

/**
 * The first and last FINGERPRINT_CHARS characters of a Pay Address: the part a payer compares in
 * AnomaPay's own screen, and the part a creator publishes on their own profiles (copied from their
 * own AnomaPay app, never from a page of Gnoma's). Null when it is not a Pay Address.
 */
export function payFingerprint(address: string): { head: string; tail: string } | null {
  const a = address.trim();
  return isPayAddress(a) ? { head: a.slice(0, FINGERPRINT_CHARS), tail: a.slice(-FINGERPRINT_CHARS) } : null;
}

/** Where a tip page's money goes, and everything the page shows or links to about it. */
export interface TipTarget {
  /** the Pay Address, checked (characters, length, CRC) */
  address: string;
  /** its first and last FINGERPRINT_CHARS characters */
  head: string;
  tail: string;
  /** anomapay.app payment request for `amount`; null while the amount is not a valid one */
  payUrl: string | null;
  /** anomapay.app send form with the recipient filled in */
  sendUrl: string;
}

/**
 * The one place a tip page turns its Pay Address into what it shows and links to: the fingerprint
 * the payer is asked to check in AnomaPay, the pay button's link and the send form's link all come
 * from the same checked `address` here, so the page can never show one address and pay another.
 * Null when the page's address is not a Pay Address (checkCoffeePage already refuses one).
 */
export function tipTarget(page: Pick<CoffeePage, 'to' | 'token'>, amount: string): TipTarget | null {
  const address = page.to.trim();
  const fp = payFingerprint(address);
  if (!fp || !TOKEN_ID.test(page.token)) return null;
  return {
    address,
    ...fp,
    payUrl: isAmount(amount) ? anomapayPayUrl({ payAddress: address, token: page.token, amount }) : null,
    sendUrl: anomapaySendUrl(address, page.token),
  };
}

/** `bsc:usdt` → `USDT · BNB Chain`, the way the token picker names it. */
export function tokenLabel(id: string): string {
  const [network, symbol = ''] = id.split(':');
  return `${symbol.toUpperCase()} · ${networkLabel(network)}`;
}
