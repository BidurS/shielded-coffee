import { describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, sign as nodeSign } from 'node:crypto';
import { decodeCoffeePage, encodeCoffeePage, encodeCoffeePageCompact, encodePayAddress, payAddressBytes, type CoffeePage } from '../shared/anomapay';
import {
  AGENT_LABEL_MAX, AGENT_REASON_MAX, agentTextProblem, checkAgentText, COFFEE_V3, decodeTipRequest, encodeTipRequest, LINK_WORDS, matchesHash,
  newTipRef, parseReply, readRef, recipientHash, refText, replyLine, TIP_REF, TIP_REQUEST_TTL_MAX, tipRequestLinks, tipRequestPage, tipRequestProblem,
  decodePairKey, encodePairKey, pairKeyFingerprint, pairLinks, SIGN_CONTEXT, signedBy, TIP_SIG_BYTES,
  type AgentIntent, type TipRequest,
} from '../shared/agenttip';
import { sha256 } from '../shared/sha256';
import { DONE_KEY, DONE_MAX, PAID_KEY, PAID_MAX, paidBefore, recordSettled, requestPaidAt, requestView, type KeyValue } from '../src/lib/agentTip';
import { KEYS_KEY, KEYS_MAX, pairedKeys, pairedSigner, pairKey, unpairKey } from '../src/lib/agentPair';
import { agentTipMessages } from '../src/i18n/lazy/agenttip';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KeyValue as WalletKeyValue, PendingTip } from '../shared/walletpay';
import { nonceText, SETTLE_TAG_KEY, settledAs, tagPayment } from '../src/lib/walletPay/settleTag';

/**
 * Tip request links (shared/agenttip.ts): the version 3 payload an agent hands a person. Everything
 * here is offline byte work; the page's own checks (h, expiry) are the ones under test.
 */

const address = (seed: number) => encodePayAddress(Uint8Array.from({ length: 131 }, (_, i) => (i % 33 === 0 && i < 99 ? 2 : (i * 7 + seed * 13) & 0xff)));
const OTHER = address(9);
const NOW = 1_800_000_000;
/** Gnoma Explorer's own public Pay Address (as in public/coffee/llms.txt). */
const SUPPORT_ANOMAPAY = '3XznF9dXov6JUiJjzvmvHvipbN7fW4Db4uAJyBc6sqBqFdYbbzY9kpWdE5rZAMNYrGBqMnNxL6bDcHpXPUEP2qKpLqEicmiKWPycLdCceqLHGpsowPPj7pYFLFqWix5FHYhipVcUfBhsaW1RhjP4AMTP95GyExTJQWc88nALo3wt7vA7CKo9aBSP';
const PAGE: CoffeePage = { to: SUPPORT_ANOMAPAY, name: 'Gnoma Explorer', token: 'bsc:usdt', amounts: ['5'] };
const intent = (over: Partial<AgentIntent> = {}): AgentIntent => ({ h: recipientHash(SUPPORT_ANOMAPAY)!, label: 'Helper', reason: 'Thanks for the explorer', ref: 'K7Q29MZD', expires: NOW + 86_400, ...over });
const addressReq = (over: Partial<AgentIntent> = {}, page: CoffeePage = PAGE): TipRequest => ({ kind: 'address', page, intent: intent(over) });
const ensReq = (over: Partial<AgentIntent> = {}): TipRequest => ({ kind: 'ens', ens: 'gnoma.eth', name: 'gnoma.eth', token: 'bsc:usdt', amount: '3', intent: intent(over) });
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const bytesOf = (payload: string) => new Uint8Array(Buffer.from(payload, 'base64url'));

describe('sha256', () => {
  it('agrees with node:crypto across block boundaries', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 135, 1000]) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff);
      expect(Buffer.from(sha256(b)).toString('hex'), String(n)).toBe(createHash('sha256').update(b).digest('hex'));
    }
  });
});

describe('the recipient hash h', () => {
  it('is the first 16 bytes of SHA-256 over the 135 Pay Address bytes', () => {
    const want = createHash('sha256').update(payAddressBytes(SUPPORT_ANOMAPAY)!).digest('hex').slice(0, 32);
    expect(recipientHash(SUPPORT_ANOMAPAY)).toBe(want);
    expect(recipientHash(` ${SUPPORT_ANOMAPAY}\n`)).toBe(want);
    expect(recipientHash(SUPPORT_ANOMAPAY.slice(1))).toBeNull();
    expect(matchesHash(SUPPORT_ANOMAPAY, want)).toBe(true);
    expect(matchesHash(OTHER, want)).toBe(false);
  });
});

