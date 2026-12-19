/**
 * Tip request links (version 3 of the Shielded Coffee payload): what an AI agent hands a person when
 * it wants them to tip someone. The link opens the creator's tip page with one locked amount and a
 * banner saying the link *claims* an agent made it; the person checks the fingerprint and approves in
 * their own wallet or in AnomaPay. Nothing here pays, and nothing is stored on any server: like
 * versions 1 and 2 the whole request lives after the `#` (shared/anomapay.ts).
 *
 *   v3 = 0x03 ‖ kind ‖ body ‖ intent
 *   kind 0x01 (address)  body = the version 2 layout after its version byte: 135 Pay Address bytes,
 *                        token, a count that must be 1, the amount, name, note
 *   kind 0x02 (ENS)      body = the same with the 135 bytes replaced by a length-prefixed ENS name
 *                        (lower case, ends in .eth, at most 40 characters); the page asks Gnoma's API
 *                        for the name's `anomapay` record and pays only an address that hashes to h;
 *                        the name field must be the ENS name, exactly (the page's heading)
 *   intent, in order:    h        16 bytes: the first half of SHA-256 over the 135 Pay Address bytes
 *                        label    length-prefixed UTF-8, at most AGENT_LABEL_MAX characters
 *                        reason   length-prefixed UTF-8, at most AGENT_REASON_MAX characters
 *                        ref      TIP_REF_BYTES random bytes, shown in base32 as "K7Q2-9MZD"
 *                        expires  4 bytes, unix seconds, big-endian
 *                        sig      length-prefixed: empty, or TIP_SIG_BYTES of ECDSA P-256 / SHA-256 (r ‖ s) by a
 *                                 key the person paired with gnoma-pay-mcp, over SIGN_CONTEXT
 *                                 followed by every byte before this field's length
 *   end                  nothing may follow
 *
 * Lengths are the same unsigned LEB128 varints as version 2 (at most two bytes). Every byte is
 * accounted for: a short read, an unknown kind, a count other than one, a label or reason that
 * checkAgentText refuses, or bytes left over make the link invalid rather than "repaired".
 *
 * What `h` proves: that the link was not changed by accident and that an ENS name still points
 * where it did when the link was made. Whoever edits a link can recompute `h`, so it is not a proof
 * of who made it; the page never claims more (src/components/coffee/AgentRequest.tsx).
 * Expiry and the reference are conveniences (no stale requests, matching the agent's ledger).
 *
 * What a signature proves: that a key this browser paired made the link. The page holds the keys
 * (src/lib/agentPair.ts); the link only carries the signature, never a key or a label, so a
 * signature from a key the browser never paired is ignored and the link reads as unverified. It
 * changes the banner's title only: the fingerprint, the locked amount and the "first time paying
 * this recipient" tick stay exactly as for any other link.
 */
import { base58Encode, checkCoffeePage, coffeeLinks, COFFEE_IPFS_ORIGIN, COFFEE_WEB_ORIGIN, encodePayAddress, isAmount, PAY_ADDRESS_BYTES, payAddressBytes, TOKEN_ID, type CoffeePage } from './anomapay';
import { sha256 } from './sha256';
import { UNSAFE_TEXT } from './text';

export const COFFEE_V3 = 3;
export const TIP_KIND_ADDRESS = 1;
export const TIP_KIND_ENS = 2;
export const AGENT_LABEL_MAX = 24;
export const AGENT_REASON_MAX = 80;
export const RECIPIENT_HASH_BYTES = 16;
export const TIP_REF_BYTES = 5;
/** A request is valid this long unless the agent asks otherwise. */
export const TIP_REQUEST_TTL_DEFAULT = 24 * 60 * 60;
/** And never longer than this. */
export const TIP_REQUEST_TTL_MAX = 7 * 24 * 60 * 60;
/** Clocks disagree: a link may say it expires this much past the maximum and still be accepted. */
const CLOCK_SLACK = 5 * 60;
/** An ENS name a request may carry: at most 40 characters (COFFEE_NAME_MAX), since it is also the page's name. */
export const TIP_ENS_NAME = /^(?=.{5,40}$)[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)*\.eth$/;
/** The longest payload any tip page accepts (as decodeCoffeePage). */
const PAYLOAD_MAX = 1500;
/** A signature: ECDSA P-256 over SHA-256, r ‖ s (WebCrypto's form; Node's dsaEncoding 'ieee-p1363'). */
export const TIP_SIG_BYTES = 64;
/** A paired key: an uncompressed P-256 public key (0x04 ‖ x ‖ y). */
export const PAIR_KEY_BYTES = 65;
/** Signed before the link's bytes, so a pairing key's signature means "a tip request" and nothing else. */
export const SIGN_CONTEXT = 'gnoma agent tip request v3\n';

