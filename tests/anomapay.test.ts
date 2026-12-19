import { base58 } from '@scure/base';
import { describe, expect, it } from 'vitest';
import {
  anomapayPayUrl, anomapaySendUrl, base58Decode, base58Encode, checkCoffeePage, coffeeLinks, coffeePayloadOf, crc32, decodeCoffeePage,
  decodePayRequest, encodeCoffeePage, encodePayAddress, encodePayRequest, isAmount, isPayAddress,
  parseConfig, payAddressBytes, payAddressShort, payFingerprint, readCoffeeHash, tipTarget, tokenLabel,
} from '../shared/anomapay';
import { coffeeEmbedUrl, coffeeIframeSnippet, COFFEE_WIDGET } from '../src/lib/widgets';


/** Four made-up public keys (33 + 33 + 33 + 32 bytes), shaped like compressed secp256k1 keys. */
const keys = (seed: number) => {
  const k = Uint8Array.from({ length: 131 }, (_, i) => (i * 7 + seed * 13 + 5) & 0xff);
  k[0] = 0x02; k[33] = 0x03; k[66] = 0x02;
  return k;
};
const ADDR = encodePayAddress(keys(1));
const OTHER = encodePayAddress(keys(2));

/** The SDK's encoding, written out with an independent base58 (viem's @scure/base) for comparison. */
const sdkPayAddress = (k: Uint8Array) => {
  const out = new Uint8Array(135);
  out.set(k);
  new DataView(out.buffer).setUint32(131, crc32(k)); // big-endian, as the SDK writes it
  return base58.encode(out);
};
/** The app's NN(): base58( address bytes ‖ utf8("token|amount") ). */
const appPayRequest = (address: string, token: string, amount: string) => {
  const a = base58.decode(address), t = new TextEncoder().encode(`${token}|${amount}`);
  const out = new Uint8Array(a.length + t.length);
  out.set(a); out.set(t, a.length);
  return base58.encode(out);
};