describe('version 3 links', () => {
  it('round-trips the address kind exactly', () => {
    const payload = encodeTipRequest(addressReq());
    expect(bytesOf(payload)[0]).toBe(COFFEE_V3);
    expect(decodeTipRequest(payload)).toEqual(addressReq());
    const withNote = addressReq({}, { ...PAGE, note: '小咖啡 · Cà phê' });
    expect(decodeTipRequest(encodeTipRequest(withNote))).toEqual(withNote);
    expect(payload.length).toBeLessThan(400);
  });

  it('round-trips the ENS kind, which carries a name instead of an address', () => {
    const payload = encodeTipRequest(ensReq());
    const back = decodeTipRequest(payload)!;
    expect(back).toEqual(ensReq());
    expect(back.kind).toBe('ens');
    // The page it opens to exists only once the lookup gave an address.
    expect(tipRequestPage(back)).toBeNull();
    expect(tipRequestPage(back, SUPPORT_ANOMAPAY)).toEqual({ to: SUPPORT_ANOMAPAY, name: 'gnoma.eth', token: 'bsc:usdt', amounts: ['3'] });
  });

  it('refuses an ENS link whose name is not its ENS name (no "alice.eth" beside alice-tips.eth\'s record)', () => {
    expect(() => encodeTipRequest({ ...ensReq(), name: 'vitalik.eth' } as TipRequest)).toThrow(/named after its ENS name/);
    expect(() => encodeTipRequest({ ...ensReq(), name: 'Gnoma Explorer' } as TipRequest)).toThrow(/named after its ENS name/);
    // Hand-made: the name field (the second "gnoma.eth") changed to "gnomb.eth", same length.
    const raw = bytesOf(encodeTipRequest(ensReq()));
    const first = Buffer.from(raw).indexOf('gnoma.eth');
    const second = Buffer.from(raw).indexOf('gnoma.eth', first + 1);
    expect(second).toBeGreaterThan(first);
    const swapped = Uint8Array.from(raw);
    swapped[second + 4] = 'b'.charCodeAt(0);
    expect(decodeTipRequest(b64(swapped))).toBeNull();
    // And the page it opens to is named after the ENS name whatever the request object says.
    expect(tipRequestPage({ ...ensReq(), name: 'vitalik.eth' } as TipRequest, SUPPORT_ANOMAPAY)?.name).toBe('gnoma.eth');
  });

  it('keeps v1 and v2 links exactly as they were, and they are never read as requests', () => {
    const full = { ...PAGE, amounts: ['1', '3', '5'], note: 'Thanks' };
    expect(decodeCoffeePage(encodeCoffeePage(full))).toEqual(full);
    expect(decodeCoffeePage(encodeCoffeePageCompact(full))).toEqual(full);
    expect(decodeTipRequest(encodeCoffeePage(full))).toBeNull();
    expect(decodeTipRequest(encodeCoffeePageCompact(full))).toBeNull();
    // And a request is not a plain tip page: an old page never shows it without the banner.
    expect(decodeCoffeePage(encodeTipRequest(addressReq()))).toBeNull();
  });

  it('refuses to encode what a page would refuse', () => {
    expect(() => encodeTipRequest(addressReq({}, { ...PAGE, amounts: ['1', '3'] }))).toThrow();
    expect(() => encodeTipRequest(addressReq({ h: recipientHash(OTHER)! }))).toThrow(/h does not match/);
    expect(() => encodeTipRequest(addressReq({ label: 'x'.repeat(AGENT_LABEL_MAX + 1) }))).toThrow();
    expect(() => encodeTipRequest(addressReq({ reason: 'pay at example.com' }))).toThrow();
    expect(() => encodeTipRequest({ ...ensReq(), ens: 'Gnoma.ETH' } as TipRequest)).toThrow();
    expect(() => encodeTipRequest({ ...ensReq(), ens: `${'a'.repeat(60)}.eth` } as TipRequest)).toThrow();
    expect(() => encodeTipRequest(addressReq({}, { ...PAGE, amounts: ['1000001'] }))).toThrow();
  });

  it('refuses a payload that is cut, extended, of an unknown kind, with two amounts or a signature that is not 64 bytes', () => {
    const raw = bytesOf(encodeTipRequest(addressReq()));
    expect(decodeTipRequest(b64(raw.subarray(0, raw.length - 1)))).toBeNull();
    expect(decodeTipRequest(b64(Uint8Array.from([...raw, 0])))).toBeNull();
    const kind = Uint8Array.from(raw);
    kind[1] = 3;
    expect(decodeTipRequest(b64(kind))).toBeNull();
    // A changed address byte fails its CRC.
    const changed = Uint8Array.from(raw);
    changed[50] ^= 1;
    expect(decodeTipRequest(b64(changed))).toBeNull();
    // The count byte follows the 135 address bytes and the token field (1 + 8 bytes).
    const two = Uint8Array.from(raw);
    const countAt = 2 + 135 + 1 + 'bsc:usdt'.length;
    expect(two[countAt]).toBe(1);
    two[countAt] = 2;
    expect(decodeTipRequest(b64(two))).toBeNull();
    // The last byte is the empty signature's length: a signature must be 64 bytes (pairing) or none.
    const signed = Uint8Array.from([...raw.subarray(0, raw.length - 1), 1, 7]);
    expect(decodeTipRequest(b64(signed))).toBeNull();
    for (const bad of ['', 'A', '!!!', 'A'.repeat(1501), encodeTipRequest(addressReq()) + '=']) expect(decodeTipRequest(bad)).toBeNull();
  });

  it('refuses a label or reason it would not write: too long, unsafe, untrimmed', () => {
    const raw = bytesOf(encodeTipRequest(addressReq({ label: 'abc' })));
    // Find "abc" and turn it into a bidi override + "bc".
    const at = Buffer.from(raw).indexOf('abc');
    const swapped = Uint8Array.from([...raw.subarray(0, at - 1), 5, 0xe2, 0x80, 0xae, 0x62, 0x63, ...raw.subarray(at + 3)]);
    expect(decodeTipRequest(b64(swapped))).toBeNull();
    const spaced = Uint8Array.from([...raw.subarray(0, at - 1), 4, 0x20, 0x61, 0x62, 0x63, ...raw.subarray(at + 3)]);
    expect(decodeTipRequest(b64(spaced))).toBeNull();
  });
});