export interface AgentIntent {
  /** 32 hex characters: the first RECIPIENT_HASH_BYTES of SHA-256 over the 135 Pay Address bytes */
  h: string;
  /** what the link says the agent is called; plain text, may be empty. Never shown as "requested by". */
  label: string;
  /** what the link says the tip is for; plain text, may be empty */
  reason: string;
  /** 8 base32 characters (Crockford alphabet), shown as "K7Q2-9MZD" */
  ref: string;
  /** unix seconds */
  expires: number;
}

/** A link's signature and the bytes it signs (SIGN_CONTEXT and the link up to the signature). */
export interface TipSignature {
  sig: Uint8Array;
  signed: Uint8Array;
}

/** One amount, locked: the person may pay it or not, never another. `signature` only on a decoded, signed link. */
export type TipRequest =
  | { kind: 'address'; page: CoffeePage; intent: AgentIntent; signature?: TipSignature }
  | { kind: 'ens'; ens: string; name: string; token: string; amount: string; note?: string; intent: AgentIntent; signature?: TipSignature };

/** Signs SIGN_CONTEXT ‖ the link's bytes; returns TIP_SIG_BYTES (pay-mcp's pairing key, integrations/pay-mcp/src/agentkey.ts). */
export type TipSigner = (signed: Uint8Array) => Uint8Array;

// ── the recipient hash ───────────────────────────────────────────────────────────────────────

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

/** `h` for a Pay Address: 32 hex characters, or null when it is not a Pay Address. */
export function recipientHash(address: string): string | null {
  const bytes = payAddressBytes(address);
  return bytes ? hex(sha256(bytes).subarray(0, RECIPIENT_HASH_BYTES)) : null;
}

/** Does this address hash to h? The one check every page makes before it shows pay controls. */
export const matchesHash = (address: string, h: string): boolean => recipientHash(address) === h.toLowerCase();

// ── the reference ────────────────────────────────────────────────────────────────────────────

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const TIP_REF = /^[0-9A-HJKMNP-TV-Z]{8}$/;