describe('base58 and CRC-32', () => {
  it('match the standard vectors', () => {
    expect(base58Encode(new TextEncoder().encode('Hello World'))).toBe('JxF12TrwUP45BMd');
    expect(base58Encode(Uint8Array.from([0, 0, 1]))).toBe('112');
    expect([...base58Decode('112')]).toEqual([0, 0, 1]);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('agree with an independent base58 on random bytes', () => {
    for (let n = 0; n < 50; n++) {
      const bytes = Uint8Array.from({ length: (n * 11) % 140 }, (_, i) => (i * 31 + n * 17) & 0xff);
      if (n % 5 === 0 && bytes.length) bytes[0] = 0;
      expect(base58Encode(bytes)).toBe(base58.encode(bytes));
      expect([...base58Decode(base58.encode(bytes))]).toEqual([...bytes]);
    }
  });

  it('refuses characters outside the alphabet', () => {
    expect(() => base58Decode('0OIl')).toThrow();
  });
});

describe('Pay Address', () => {
  it('is built the way the SDK builds it, and read back', () => {
    expect(ADDR).toBe(sdkPayAddress(keys(1)));
    expect(ADDR.length).toBeGreaterThanOrEqual(184);
    expect(isPayAddress(ADDR)).toBe(true);
    expect(isPayAddress(`  ${ADDR}\n`)).toBe(true);
    expect(payAddressBytes(ADDR)?.subarray(0, 131)).toEqual(keys(1));
  });

  it('rejects a typo, a wrong length, an EVM address and junk', () => {
    const swapped = ADDR.slice(0, 50) + (ADDR[50] === 'a' ? 'b' : 'a') + ADDR.slice(51);
    expect(isPayAddress(swapped)).toBe(false);
    expect(isPayAddress(ADDR.slice(0, -1))).toBe(false);
    expect(isPayAddress('0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607')).toBe(false);
    expect(isPayAddress('')).toBe(false);
    expect(isPayAddress('1'.repeat(185))).toBe(false);
    expect(isPayAddress('x'.repeat(5000))).toBe(false);
  });

  it('shortens to the first and last six characters', () => {
    expect(payAddressShort(ADDR)).toBe(`${ADDR.slice(0, 6)}…${ADDR.slice(-6)}`);
  });
});

describe('payment requests (anomapay.app /personal/pay/<data>)', () => {
  it('encode byte-for-byte like the app, and decode back', () => {
    const req = { payAddress: ADDR, token: 'bsc:usdt', amount: '2.5' };
    const data = encodePayRequest(req);
    expect(data).toBe(appPayRequest(ADDR, 'bsc:usdt', '2.5'));
    expect(decodePayRequest(data)).toEqual(req);
    expect(anomapayPayUrl(req)).toBe(`https://anomapay.app/personal/pay/${data}`);
  });

  it('refuse bad parts on the way in', () => {
    expect(() => encodePayRequest({ payAddress: 'nope', token: 'bsc:usdt', amount: '1' })).toThrow();
    expect(() => encodePayRequest({ payAddress: ADDR, token: 'BSC:USDT', amount: '1' })).toThrow();
    expect(() => encodePayRequest({ payAddress: ADDR, token: 'bsc:usdt|9', amount: '1' })).toThrow();
    for (const amount of ['0', '-1', '1e3', '01', '1.', '.5', '1,5', '1000001', '1|2']) {
      expect(() => encodePayRequest({ payAddress: ADDR, token: 'bsc:usdt', amount })).toThrow();
    }
  });

  it('refuse a request with a broken address, extra fields or junk', () => {
    expect(decodePayRequest(appPayRequest(ADDR, 'bsc:usdt', '1|5'))).toBeNull();
    expect(decodePayRequest(appPayRequest(ADDR, 'bsc:usdt', ''))).toBeNull();
    expect(decodePayRequest(base58.encode(payAddressBytes(ADDR)!))).toBeNull();
    expect(decodePayRequest('not-base58!')).toBeNull();
  });

  it('accept sensible amounts only', () => {
    expect(['1', '0.5', '2.25', '1000000', '0.000001'].every(isAmount)).toBe(true);
    expect(['0', '0.0', '1000000.01', ''].some(isAmount)).toBe(false);
  });

  it('build a send link with the recipient filled in', () => {
    const url = new URL(anomapaySendUrl(ADDR, 'bsc:usdc'));
    expect(url.origin + url.pathname).toBe('https://anomapay.app/personal/send');
    expect(url.searchParams.get('address')).toBe(ADDR);
    expect(url.searchParams.get('token')).toBe('bsc:usdc');
    expect(() => anomapaySendUrl('0xabc')).toThrow();
  });
});

describe('Shielded Coffee links', () => {
  const page = { to: ADDR, name: 'Mai 🍵', token: 'bsc:usdt', amounts: ['1', '3', '5'], note: 'Thanks for Gnoma!' };

  it('round-trip, URL-safe and short enough to share', () => {
    const payload = encodeCoffeePage(page);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload.length).toBeLessThan(450);
    expect(decodeCoffeePage(payload)).toEqual(page);
    const { note: _note, ...noNote } = page;
    expect(decodeCoffeePage(encodeCoffeePage(noNote))).toEqual(noNote);
  });

  it('reject pages that would mislead or break', () => {
    expect(checkCoffeePage({ ...page, to: OTHER.slice(1) })).toBeNull();
    expect(checkCoffeePage({ ...page, name: '' })).toBeNull();
    expect(checkCoffeePage({ ...page, name: 'x'.repeat(41) })).toBeNull();
    expect(checkCoffeePage({ ...page, name: 'evil‮name' })).toBeNull();
    expect(checkCoffeePage({ ...page, note: 'line\nbreak' })).toBeNull();
    // Invisible or direction-changing characters a look-alike name could hide behind.
    for (const ch of ['\u061C', '\u2028', '\u2029', '\u2060', '\u2064', '\u00AD', '\u3164', '\u115F', '\u1160', '\uFFA0', '\u{E0041}', '\u200B', '\uFEFF']) {
      expect(checkCoffeePage({ ...page, name: `Ali${ch}ce` }), `U+${ch.codePointAt(0)!.toString(16)}`).toBeNull();
      expect(checkCoffeePage({ ...page, note: `a${ch}b` }), `U+${ch.codePointAt(0)!.toString(16)}`).toBeNull();
    }
    expect(checkCoffeePage({ ...page, name: '\u3164\u3164\u3164' })).toBeNull();
    // Ordinary text in any script, with emoji, still passes.
    expect(checkCoffeePage({ ...page, name: 'Nguyễn 咖啡 커피 ☕' })?.name).toBe('Nguyễn 咖啡 커피 ☕');
    expect(checkCoffeePage({ ...page, amounts: [] })).toBeNull();
    expect(checkCoffeePage({ ...page, amounts: ['1', '2', '3', '4', '5'] })).toBeNull();
    expect(checkCoffeePage({ ...page, amounts: [5] })).toBeNull();
    expect(checkCoffeePage({ ...page, token: 'usdt' })).toBeNull();
    expect(decodeCoffeePage('')).toBeNull();
    expect(decodeCoffeePage('!!!')).toBeNull();
    expect(decodeCoffeePage(btoa('{"v":2}'))).toBeNull();
    expect(decodeCoffeePage('A'.repeat(2000))).toBeNull();
  });

  it('build the links a creator shares: the site, its IPFS copy (hash route) and the button widget, page in the fragment', () => {
    const p = encodeCoffeePage(page);
    expect(coffeeLinks(p)).toEqual({ web: `https://exploreanoma.com/coffee#${p}`, ipfs: `https://gnoma.eth.limo/#/coffee#${p}` });
    expect(coffeeLinks(p, { lang: 'zh' })).toEqual({ web: `https://exploreanoma.com/zh/coffee#${p}`, ipfs: `https://gnoma.eth.limo/#/zh/coffee#${p}` });
    expect(coffeeLinks(p, { lang: 'en', origin: 'https://x.test' }).web).toBe(`https://x.test/coffee#${p}`);
    expect(coffeeLinks(p, { lang: 'fr' }).web).toBe(`https://exploreanoma.com/coffee#${p}`);
    // Nothing about the page goes before the '#', so no server is ever sent it.
    for (const url of [...Object.values(coffeeLinks(p)), coffeeEmbedUrl('https://exploreanoma.com', p, { lang: 'ko' })]) {
      const u = new URL(url);
      expect(u.pathname + u.search, url).not.toContain(p);
    }
    expect(coffeeEmbedUrl('https://exploreanoma.com', p)).toBe(`https://exploreanoma.com/embed/coffee#${p}`);
    expect(coffeeEmbedUrl('https://exploreanoma.com', p, { lang: 'vi' })).toBe(`https://exploreanoma.com/embed/coffee?lang=vi#${p}`);
  });

  it('give the button widget the same frame attributes as every other widget', () => {
    const p = encodeCoffeePage(page);
    const html = coffeeIframeSnippet('https://exploreanoma.com', p, { lang: 'zh' }, { title: 'A "quoted" <title>' });
    expect(html).toMatch(new RegExp(`^<iframe src="https://exploreanoma.com/embed/coffee\\?lang=zh#${p}" title="A &quot;quoted&quot; &lt;title&gt;" width="360" height="${COFFEE_WIDGET.height}" `));
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"');
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(html).not.toMatch(/allow-top-navigation|allow-forms/);
    expect(coffeeIframeSnippet('https://exploreanoma.com', p)).toContain(`title="${COFFEE_WIDGET.title}"`);
  });

  it('read the page from the fragment the router hands over, on the site and on the IPFS copy', () => {
    const p = encodeCoffeePage(page);
    // BrowserRouter: /coffee#p → hash "#p". HashRouter: /#/coffee#p → the route's own hash, also "#p".
    expect(readCoffeeHash(`#${p}`)).toEqual(page);
    expect(readCoffeeHash(p)).toEqual(page);
    // The whole hash route pasted where only the fragment was expected, and punctuation a chat app glued on.
    expect(coffeePayloadOf(`#/coffee#${p}`)).toBe(p);
    expect(readCoffeeHash(`#/zh/coffee#${p}`)).toEqual(page);
    expect(readCoffeeHash(`#${p}).`)).toEqual(page);
    expect(readCoffeeHash(` #${p} `)).toEqual(page);
    // Missing, cut short or changed: no page.
    expect(readCoffeeHash('')).toBeNull();
    expect(readCoffeeHash('#')).toBeNull();
    expect(readCoffeeHash(`#${p.slice(0, -12)}`)).toBeNull();
    expect(readCoffeeHash(`#${p.slice(0, 40)}x${p.slice(41)}`)).toBeNull();
  });

  it('name tokens the way the picker does', () => {
    expect(tokenLabel('bsc:usdt')).toBe('USDT · BNB Chain');
    expect(tokenLabel('ethereum:usdc')).toBe('USDC · Ethereum');
    expect(tokenLabel('newchain:abc')).toBe('ABC · newchain');
  });
});

describe('a tip page pays exactly the address it shows', () => {
  const page = { to: ADDR, name: 'Mai', token: 'bsc:usdt', amounts: ['1', '3', '5'] };

  it('takes the fingerprint, the pay link and the send link from the one decoded address', () => {
    const links = coffeeLinks(encodeCoffeePage(page));
    // What a supporter's browser does: read the page back out of the shared link's fragment.
    const decoded = readCoffeeHash(new URL(links.web).hash)!;
    expect(decoded.to).toBe(ADDR);
    for (const amount of ['1', '2.5', '1000000']) {
      const target = tipTarget(decoded, amount)!;
      expect(target.address).toBe(ADDR);
      // The fingerprint the payer is asked to check in AnomaPay.
      expect([target.head, target.tail]).toEqual([ADDR.slice(0, 10), ADDR.slice(-10)]);
      expect(payFingerprint(ADDR)).toEqual({ head: target.head, tail: target.tail });
      // The pay button's link, decoded the way AnomaPay reads it.
      const pay = new URL(target.payUrl!);
      expect(pay.origin).toBe('https://anomapay.app');
      expect(decodePayRequest(pay.pathname.replace('/personal/pay/', ''))).toEqual({ payAddress: ADDR, token: 'bsc:usdt', amount });
      // The send form's link.
      const send = new URL(target.sendUrl);
      expect(send.origin + send.pathname).toBe('https://anomapay.app/personal/send');
      expect(send.searchParams.get('address')).toBe(ADDR);
    }
  });

  it('gives no target, and no link, for an address that is not one or an amount that is not one', () => {
    expect(tipTarget({ to: ADDR.slice(0, -1) + (ADDR.endsWith('a') ? 'b' : 'a'), token: 'bsc:usdt' }, '1')).toBeNull();
    expect(tipTarget({ to: ADDR, token: 'BSC USDT' }, '1')).toBeNull();
    expect(tipTarget(page, '0')!.payUrl).toBeNull();
    expect(tipTarget(page, '')!.payUrl).toBeNull();
    expect(payFingerprint('not an address')).toBeNull();
  });
});

describe("AnomaPay's backend configuration", () => {
  it('lists enabled mainnet tokens the way the app names them', () => {
    const tokens = parseConfig({
      configurations: [
        { chain: 'bsc', enabled: true, testnet: false, tokens: [{ symbol: 'USDT', address: '0x55d3', decimals: 18 }, { symbol: 'USDC' }] },
        { chain: 'base-sepolia', enabled: true, testnet: true, tokens: [{ symbol: 'USDC' }] },
        { chain: 'monad', enabled: false, tokens: [{ symbol: 'MON' }] },
        { chain: 'bad chain', enabled: true, tokens: [{ symbol: 'X' }] },
      ],
    });
    expect(tokens?.map((t) => t.id)).toEqual(['bsc:usdt', 'bsc:usdc']);
    expect(tokens?.[0]).toMatchObject({ label: 'USDT · BNB Chain', decimals: 18, address: '0x55d3' });
  });

  it('gives up on a body it cannot read', () => {
    expect(parseConfig(null)).toBeNull();
    expect(parseConfig({ message: 'service not available in your region' })).toBeNull();
    expect(parseConfig({ configurations: [] })).toBeNull();
  });
});