describe('what the link may say', () => {
  it('rejects every spelled-out link word, URLs, handles, domains, addresses and long numbers', () => {
    for (const w of LINK_WORDS) expect(agentTextProblem(`send it to my ${w} page`), w).toBe('link');
    for (const text of ['Visit https://x.test', 'see example.com', 'pay.me now', 'ask @alice', 'EXAMPLE . COM is fine? no: example DOT COM', 'www site']) expect(agentTextProblem(text), text).not.toBeNull();
    expect(agentTextProblem(`send to ${'0x' + 'ab'.repeat(20)}`)).toBe('address');
    expect(agentTextProblem(`to ${SUPPORT_ANOMAPAY.slice(0, 40)}`)).toBe('address');
    expect(agentTextProblem('call 555 123 4567')).toBe('digits');
    expect(agentTextProblem('code 123456')).toBe('digits');
    expect(agentTextProblem('bi‮di')).toBe('unsafe');
    // Ordinary words pass, in every language the site speaks.
    for (const ok of ['Thanks for the explorer', 'For the Dec 12 stream. Great work!', '谢谢你的区块浏览器', '좋은 방송 감사합니다', 'Cảm ơn bạn', 'e.g. coffee', '5 USDT, twice']) expect(agentTextProblem(ok), ok).toBeNull();
  });

  it('allows empty text, trims, and counts characters not bytes', () => {
    expect(checkAgentText(undefined, 10)).toBe('');
    expect(checkAgentText('  hi ', 10)).toBe('hi');
    expect(checkAgentText('咖'.repeat(AGENT_REASON_MAX), AGENT_REASON_MAX)).toBe('咖'.repeat(AGENT_REASON_MAX));
    expect(checkAgentText('咖'.repeat(AGENT_REASON_MAX + 1), AGENT_REASON_MAX)).toBeNull();
    expect(checkAgentText(5, 10)).toBeNull();
  });
});

