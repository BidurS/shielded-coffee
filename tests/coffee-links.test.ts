import { describe, expect, it } from 'vitest';
import {
  COFFEE_NAME_MAX, COFFEE_NOTE_MAX, decodeCoffeePage, encodeCoffeePage, encodeCoffeePageCompact, encodePayAddress, payAddressBytes, readCoffeeHash, tipTarget,
  type CoffeePage,
} from '../shared/anomapay';
import { COFFEE_ENS_NAME, coffeeEnsAmounts, coffeeEnsLink, coffeeEnsNameFits, coffeeEnsPage, coffeeEnsQuery, coffeeShortLink } from '../shared/coffee-links';

/**
 * Shielded Coffee link styles (shared/coffee-links.ts): the compact (version 2) payload against
 * version 1, property-style over random valid pages, and every way a version 2 payload can be cut
 * or changed. The tip page renders whichever it gets through the same tipTarget.
 */

/** A small deterministic PRNG (mulberry32), so a failure can be replayed from its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAME_CHARS = [...'abcXYZ019 -_.!?éñ中文한국어Tiếng☕🙂'];
const TOKENS = ['bsc:usdt', 'bsc:usdc', 'ethereum:usdc', 'arbitrum-one:usdt.e', 'base:weth'];

function randomPage(r: () => number): CoffeePage {
  const keys = Uint8Array.from({ length: 131 }, () => Math.floor(r() * 256));
  // Some leading zero bytes now and then: base58's leading '1's must survive the round trip.
  if (r() < 0.2) keys[0] = 0;
  if (r() < 0.1) keys[1] = 0;
  const text = (max: number) => {
    const n = 1 + Math.floor(r() * max);
    let s = '';
    for (let i = 0; i < n; i++) s += NAME_CHARS[Math.floor(r() * NAME_CHARS.length)];
    // The limits count UTF-16 units (an emoji is two).
    let cps = [...s.trim()];
    while (cps.join('').length > max) cps = cps.slice(0, -1);
    return cps.join('').trim() || 'x';
  };
  // Above zero, at most 1,000,000, at most 18 decimals.
  const amount = () => {
    const whole = String(1 + Math.floor(r() * 10 ** (1 + Math.floor(r() * 5))));
    return r() < 0.4 ? `${whole}.${String(1 + Math.floor(r() * 999))}` : whole;
  };
  const amounts = Array.from({ length: 1 + Math.floor(r() * 4) }, amount);
  const page: CoffeePage = { to: encodePayAddress(keys), name: text(COFFEE_NAME_MAX), token: TOKENS[Math.floor(r() * TOKENS.length)], amounts };
  if (r() < 0.6) page.note = text(COFFEE_NOTE_MAX);
  return page;
}

const PAGE: CoffeePage = { to: encodePayAddress(Uint8Array.from({ length: 131 }, (_, i) => (i * 31 + 7) & 0xff)), name: 'Mai', token: 'bsc:usdt', amounts: ['1', '3', '5'] };

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

describe('compact (version 2) tip page links', () => {
  it('round-trips v1 ↔ v2 for random valid pages, with the same tipTarget', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const page = randomPage(rng(seed));
      const v1 = encodeCoffeePage(page);
      const v2 = encodeCoffeePageCompact(page);
      const from1 = decodeCoffeePage(v1);
      const from2 = decodeCoffeePage(v2);
      expect(from1, `seed ${seed}`).not.toBeNull();
      expect(from2, `seed ${seed}`).toEqual(from1);
      // Re-encoding either way gives the same payloads back.
      expect(encodeCoffeePage(from2!)).toBe(v1);
      expect(encodeCoffeePageCompact(from1!)).toBe(v2);
      expect(tipTarget(from2!, from2!.amounts[0])).toEqual(tipTarget(from1!, from1!.amounts[0]));
      expect(v2.length, `seed ${seed}`).toBeLessThan(v1.length);
    }
  });

  it('starts with the version byte and the 135 Pay Address bytes', () => {
    const bytes = unb64(encodeCoffeePageCompact(PAGE));
    expect(bytes[0]).toBe(2);
    expect([...bytes.subarray(1, 136)]).toEqual([...payAddressBytes(PAGE.to)!]);
  });

  it('is about two thirds of a version 1 link for a typical page', () => {
    const v1 = encodeCoffeePage(PAGE).length;
    const v2 = encodeCoffeePageCompact(PAGE).length;
    // 216 against 316 characters for this page: the address alone is 180 base64 characters.
    expect(v2 / v1).toBeLessThan(0.7);
    expect(v2).toBeLessThan(230);
  });

  it('is read from a fragment exactly like version 1', () => {
    const v2 = encodeCoffeePageCompact(PAGE);
    expect(readCoffeeHash(`#${v2}`)).toEqual(PAGE);
    expect(readCoffeeHash(`#/coffee#${v2}).`)).toEqual(PAGE);
  });

  it('rejects every truncation of a valid payload, at the byte and at the character', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const v2 = encodeCoffeePageCompact(randomPage(rng(seed)));
      const bytes = unb64(v2);
      for (let n = 0; n < bytes.length; n++) expect(decodeCoffeePage(b64(bytes.subarray(0, n))), `seed ${seed} bytes ${n}`).toBeNull();
      // A character cut off the end may still decode to whole bytes: never to a page.
      for (let n = 1; n < v2.length; n++) expect(decodeCoffeePage(v2.slice(0, n)), `seed ${seed} chars ${n}`).toBeNull();
    }
  });

  it('rejects a changed Pay Address byte (the CRC), extra bytes and a wrong version', () => {
    const bytes = unb64(encodeCoffeePageCompact(PAGE));
    for (let i = 1; i <= 135; i++) {
      const changed = bytes.slice();
      changed[i] ^= 0x01;
      expect(decodeCoffeePage(b64(changed)), `byte ${i}`).toBeNull();
    }
    expect(decodeCoffeePage(b64(Uint8Array.from([...bytes, 0])))).toBeNull();
    for (const v of [0, 1, 3, 0xff]) expect(decodeCoffeePage(b64(Uint8Array.from([v, ...bytes.subarray(1)]))), `version ${v}`).toBeNull();
  });

  it('rejects malformed fields: amount count, lengths, varints, UTF-8 and values checkCoffeePage refuses', () => {
    const addr = [...payAddressBytes(PAGE.to)!];
    const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
    const utf8 = (s: string) => [...new TextEncoder().encode(s)];
    const field = (b: number[]) => [b.length, ...b];
    const build = (o: { token?: number[]; count?: number; amounts?: number[][]; name?: number[]; note?: number[] } = {}) =>
      b64(Uint8Array.from([2, ...addr, ...(o.token ?? field(ascii('bsc:usdt'))), o.count ?? (o.amounts ?? [field(ascii('1'))]).length, ...(o.amounts ?? [field(ascii('1'))]).flat(), ...(o.name ?? field(utf8('Mai'))), ...(o.note ?? field([]))]));
    // The baseline decodes, so each case below fails for its own reason only.
    expect(decodeCoffeePage(build())).toEqual({ to: PAGE.to, name: 'Mai', token: 'bsc:usdt', amounts: ['1'] });
    expect(decodeCoffeePage(build({ count: 0, amounts: [] }))).toBeNull();
    expect(decodeCoffeePage(build({ count: 5, amounts: Array.from({ length: 5 }, () => field(ascii('1'))) }))).toBeNull();
    expect(decodeCoffeePage(build({ count: 2 }))).toBeNull(); // says two amounts, carries one
    expect(decodeCoffeePage(build({ token: [200, ...ascii('bsc:usdt')] }))).toBeNull(); // length past the end
    expect(decodeCoffeePage(build({ token: [0x88, 0x80, 0x00, ...ascii('bsc:usdt')] }))).toBeNull(); // a three-byte varint
    expect(decodeCoffeePage(build({ token: field(ascii('BSC:USDT')) }))).toBeNull();
    expect(decodeCoffeePage(build({ amounts: [field(ascii('01'))] }))).toBeNull();
    expect(decodeCoffeePage(build({ amounts: [field(ascii('1e3'))] }))).toBeNull();
    expect(decodeCoffeePage(build({ name: field([0xff, 0xfe]) }))).toBeNull(); // not UTF-8
    expect(decodeCoffeePage(build({ name: field([]) }))).toBeNull(); // no name
    expect(decodeCoffeePage(build({ name: field(utf8(' Mai')) }))).toBeNull(); // text checkCoffeePage would trim
    expect(decodeCoffeePage(build({ name: field(utf8('a'.repeat(COFFEE_NAME_MAX + 1))) }))).toBeNull();
    expect(decodeCoffeePage(build({ name: field(utf8('Bi‮dur')) }))).toBeNull(); // a format character
    expect(decodeCoffeePage(build({ note: field(utf8('n'.repeat(COFFEE_NOTE_MAX + 1)).slice(0, 127)) }))).not.toBeNull();
    // A note past 127 bytes takes a two-byte length.
    const long = utf8('ü'.repeat(70));
    expect(decodeCoffeePage(build({ note: [(long.length & 0x7f) | 0x80, long.length >> 7, ...long] }))?.note).toBe('ü'.repeat(70));
    expect(decodeCoffeePage(build({ note: [long.length, ...long] }))).toBeNull(); // a one-byte length that reads wrong
  });

  it('keeps every version 1 link working', () => {
    const v1 = encodeCoffeePage({ ...PAGE, note: 'Thanks' });
    expect(JSON.parse(new TextDecoder().decode(unb64(v1)))).toMatchObject({ v: 1 });
    expect(decodeCoffeePage(v1)).toEqual({ ...PAGE, note: 'Thanks' });
  });
});

describe('ENS name and short code links', () => {
  it('builds the ENS link with the language prefix and amounts only when they are not 1, 3, 5', () => {
    expect(coffeeEnsLink('gnoma.eth')).toBe('https://exploreanoma.com/coffee/gnoma.eth');
    expect(coffeeEnsLink('gnoma.eth', { lang: 'vi', amounts: ['1', '3', '5'] })).toBe('https://exploreanoma.com/vi/coffee/gnoma.eth');
    expect(coffeeEnsLink('gnoma.eth', { lang: 'en', amounts: ['2', '5'] })).toBe('https://exploreanoma.com/coffee/gnoma.eth?a=2,5');
    expect(coffeeEnsLink('gnoma.eth', { lang: 'zh', amounts: ['0.5'] })).toBe('https://exploreanoma.com/zh/coffee/gnoma.eth?a=0.5');
    expect(coffeeEnsQuery(['bad'])).toBe('');
  });

  it('reads ?a= as one to four valid amounts, else the default', () => {
    expect(coffeeEnsAmounts('')).toEqual(['1', '3', '5']);
    expect(coffeeEnsAmounts('?a=2,5')).toEqual(['2', '5']);
    expect(coffeeEnsAmounts('?a=2,%205&walletpay=1')).toEqual(['2', '5']);
    for (const q of ['?a=', '?a=1,2,3,4,5', '?a=-1', '?a=1e3', '?a=01', '?a=2,,5', '?a=<b>']) expect(coffeeEnsAmounts(q), q).toEqual(['1', '3', '5']);
  });

  it('accepts .eth names only, lower case, with nothing a path or query could carry', () => {
    for (const ok of ['gnoma.eth', 'a.b.eth', '中文.eth', '🙂.eth']) expect(COFFEE_ENS_NAME.test(ok), ok).toBe(true);
    for (const bad of ['gnoma', 'Gnoma.eth', 'gnoma.com', '.eth', 'a/b.eth', 'a?.eth', 'a#.eth', 'a%2f.eth', 'a b.eth']) expect(COFFEE_ENS_NAME.test(bad), bad).toBe(false);
  });

  it('makes a tip page only from an ENS name a tip page can carry as its name', () => {
    const address = encodePayAddress(Uint8Array.from({ length: 131 }, (_, i) => (i * 11 + 3) & 0xff));
    const at = (name: string) => ({ name, address, head: address.slice(0, 10), tail: address.slice(-10) });
    const fits = `${'a'.repeat(COFFEE_NAME_MAX - 4)}.eth`;
    const long = 'averylongprojectnamefordonations-tips.eth';
    expect(long.length).toBeGreaterThan(COFFEE_NAME_MAX);
    // A valid ENS link name, but too long to be the page's name: the builder refuses it, and the
    // tip page treats it as an incomplete link instead of a name without a record.
    expect(COFFEE_ENS_NAME.test(long)).toBe(true);
    expect(coffeeEnsNameFits(long)).toBe(false);
    expect(coffeeEnsPage(at(long), ['1', '3', '5'])).toBeNull();
    expect(coffeeEnsNameFits(fits)).toBe(true);
    expect(coffeeEnsPage(at(fits), ['2'])).toEqual({ to: address, name: fits, token: 'bsc:usdt', amounts: ['2'] });
    expect(tipTarget(coffeeEnsPage(at(fits), ['2'])!, '2')?.address).toBe(address);
  });

  it('builds the short link', () => {
    expect(coffeeShortLink('Ab12Cd')).toBe('https://exploreanoma.com/c/Ab12Cd');
    expect(coffeeShortLink('Ab12Cd', 'http://localhost:8787')).toBe('http://localhost:8787/c/Ab12Cd');
  });
});