function refFromBytes(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = B32[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

function refToBytes(ref: string): Uint8Array {
  let n = 0n;
  for (const c of ref) n = (n << 5n) | BigInt(B32.indexOf(c));
  const out = new Uint8Array(TIP_REF_BYTES);
  for (let i = TIP_REF_BYTES - 1; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

/** A fresh reference from the platform's random source (Worker, browser and Node all have it). */
export const newTipRef = (): string => refFromBytes(crypto.getRandomValues(new Uint8Array(TIP_REF_BYTES)));

/** "K7Q29MZD" → "K7Q2-9MZD" */
export const refText = (ref: string): string => `${ref.slice(0, 4)}-${ref.slice(4)}`;

/** A reference as a person may paste it: dashes and spaces dropped, case and the look-alikes I L O folded. */
export function readRef(text: string): string | null {
  const r = text.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return TIP_REF.test(r) ? r : null;
}

// ── the link's words ─────────────────────────────────────────────────────────────────────────

/**
 * Spelled-out or disguised links, checked on the lower-cased, space-collapsed text. A false
 * positive only shortens a reason; it never blocks a tip (the agent leaves the reason out).
 */
export const LINK_WORDS: readonly string[] = ['dot com', 'dot net', 'dot io', 'dot xyz', '(dot)', '[dot]', 'slash', 't.me', 'wa.me', 'bit.ly', 'www', 'http', '://'];

/** Why a label or reason may not go into a link: a link, an address or a long number in it. Null when it may. */
export function agentTextProblem(text: string): 'unsafe' | 'link' | 'address' | 'digits' | null {
  if (UNSAFE_TEXT.test(text)) return 'unsafe';
  const flat = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  if (LINK_WORDS.some((w) => flat.includes(w))) return 'link';
  if (/@\p{L}/u.test(flat)) return 'link';
  // <letters>.<2-6 letters>: the shape of a domain name (example.com, pay.me).
  if (/\p{L}\.[a-z]{2,6}(?!\p{L})/u.test(flat)) return 'link';
  if (/0x[0-9a-f]{8,}/.test(flat) || /[a-z0-9]{25,}/.test(flat)) return 'address';
  if (/\p{Nd}{6,}/u.test(flat.replace(/[\s.,()+-]/g, ''))) return 'digits';
  return null;
}

/** A label or reason as it may go into a link (trimmed), or null. Empty is allowed. */
export function checkAgentText(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if ([...v].length > max) return null;
  if (v === '') return '';
  return agentTextProblem(v) === null ? v : null;
}

/** Every intent field checked; a clean copy or null. */
export function checkAgentIntent(raw: unknown): AgentIntent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const h = typeof r.h === 'string' && /^[0-9a-f]{32}$/.test(r.h) ? r.h : null;
  const label = checkAgentText(r.label, AGENT_LABEL_MAX);
  const reason = checkAgentText(r.reason, AGENT_REASON_MAX);
  const ref = typeof r.ref === 'string' && TIP_REF.test(r.ref) ? r.ref : null;
  const expires = typeof r.expires === 'number' && Number.isSafeInteger(r.expires) && r.expires > 0 && r.expires < 2 ** 32 ? r.expires : null;
  if (h === null || label === null || reason === null || ref === null || expires === null) return null;
  return { h, label, reason, ref, expires };
}

// ── encoding ─────────────────────────────────────────────────────────────────────────────────

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const toBase64Url = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const withContext = (bytes: Uint8Array): Uint8Array => {
  const ctx = utf8.encode(SIGN_CONTEXT);
  const out = new Uint8Array(ctx.length + bytes.length);
  out.set(ctx);
  out.set(bytes, ctx.length);
  return out;
};

/**
 * The payload (what follows /coffee#) for a request. Throws on anything a page would refuse.
 * With `sign`, the link carries its signature (pay-mcp with a pairing key); without, an empty one.
 */
export function encodeTipRequest(req: TipRequest, sign?: TipSigner): string {
  const intent = checkAgentIntent(req.intent);
  if (!intent) throw new Error('not a valid intent');
  const out: number[] = [COFFEE_V3];
  const field = (bytes: Uint8Array) => {
    let n = bytes.length;
    while (n >= 0x80) {
      out.push((n & 0x7f) | 0x80);
      n >>>= 7;
    }
    out.push(n, ...bytes);
  };
  let page: CoffeePage | null;
  if (req.kind === 'address') {
    page = checkCoffeePage(req.page);
    const to = page && payAddressBytes(page.to);
    if (!page || !to || page.amounts.length !== 1) throw new Error('not a valid tip request page');
    if (recipientHash(page.to) !== intent.h) throw new Error('h does not match the address');
    out.push(TIP_KIND_ADDRESS, ...to);
  } else {
    if (!TIP_ENS_NAME.test(req.ens)) throw new Error('not an ENS name a request may carry');
    // The page shows the name as its heading beside "Address from <ens>'s ENS record": they must be one.
    if (req.name !== req.ens) throw new Error('an ENS request is named after its ENS name');
    // The page check needs some address; the real one comes from the lookup.
    page = checkCoffeePage({ to: PLACEHOLDER, name: req.name, token: req.token, amounts: [req.amount], note: req.note });
    if (!page) throw new Error('not a valid tip request page');
    out.push(TIP_KIND_ENS);
    field(ascii(req.ens));
  }
  field(ascii(page.token));
  out.push(1);
  field(ascii(page.amounts[0]));
  field(utf8.encode(page.name));
  field(utf8.encode(page.note ?? ''));
  out.push(...unhex(intent.h));
  field(utf8.encode(intent.label));
  field(utf8.encode(intent.reason));
  out.push(...refToBytes(intent.ref));
  out.push((intent.expires >>> 24) & 0xff, (intent.expires >>> 16) & 0xff, (intent.expires >>> 8) & 0xff, intent.expires & 0xff);
  const sig = sign ? sign(withContext(Uint8Array.from(out))) : new Uint8Array(0);
  if (sign && sig.length !== TIP_SIG_BYTES) throw new Error('the signer gave no P-256 signature');
  field(sig);
  const payload = toBase64Url(Uint8Array.from(out));
  if (payload.length > PAYLOAD_MAX) throw new Error('the request is too long for a link');
  return payload;
}

/** A well-formed Pay Address used only to run checkCoffeePage over an ENS request's other fields. */
const PLACEHOLDER = encodePayAddress(((): Uint8Array => {
  const keys = new Uint8Array(PAY_ADDRESS_BYTES - 4);
  keys[0] = 2;
  keys[33] = 2;
  keys[66] = 2;
  return keys;
})());

/** Reads a version 3 payload; null on any irregularity. Expiry and `h` are checked by tipRequestProblem. */
export function decodeTipRequest(payload: string): TipRequest | null {
  if (!payload || payload.length > PAYLOAD_MAX || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
  try {
    const bytes = fromBase64Url(payload);
    if (bytes[0] !== COFFEE_V3) return null;
    let at = 2;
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
    const take = (n: number | null): Uint8Array | null => {
      if (n === null || at + n > bytes.length) return null;
      const part = bytes.subarray(at, at + n);
      at += n;
      return part;
    };
    const text = (part: Uint8Array | null) => (part === null ? null : fromUtf8.decode(part));
    const kind = bytes[1];
    let to: string | null = null;
    let ens: string | null = null;
    if (kind === TIP_KIND_ADDRESS) {
      const raw = take(PAY_ADDRESS_BYTES);
      if (!raw) return null;
      to = base58Encode(raw);
    } else if (kind === TIP_KIND_ENS) {
      ens = text(take(length()));
      if (ens === null || !TIP_ENS_NAME.test(ens)) return null;
    } else {
      return null;
    }
    const token = text(take(length()));
    const count = take(1);
    if (token === null || !count || count[0] !== 1) return null;
    const amount = text(take(length()));
    const name = text(take(length()));
    const note = text(take(length()));
    const h = take(RECIPIENT_HASH_BYTES);
    const label = text(take(length()));
    const reason = text(take(length()));
    const ref = take(TIP_REF_BYTES);
    const x = take(4);
    const unsigned = at;
    const sig = take(length());
    if (amount === null || name === null || note === null || !h || label === null || reason === null || !ref || !x || !sig) return null;
    if ((sig.length !== 0 && sig.length !== TIP_SIG_BYTES) || at !== bytes.length) return null;
    const signature = sig.length ? { signature: { sig: sig.slice(), signed: withContext(bytes.slice(0, unsigned)) } } : {};
    const intent = checkAgentIntent({ h: hex(h), label, reason, ref: refFromBytes(ref), expires: ((x[0] << 24) >>> 0) + (x[1] << 16) + (x[2] << 8) + x[3] });
    if (!intent || intent.label !== label || intent.reason !== reason) return null;
    if (!TOKEN_ID.test(token) || !isAmount(amount)) return null;
    const page = checkCoffeePage({ to: to ?? PLACEHOLDER, name, token, amounts: [amount], note: note === '' ? undefined : note });
    // A layout whose text checkCoffeePage would trim is not one encodeTipRequest writes.
    if (!page || page.name !== name || (page.note ?? '') !== note) return null;
    // Kind 0x02: the name is the ENS name, exactly (as /coffee/<name>.eth). Otherwise a link could put
    // alice.eth as the heading beside "Address from alice-tips.eth's ENS record".
    if (kind === TIP_KIND_ENS && name !== ens) return null;
    if (kind === TIP_KIND_ADDRESS) return { kind: 'address', page, intent, ...signature };
    return { kind: 'ens', ens: ens!, name: page.name, token: page.token, amount: page.amounts[0], ...(page.note ? { note: page.note } : {}), intent, ...signature };
  } catch {
    return null;
  }
}

/**
 * Why a decoded request may not be paid as it stands, or null when it may:
 *   expired        past its expiry: the page offers the creator's normal tip page instead
 *   too_far        says it expires more than TIP_REQUEST_TTL_MAX from now: not a link the tools make
 *   hash_mismatch  the address the page would pay does not hash to h (kind 0x02: the ENS record changed)
 * `address` is the Pay Address the page would pay: the link's own for kind 0x01, the ENS lookup's for 0x02.
 */
export function tipRequestProblem(req: TipRequest, address: string, now: number): 'expired' | 'too_far' | 'hash_mismatch' | null {
  if (req.intent.expires > now + TIP_REQUEST_TTL_MAX + CLOCK_SLACK) return 'too_far';
  if (!matchesHash(address, req.intent.h)) return 'hash_mismatch';
  if (now >= req.intent.expires) return 'expired';
  return null;
}

/** The tip page a request opens to once its ENS name is resolved (kind 0x02), or as it is (kind 0x01). */
export function tipRequestPage(req: TipRequest, address?: string): CoffeePage | null {
  if (req.kind === 'address') return req.page;
  if (!address) return null;
  // The ENS name is the page's name, whatever the request says (decodeTipRequest already refuses a mismatch).
  return checkCoffeePage({ to: address, name: req.ens, token: req.token, amounts: [req.amount], note: req.note });
}

/** The links a person opens for a request: the site and its IPFS copy, in the language asked for. */
export const tipRequestLinks = (payload: string, lang?: string) => coffeeLinks(payload, { lang });

// ── the reply line ───────────────────────────────────────────────────────────────────────────

/** AnomaPay's request id as the reply line carries it. */
const REQUEST_ID = /^[A-Za-z0-9_-]{4,128}$/;

/** The line the tip page shows after a settled wallet payment, for the person to paste to their agent. */
export function replyLine(ref: string, requestId?: string | null): string {
  return `Done: ${refText(ref)}${requestId && REQUEST_ID.test(requestId) ? ` ${requestId}` : ''}`;
}

/** Reads a pasted reply line: "Done: K7Q2-9MZD <request id>". Format only; it proves nothing about a payment. */
export function parseReply(text: unknown): { ref: string; requestId?: string } | null {
  if (typeof text !== 'string' || text.length > 200) return null;
  const m = /^\s*done:\s*([0-9a-z]{4}-?[0-9a-z]{4})(?:\s+(\S+))?\s*$/i.exec(text);
  if (!m) return null;
  const ref = readRef(m[1]);
  if (!ref) return null;
  if (m[2] !== undefined && !REQUEST_ID.test(m[2])) return null;
  return m[2] ? { ref, requestId: m[2] } : { ref };
}

// ── pairing ──────────────────────────────────────────────────────────────────────────────

/** A pairing key as the pair link carries it: base64url of the 65 key bytes, nothing else. */
export const PAIR_KEY_TEXT = /^B[A-Za-z0-9_-]{86}$/;

/** The 65 key bytes from a pair link's fragment, or null. Exact: no repair, no extra field (no label). */
export function decodePairKey(text: string): Uint8Array | null {
  if (!PAIR_KEY_TEXT.test(text)) return null;
  try {
    const key = fromBase64Url(text);
    return key.length === PAIR_KEY_BYTES && key[0] === 4 && toBase64Url(key) === text ? key : null;
  } catch {
    return null;
  }
}

export const encodePairKey = (key: Uint8Array): string => toBase64Url(key);

/** The key's fingerprint, the one gnoma-pay-mcp pair prints: 8 + 8 hex characters of SHA-256 over the 65 key bytes. */
export function pairKeyFingerprint(key: Uint8Array): { head: string; tail: string } {
  const d = hex(sha256(key));
  return { head: d.slice(0, 8), tail: d.slice(-8) };
}

/** The pair page for a key, on the site and on its IPFS copy. */
export const pairLinks = (key: Uint8Array): { web: string; ipfs: string } => ({
  web: `${COFFEE_WEB_ORIGIN}/coffee/pair#${encodePairKey(key)}`,
  ipfs: `${COFFEE_IPFS_ORIGIN}/#/coffee/pair#${encodePairKey(key)}`,
});

/**
 * Whether `key` signed this link. WebCrypto, present in browsers, Workers and Node: no dependency.
 * False on any fault (an unsigned link, a key that is not a P-256 point, no WebCrypto).
 */
export async function signedBy(req: TipRequest, key: Uint8Array): Promise<boolean> {
  if (!req.signature || key.length !== PAIR_KEY_BYTES) return false;
  try {
    const k = await crypto.subtle.importKey('raw', new Uint8Array(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, new Uint8Array(req.signature.sig), new Uint8Array(req.signature.signed));
  } catch {
    return false;
  }
}