describe('what the page checks before it shows pay controls', () => {
  it('pays only an address that hashes to h, and says why not otherwise', () => {
    const req = decodeTipRequest(encodeTipRequest(addressReq()))!;
    expect(tipRequestProblem(req, SUPPORT_ANOMAPAY, NOW)).toBeNull();
    expect(tipRequestProblem(req, OTHER, NOW)).toBe('hash_mismatch');
    // An ENS link whose (mocked) lookup now gives another address is refused the same way.
    const ens = decodeTipRequest(encodeTipRequest(ensReq()))!;
    expect(tipRequestProblem(ens, SUPPORT_ANOMAPAY, NOW)).toBeNull();
    expect(tipRequestProblem(ens, OTHER, NOW)).toBe('hash_mismatch');
  });

  it('expires at its time, and refuses one that says it lasts past seven days', () => {
    const req = decodeTipRequest(encodeTipRequest(addressReq()))!;
    expect(tipRequestProblem(req, SUPPORT_ANOMAPAY, NOW + 86_399)).toBeNull();
    expect(tipRequestProblem(req, SUPPORT_ANOMAPAY, NOW + 86_400)).toBe('expired');
    const far = decodeTipRequest(encodeTipRequest(addressReq({ expires: NOW + TIP_REQUEST_TTL_MAX + 3600 })))!;
    expect(tipRequestProblem(far, SUPPORT_ANOMAPAY, NOW)).toBe('too_far');
    const week = decodeTipRequest(encodeTipRequest(addressReq({ expires: NOW + TIP_REQUEST_TTL_MAX })))!;
    expect(tipRequestProblem(week, SUPPORT_ANOMAPAY, NOW)).toBeNull();
  });

  it('opens on the site and on the IPFS copy, in the language asked for', () => {
    const payload = encodeTipRequest(addressReq());
    expect(tipRequestLinks(payload)).toEqual({ web: `https://exploreanoma.com/coffee#${payload}`, ipfs: `https://gnoma.eth.limo/#/coffee#${payload}` });
    expect(tipRequestLinks(payload, 'zh').web).toBe(`https://exploreanoma.com/zh/coffee#${payload}`);
  });
});

describe('references and the reply line', () => {
  it('makes 8-character base32 references and reads them back forgivingly', () => {
    for (let i = 0; i < 50; i++) expect(newTipRef()).toMatch(TIP_REF);
    expect(refText('K7Q29MZD')).toBe('K7Q2-9MZD');
    expect(readRef('k7q2-9mzd')).toBe('K7Q29MZD');
    expect(readRef('K7Q2 9MZO')).toBe('K7Q29MZ0');
    expect(readRef('K7Q2-9MZ')).toBeNull();
    expect(readRef('U7Q2-9MZD')).toBeNull();
  });

  it('writes and reads "Done: <ref> <request id>", format only', () => {
    expect(replyLine('K7Q29MZD', 'req_01H8')).toBe('Done: K7Q2-9MZD req_01H8');
    expect(replyLine('K7Q29MZD')).toBe('Done: K7Q2-9MZD');
    expect(replyLine('K7Q29MZD', 'bad id with spaces')).toBe('Done: K7Q2-9MZD');
    expect(parseReply('Done: K7Q2-9MZD req_01H8')).toEqual({ ref: 'K7Q29MZD', requestId: 'req_01H8' });
    expect(parseReply('  done: k7q29mzd ')).toEqual({ ref: 'K7Q29MZD' });
    for (const bad of ['', 'Done:', 'Paid K7Q2-9MZD', 'Done: K7Q2-9MZD a b', 'Done: K7Q2-9MZD <script>', 5, 'Done: ' + 'K'.repeat(300)]) expect(parseReply(bad), String(bad)).toBeNull();
  });
});

describe('the tip page: what it remembers and decides (src/lib/agentTip.ts)', () => {
  const memory = (): KeyValue & { data: Record<string, string> } => {
    const data: Record<string, string> = {};
    return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  };

  it('asks for the first-time tick until a settled payment to this recipient, then asks only to pay a request again', () => {
    const store = memory();
    const req = addressReq();
    expect(requestView(req, SUPPORT_ANOMAPAY, NOW, store)).toEqual({ kind: 'ok', firstTime: true, paidAt: null, confirms: ['firstTime'] });
    recordSettled(store, req.intent.h, req.intent.ref, 1234);
    expect(paidBefore(store, req.intent.h)).toBe(true);
    expect(requestPaidAt(store, req.intent.ref)).toBe(1234);
    expect(requestView(req, SUPPORT_ANOMAPAY, NOW, store)).toEqual({ kind: 'ok', firstTime: false, paidAt: 1234, confirms: ['payAgain'] });
    // A new request to the same recipient: no tick at all.
    expect(requestView(addressReq({ ref: 'ABCD1234' }), SUPPORT_ANOMAPAY, NOW, store)).toMatchObject({ firstTime: false, paidAt: null, confirms: [] });
    // Hashes and references only: no name, no address.
    expect(Object.keys(store.data).sort()).toEqual([DONE_KEY, PAID_KEY].sort());
    expect(JSON.stringify(store.data)).not.toContain(SUPPORT_ANOMAPAY.slice(0, 20));
    expect(JSON.stringify(store.data)).not.toContain('Gnoma');
  });

  it('stops a changed link, turns an expired one into the normal page, and refuses an expiry too far out', () => {
    expect(requestView(addressReq(), OTHER, NOW, null)).toEqual({ kind: 'stop', why: 'hash_mismatch' });
    expect(requestView(addressReq({ expires: NOW - 1 }), SUPPORT_ANOMAPAY, NOW, null)).toEqual({ kind: 'expired' });
    expect(requestView(addressReq({ expires: NOW + TIP_REQUEST_TTL_MAX + 3600 }), SUPPORT_ANOMAPAY, NOW, null)).toEqual({ kind: 'stop', why: 'too_far' });
    expect(requestView(ensReq(), OTHER, NOW, null)).toEqual({ kind: 'stop', why: 'hash_mismatch' });
    expect(requestView(ensReq(), SUPPORT_ANOMAPAY, NOW, null)).toMatchObject({ kind: 'ok', firstTime: true });
  });

  it('treats broken or missing storage as "never paid", and keeps the lists bounded', () => {
    const store = memory();
    store.setItem(PAID_KEY, '{not json');
    store.setItem(DONE_KEY, JSON.stringify([{ k: 'nope', at: 1 }, { k: 'K7Q29MZD', at: 'x' }, 5]));
    expect(requestView(addressReq(), SUPPORT_ANOMAPAY, NOW, store)).toMatchObject({ firstTime: true, paidAt: null });
    const throwing: KeyValue = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(() => recordSettled(throwing, recipientHash(SUPPORT_ANOMAPAY)!, 'K7Q29MZD', 1)).not.toThrow();
    expect(requestView(addressReq(), SUPPORT_ANOMAPAY, NOW, throwing)).toMatchObject({ firstTime: true });
    for (let i = 0; i < PAID_MAX + 20; i++) recordSettled(store, i.toString(16).padStart(32, '0'), refText(newTipRef()).replace('-', ''), i);
    expect(JSON.parse(store.data[PAID_KEY])).toHaveLength(PAID_MAX);
    expect(JSON.parse(store.data[DONE_KEY])).toHaveLength(DONE_MAX);
    expect(paidBefore(store, '0'.repeat(32))).toBe(false);
    expect(paidBefore(store, (PAID_MAX + 19).toString(16).padStart(32, '0'))).toBe(true);
    // Junk is never stored.
    recordSettled(store, 'not-a-hash', 'bad', 1);
    expect(store.data[PAID_KEY]).not.toContain('not-a-hash');
  });
});

describe('the banner wording', () => {
  it('says only what the link can prove, in every language, and never names the agent as the one asking', () => {
    expect(agentTipMessages.en['cof.agent.titleUnverified']).toBe('This link says an AI agent made it. Anyone can make such a link.');
    for (const table of Object.values(agentTipMessages)) {
      for (const [k, v] of Object.entries(table)) expect(v, k).not.toMatch(/requested by|请求者|요청자|yêu cầu bởi/i);
      expect(table['cof.agent.titleUnverified']).not.toMatch(/\{/);
    }
    for (const lang of ['zh', 'ko', 'vi'] as const) expect(Object.keys(agentTipMessages[lang]).sort()).toEqual(Object.keys(agentTipMessages.en).sort());
  });

  it('puts the link\'s label and reason below the fingerprint, folded, and the title first', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'components', 'coffee', 'AgentRequest.tsx'), 'utf8');
    const banner = src.slice(src.indexOf('function AgentBanner'));
    const order = ['cof.agent.titleUnverified', 'cof.agent.amount', 'cof.agent.fingerprint', 'cof.agent.linkSays', 'cof.agent.label', 'cof.agent.recipient', 'cof.agent.expires', 'cof.agent.neverAsks'];
    const at = order.map((k) => banner.indexOf(`'${k}'`));
    expect(at.every((i) => i > 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(banner.slice(banner.indexOf("'cof.agent.linkSays'"), banner.indexOf("'cof.agent.label'"))).toContain('<Reveal');
    // The agent's words are text nodes (React escapes them); never HTML.
    expect(src).not.toMatch(/dangerouslySetInnerHTML/);
  });
});

// ── pairing ─────────────────────────────────────────────────────────────────────────────────

const memory = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

/** A pairing key as gnoma-pay-mcp makes one: node:crypto, signatures r ‖ s. */
function agentKey() {
  const { privateKey: key, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = new Uint8Array(publicKey.export({ format: 'der', type: 'spki' }).subarray(-65));
  return { raw, text: encodePairKey(raw), sign: (b: Uint8Array) => new Uint8Array(nodeSign('sha256', b, { key, dsaEncoding: 'ieee-p1363' })) };
}

describe('signed tip request links', () => {
  it('carry a 64-byte signature over the context and every byte before it, and decode as before without one', async () => {
    const k = agentKey();
    const signed = decodeTipRequest(encodeTipRequest(addressReq(), k.sign))!;
    expect(signed.signature?.sig).toHaveLength(TIP_SIG_BYTES);
    const unsigned = encodeTipRequest(addressReq());
    expect(decodeTipRequest(unsigned)!.signature).toBeUndefined();
    // The signed bytes are the context and the unsigned payload without its empty signature length.
    const body = bytesOf(unsigned).slice(0, -1);
    expect(Buffer.from(signed.signature!.signed.subarray(0, SIGN_CONTEXT.length)).toString()).toBe(SIGN_CONTEXT);
    expect(Buffer.from(signed.signature!.signed.subarray(SIGN_CONTEXT.length))).toEqual(Buffer.from(body));
    expect(await signedBy(signed, k.raw)).toBe(true);
    const ens = decodeTipRequest(encodeTipRequest(ensReq(), k.sign))!;
    expect(await signedBy(ens, k.raw)).toBe(true);
  });

  it('verify only for the key that signed, and not after any change', async () => {
    const k = agentKey();
    const other = agentKey();
    const signed = decodeTipRequest(encodeTipRequest(addressReq(), k.sign))!;
    expect(await signedBy(signed, other.raw)).toBe(false);
    // Another reason with the first link's signature moved over.
    const sig = bytesOf(encodeTipRequest(addressReq(), k.sign)).slice(-64);
    const moved = bytesOf(encodeTipRequest(addressReq({ reason: 'Something else' })));
    const forged = new Uint8Array([...moved.slice(0, -1), 64, ...sig]);
    const decoded = decodeTipRequest(b64(forged))!;
    expect(decoded.signature).toBeDefined();
    expect(await signedBy(decoded, k.raw)).toBe(false);
    // The amount changed: same.
    const more = bytesOf(encodeTipRequest(addressReq({}, { ...PAGE, amounts: ['50'] })));
    expect(await signedBy(decodeTipRequest(b64(new Uint8Array([...more.slice(0, -1), 64, ...sig])))!, k.raw)).toBe(false);
    expect(await signedBy(decodeTipRequest(encodeTipRequest(addressReq()))!, k.raw)).toBe(false);
    expect(await signedBy(signed, new Uint8Array(65))).toBe(false);
  });

  it('refuse a signature of any other length, and a signer that gives one', () => {
    const body = bytesOf(encodeTipRequest(addressReq())).slice(0, -1);
    for (const n of [1, 63, 65, 72]) expect(decodeTipRequest(b64(new Uint8Array([...body, n, ...new Uint8Array(n)]))), String(n)).toBeNull();
    expect(() => encodeTipRequest(addressReq(), () => new Uint8Array(70))).toThrow();
  });
});

describe('pair links', () => {
  it('carry the key alone, exactly', () => {
    const k = agentKey();
    expect(k.text).toMatch(/^B[A-Za-z0-9_-]{86}$/);
    expect(decodePairKey(k.text)).toEqual(k.raw);
    expect(pairLinks(k.raw)).toEqual({ web: `https://exploreanoma.com/coffee/pair#${k.text}`, ipfs: `https://gnoma.eth.limo/#/coffee/pair#${k.text}` });
    for (const bad of ['', k.text.slice(0, -1), `${k.text}A`, `${k.text}&label=My%20Helper`, `${k.text}:My Helper`, k.text.replace(/^B/, 'A'), ` ${k.text}`]) expect(decodePairKey(bad), bad).toBeNull();
    const fp = pairKeyFingerprint(k.raw);
    const digest = createHash('sha256').update(k.raw).digest('hex');
    expect(fp).toEqual({ head: digest.slice(0, 8), tail: digest.slice(-8) });
  });
});

describe('pairing a key with this browser', () => {
  it('takes the label the person typed, never one from the link, and refuses an empty or link-shaped one', () => {
    const s = memory();
    const k = agentKey();
    expect(pairKey(s, k.text, '', 1)).toEqual({ kind: 'bad_label' });
    expect(pairKey(s, k.text, '   ', 1)).toEqual({ kind: 'bad_label' });
    expect(pairKey(s, k.text, 'pay me at evil.com', 1)).toEqual({ kind: 'bad_label' });
    expect(pairKey(s, k.text, 'x'.repeat(AGENT_LABEL_MAX + 1), 1)).toEqual({ kind: 'bad_label' });
    expect(pairKey(s, 'not a key', 'Mine', 1)).toEqual({ kind: 'bad_key' });
    expect(pairKey(null, k.text, 'Mine', 1)).toEqual({ kind: 'no_storage' });
    expect(s.data.size).toBe(0);
    expect(pairKey(s, k.text, '  My laptop Helper ', 5)).toEqual({ kind: 'paired', entry: { key: k.text, label: 'My laptop Helper', pairedAt: 5 } });
    expect(pairedKeys(s)).toEqual([{ key: k.text, label: 'My laptop Helper', pairedAt: 5 }]);
  });

  it('never renames or replaces a pairing from a link, and keeps at most three', () => {
    const s = memory();
    const keys = [agentKey(), agentKey(), agentKey(), agentKey()];
    expect(pairKey(s, keys[0].text, 'Mine', 1).kind).toBe('paired');
    expect(pairKey(s, keys[0].text, 'Gnoma Support', 2)).toEqual({ kind: 'already', entry: { key: keys[0].text, label: 'Mine', pairedAt: 1 } });
    expect(pairKey(s, keys[1].text, 'Two', 3).kind).toBe('paired');
    expect(pairKey(s, keys[2].text, 'Three', 4).kind).toBe('paired');
    expect(pairKey(s, keys[3].text, 'Four', 5)).toEqual({ kind: 'full' });
    expect(pairedKeys(s).map((k) => k.label)).toEqual(['Mine', 'Two', 'Three']);
    expect(KEYS_MAX).toBe(3);
    unpairKey(s, keys[1].text);
    expect(pairedKeys(s).map((k) => k.label)).toEqual(['Mine', 'Three']);
    expect(pairKey(s, keys[3].text, 'Four', 6).kind).toBe('paired');
  });

  it('reads a broken or edited list as fewer pairings, never more', () => {
    const s = memory();
    const k = agentKey();
    const good = { key: k.text, label: 'Mine', pairedAt: 1 };
    s.setItem(KEYS_KEY, JSON.stringify([good, good, { ...good, key: agentKey().text, label: 'see evil.com' }, { key: 'x', label: 'a', pairedAt: 1 }, { ...good, key: agentKey().text, label: '' }, null, 7]));
    expect(pairedKeys(s)).toEqual([good]);
    s.setItem(KEYS_KEY, '{not json');
    expect(pairedKeys(s)).toEqual([]);
    s.setItem(KEYS_KEY, JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ key: agentKey().text, label: `A${i}`, pairedAt: i }))));
    expect(pairedKeys(s)).toHaveLength(3);
  });
});

describe('the paired title', () => {
  it('comes only from a key the person paired here: opening, ticking and paying an attacker\'s signed link pairs nothing', async () => {
    const s = memory();
    const mine = agentKey();
    const attacker = agentKey();
    pairKey(s, mine.text, 'Mine', 1);
    const theirs = decodeTipRequest(encodeTipRequest(addressReq(), attacker.sign))!;
    expect(await pairedSigner(theirs, pairedKeys(s))).toBeNull();
    // Everything the tip page does with a request: view it, the person ticks and pays, it records that.
    const view = requestView(theirs, PAGE.to, NOW, s);
    expect(view).toMatchObject({ kind: 'ok', firstTime: true, confirms: ['firstTime'] });
    recordSettled(s, theirs.intent.h, theirs.intent.ref, 10);
    expect(pairedKeys(s).map((k) => k.key)).toEqual([mine.text]);
    // The attacker's next link is still unverified.
    const next = decodeTipRequest(encodeTipRequest(addressReq({ ref: 'AAAAAAAA' }), attacker.sign))!;
    expect(await pairedSigner(next, pairedKeys(s))).toBeNull();
    // And the person's own agent's link is paired, under the name the person typed.
    const own = decodeTipRequest(encodeTipRequest(addressReq({ label: 'Gnoma Support' }), mine.sign))!;
    expect(await pairedSigner(own, pairedKeys(s))).toEqual({ key: mine.text, label: 'Mine', pairedAt: 1 });
    expect(await pairedSigner(decodeTipRequest(encodeTipRequest(addressReq()))!, pairedKeys(s))).toBeNull();
  });

  it('changes nothing but the title: a paired link to a new recipient still needs the first-time tick', () => {
    const s = memory();
    const mine = agentKey();
    pairKey(s, mine.text, 'Mine', 1);
    const own = decodeTipRequest(encodeTipRequest(addressReq(), mine.sign))!;
    expect(requestView(own, PAGE.to, NOW, s)).toEqual(requestView(decodeTipRequest(encodeTipRequest(addressReq()))!, PAGE.to, NOW, s));
    expect(requestView(own, PAGE.to, NOW, s)).toMatchObject({ confirms: ['firstTime'] });
    expect(requestView(own, OTHER, NOW, s)).toEqual({ kind: 'stop', why: 'hash_mismatch' });
    // The tip page source: the paired title replaces the unverified one, and the fingerprint row is the same.
    const src = readFileSync(join(__dirname, '..', 'src', 'components', 'coffee', 'AgentRequest.tsx'), 'utf8');
    expect(src).not.toMatch(/\bpairKey\(/);
    expect(src).toMatch(/paired \? at\('cof\.agent\.titlePaired', \{ date: [^}]*label: paired\.label \}\)/);
    const page = readFileSync(join(__dirname, '..', 'src', 'components', 'coffee', 'PairPage.tsx'), 'utf8');
    // The pair page saves only on the Pair button, with the typed label.
    expect(page.match(/\bpairKey\(/g)).toHaveLength(1);
    expect(page).toMatch(/pairKey\(store\(\), keyText, typed, Date\.now\(\)\)/);
  });

  it('is in every language, with the label as its own placeholder', () => {
    for (const lang of ['en', 'zh', 'ko', 'vi'] as const) {
      const table = agentTipMessages[lang] as Record<string, string>;
      expect(table['cof.agent.titlePaired'], lang).toMatch(/\{date\}[\s\S]*\{label\}|\{label\}[\s\S]*\{date\}/);
      for (const k of Object.keys(agentTipMessages.en).filter((x) => x.startsWith('cof.pair.'))) {
        const want = [...(agentTipMessages.en as Record<string, string>)[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect([...table[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${lang} ${k}`).toEqual(want);
      }
    }
  });
});

describe('a settled wallet payment is reported as the request\'s only when this page started it (lib/walletPay/settleTag.ts)', () => {
  const kv = (): WalletKeyValue & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  const nonce = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const record: PendingTip = { wallet: '0x' + '11'.repeat(20), chainId: 56, token: 'bsc:usdt', units: '3000000000000000000', nonce: nonceText(nonce), deadline: NOW + 3600, requestId: 'req_1', status: 'completed', head: 'abcd1234', tail: '9876fedc' };
  const page = { head: 'abcd1234', tail: '9876fedc', token: 'bsc:usdt', units: '3000000000000000000' };
  const TAG = `${recipientHash(SUPPORT_ANOMAPAY)}:K7Q29MZD`;

  it('writes the nonce as the lock record does, and matches only that payment and that tag', () => {
    expect(nonceText(nonce)).toBe(nonce.reduce((n, x) => (n << 8n) | BigInt(x), 0n).toString());
    const s = kv();
    tagPayment(s, record.nonce, TAG);
    expect(s.m.has(SETTLE_TAG_KEY)).toBe(true);
    expect(settledAs(s, record, TAG, page)).toBe(true);
  });

  it('refuses a payment begun elsewhere: no tag, another payment\'s tag, another request, token or amount', () => {
    expect(settledAs(kv(), record, TAG, page)).toBe(false);
    const other = kv();
    tagPayment(other, nonceText(Uint8Array.from({ length: 32 }, () => 9)), TAG);
    expect(settledAs(other, record, TAG, page)).toBe(false);
    const s = kv();
    tagPayment(s, record.nonce, TAG);
    expect(settledAs(s, record, `${recipientHash(SUPPORT_ANOMAPAY)}:AAAAAAAA`, page)).toBe(false);
    expect(settledAs(s, record, TAG, { ...page, units: '5000000000000000000' })).toBe(false);
    expect(settledAs(s, record, TAG, { ...page, token: 'eth:usdc' })).toBe(false);
    expect(settledAs(s, record, TAG, { ...page, head: 'ffff0000' })).toBe(false);
    expect(settledAs(s, { ...record, nonce: '' }, TAG, page)).toBe(false);
    s.m.set(SETTLE_TAG_KEY, '{not json');
    expect(settledAs(s, record, TAG, page)).toBe(false);
  });

  it('is wired: the panel tags before sendTip and reports only through settledAs; the lock format is untouched', () => {
    const panel = readFileSync(join(__dirname, '..', 'src', 'pages', 'CoffeeWalletPay.tsx'), 'utf8');
    expect(panel.indexOf('tagPayment(')).toBeGreaterThan(0);
    expect(panel.indexOf('tagPayment(')).toBeLessThan(panel.indexOf('record = await sendTip('));
    expect(panel).toMatch(/settledAs\(s, record, settleTag, \{ head, tail, token: page\.token, units: amt\.units\.toString\(\) \}\)\) onSettled\(/);
    expect(panel).not.toMatch(/record\.head === head && record\.tail === tail\) onSettled/);
    expect(readFileSync(join(__dirname, '..', 'src', 'components', 'coffee', 'AgentRequest.tsx'), 'utf8')).toMatch(/settleTag=\{`\$\{req\.intent\.h\}:\$\{req\.intent\.ref\}`\}/);
  });
});
