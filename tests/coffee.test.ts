import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coffeeLinks, coffeePayloadOf, encodeCoffeePage, encodePayAddress, readCoffeeHash, tipTarget } from '../shared/anomapay';
import { coffeeHref } from '../src/lib/coffeeHref';
import {
  cleanButtonText, COFFEE_ICONS, COFFEE_LABELS, COFFEE_LAYOUT_NAMES, COFFEE_LAYOUTS, COFFEE_SIZES, coffeeEmbedUrl, coffeeFrameHeight, coffeeHtmlLink, coffeeIframeSnippet,
  coffeeMarkdown, contrastRatio, contrastText, isSafeLabel, normalizeCoffeeStyle, PARAM_ORDER, parseCoffeeStyle, RADII, type CoffeeStyleInput,
} from '../src/lib/widgets';

/**
 * The Shielded Coffee button's look (lib/widgets.ts parseCoffeeStyle, pages/CoffeeButton.tsx): every
 * option is presentation only. Where a tip goes, the token and the amounts come from the page in the
 * fragment alone, through coffeeHref, and the tip page reads no query.
 */
const keys = (seed: number) => {
  const k = Uint8Array.from({ length: 131 }, (_, i) => (i * 7 + seed * 13 + 5) & 0xff);
  k[0] = 0x02; k[33] = 0x03; k[66] = 0x02;
  return k;
};
const PAGE = { to: encodePayAddress(keys(1)), name: 'Mai [x](y) `z` <b>', token: 'bsc:usdt', amounts: ['1', '3', '5'], note: 'Thanks' };
const P = encodeCoffeePage(PAGE);
const O = 'https://exploreanoma.com';
const IPFS = 'https://gnoma.eth.limo';
const queryOf = (url: string) => new URLSearchParams(url.includes('?') ? url.slice(url.indexOf('?') + 1, url.lastIndexOf('#')) : '');

const LOOKS: CoffeeStyleInput[] = [
  {},
  { layout: 'row', size: 'lg', label: 'coffee', icon: 'heart', align: 'center', radius: 'full', note: false, via: false, accent: '#ff0', bg: 'transparent', theme: 'dark', lang: 'zh' },
  { layout: 'button', size: 'sm', label: 'custom', text: 'Fuel the newsletter', icon: 'none', align: 'end', radius: 'none', accent: '#000080', theme: 'aurora' },
  { layout: 'link', label: 'thanks', icon: 'zap', accent: '#777777', theme: 'light', lang: 'vi' },
  { layout: 'card', label: 'support', icon: 'gift', radius: 'lg', theme: 'contrast', lang: 'ko' },
];

describe('coffee button look', () => {
  it('reads back what the builder wrote, in the fixed order with defaults left out', () => {
    for (const s of LOOKS) {
      const url = coffeeEmbedUrl(O, P, s);
      expect(parseCoffeeStyle(queryOf(url)), JSON.stringify(s)).toEqual(normalizeCoffeeStyle(s));
      const k = [...queryOf(url).keys()];
      expect(k).toEqual(PARAM_ORDER.filter((x) => k.includes(x)));
    }
    expect(coffeeEmbedUrl(O, P)).toBe(`${O}/embed/coffee#${P}`);
    expect(coffeeEmbedUrl(O, P, LOOKS[1])).toBe(`${O}/embed/coffee?layout=row&size=lg&label=coffee&icon=heart&align=center&radius=full&note=0&via=0&accent=ffff00&bg=transparent&theme=dark&lang=zh#${P}`);
    expect(coffeeEmbedUrl(O, P, LOOKS[2])).toBe(`${O}/embed/coffee?layout=button&size=sm&label=custom&text=Fuel+the+newsletter&icon=none&align=end&radius=none&accent=000080&theme=aurora#${P}`);
    // Data-widget options are not coffee options.
    expect(coffeeEmbedUrl(O, P, { density: 'compact', header: false, resize: true } as never)).toBe(`${O}/embed/coffee#${P}`);
  });

  it('falls back to defaults on anything not in its lists', () => {
    const plain = normalizeCoffeeStyle();
    for (const q of ['layout=<script>', 'layout=Card', 'size=xl', 'label=Pay+now', 'icon=https://x/y.png', 'icon=%F0%9F%92%B8', 'align=left', 'radius=9999px', 'radius=12',
      'note=false', 'via=00', 'accent=red', 'accent=url(x)', 'accent=;}', 'bg=red', 'bg=transparent', 'theme=<script>', 'lang=de', 'text=Hello', 'label=custom']) {
      expect(parseCoffeeStyle(new URLSearchParams(q)), q).toEqual(plain);
    }
    expect([...COFFEE_LAYOUT_NAMES, ...COFFEE_SIZES, ...COFFEE_LABELS, ...COFFEE_ICONS, ...RADII]).toHaveLength(4 + 3 + 5 + 6 + 5);
  });

  it('shows custom text only when it is short, visible plain text', () => {
    for (const bad of ['Pay‮me', 'a‍b', '⁦x⁩', 'a b', 'tab\there', '0xabc', 'send to 0X12', 'https://x', 'see ftp://x', 'www.x', 'WWW.X.COM', '<b>', 'a > b', '@me', 'deadbeef12', '1234567',
      'x'.repeat(25), '', '   ', 'ㅤ', 'aᅟb', 'x­y',
      // Look-alikes and amounts: fullwidth forms fold (NFKC), no digit of any script, one of Latin/Greek/Cyrillic, no domains.
      'Pay ０ｘ７ａ２５…９ｃ', 'Pay 0х7a25 to me', 'ｗｗｗ．ｅｖｉｌ．ｃｏｍ', 'me＠paypal', 'Send 500 USDC', '12345 thanks', 'Tip ٣', 'рayраl', 'evil.com', 'pay.me now']) {
      expect(cleanButtonText(bad), JSON.stringify(bad)).toBeNull();
      expect(isSafeLabel(bad)).toBe(false);
    }
    const cjk = '请支持我的通讯和每周写作谢谢你们大家一起加油吧好';
    expect([...cjk]).toHaveLength(24);
    expect(cleanButtonText(cjk)).toBe(cjk);
    expect(cleanButtonText('  Fuel   the newsletter ')).toBe('Fuel the newsletter');
    expect(cleanButtonText('Café')).toBe('Café');
    expect(cleanButtonText('Thanks. Enjoy!')).toBe('Thanks. Enjoy!');
    expect(cleanButtonText('Ủng hộ tôi')).toBe('Ủng hộ tôi');
    expect(cleanButtonText('Спасибо')).toBe('Спасибо');
    expect(cleanButtonText('支持 Gnoma')).toBe('支持 Gnoma');
  });

  it('uses the tip preset when label=custom has no acceptable text', () => {
    const read = (q: string) => { const s = parseCoffeeStyle(new URLSearchParams(q)); return [s.label, s.text]; };
    expect(read('label=custom')).toEqual(['tip', undefined]);
    expect(read('label=custom&text=%40me')).toEqual(['tip', undefined]);
    expect(read('label=custom&text=Hi+there')).toEqual(['custom', 'Hi there']);
    expect(read('label=coffee&text=Hi')).toEqual(['coffee', undefined]);
    // The creator's own words never hide the real token line.
    expect(parseCoffeeStyle(new URLSearchParams('label=custom&text=Hi+there&via=0')).via).toBe(true);
    expect(parseCoffeeStyle(new URLSearchParams('label=custom&text=%40me&via=0')).via).toBe(false);
    expect(coffeeEmbedUrl(O, P, { label: 'custom', text: 'Hi there', via: false })).toBe(`${O}/embed/coffee?label=custom&text=Hi+there#${P}`);
    expect(coffeeEmbedUrl(O, P, { label: 'custom', text: '0xdeadbeef' })).toBe(`${O}/embed/coffee#${P}`);
  });

  it('sizes the frame from one table', () => {
    expect(COFFEE_LAYOUTS.card).toEqual({ width: 360, height: { sm: 148, md: 156, lg: 176 } });
    expect(COFFEE_LAYOUTS.row).toEqual({ width: 'full', height: { sm: 64, md: 72, lg: 84 } });
    expect(COFFEE_LAYOUTS.button).toEqual({ width: 240, height: { sm: 52, md: 56, lg: 68 } });
    expect(COFFEE_LAYOUTS.link).toEqual({ width: 240, height: { sm: 32, md: 36, lg: 44 } });
    expect(Object.isFrozen(COFFEE_LAYOUTS) && Object.isFrozen(COFFEE_LAYOUTS.card.height)).toBe(true);
    expect(coffeeFrameHeight('row', 'lg')).toBe(84);
    expect(coffeeIframeSnippet(O, P, { layout: 'button', size: 'lg', radius: 'full' })).toContain('width="240" height="68" style="border:0;border-radius:28px;max-width:100%"');
    expect(coffeeIframeSnippet(O, P, { layout: 'row' })).toContain('width="100%" height="72"');
    expect(coffeeIframeSnippet(O, P, {}, { title: ' ' })).toContain('title="Shielded Coffee tip button"');
  });

  it('puts the query inside the hash route, before the page, on the IPFS copy', () => {
    const url = coffeeEmbedUrl(IPFS, P, { layout: 'row', theme: 'dark' }, { hashRoute: true });
    expect(url).toBe(`${IPFS}/#/embed/coffee?layout=row&theme=dark#${P}`);
    expect(new URL(url).search).toBe('');
    expect(coffeePayloadOf(new URL(url).hash)).toBe(P);
    expect(coffeeEmbedUrl(IPFS, P, {}, { hashRoute: true })).toBe(`${IPFS}/#/embed/coffee#${P}`);
  });
});

describe('coffee button link: where a tip goes', () => {
  const allLooks: CoffeeStyleInput[] = [...LOOKS];
  for (const layout of COFFEE_LAYOUT_NAMES) for (const label of COFFEE_LABELS) for (const icon of COFFEE_ICONS) allLooks.push({ layout, label, icon, text: 'Fuel it', accent: '#123', theme: 'dim', bg: 'transparent', note: false, via: false });

  it('takes the page out of the fragment the same way with and without any look', () => {
    for (const s of allLooks) {
      for (const hashRoute of [false, true]) {
        const url = coffeeEmbedUrl(hashRoute ? IPFS : O, P, s, { hashRoute });
        expect(coffeePayloadOf(new URL(url).hash)).toBe(P);
        expect(readCoffeeHash(new URL(url).hash)).toEqual(readCoffeeHash(`#${P}`));
      }
    }
  });

  it('builds a byte-identical link for every look, with no look key in it', () => {
    const want = coffeeHref({ site: O, pathname: '/embed/coffee', hashRouter: false, locale: 'en', hash: `#${P}` });
    expect(want).toBe(`${O}/coffee#${P}`);
    for (const s of allLooks) {
      const url = new URL(coffeeEmbedUrl(O, P, s));
      // The router's hash on the site: the fragment alone (the query is location.search).
      const href = coffeeHref({ site: O, pathname: url.pathname, hashRouter: false, locale: 'en', hash: url.hash });
      expect(href).toBe(want);
      for (const k of PARAM_ORDER) expect(href).not.toMatch(new RegExp(`[?&]${k}=`));
      // On the IPFS copy, even if a whole hash route reached it, only the page after the last '#' is used.
      const ipfs = new URL(coffeeEmbedUrl(IPFS, P, s, { hashRoute: true }));
      expect(coffeeHref({ site: IPFS, pathname: '/', hashRouter: true, locale: 'zh', hash: ipfs.hash })).toBe(`${IPFS}/#/zh/coffee#${P}`);
    }
  });

  it('ignores query keys that name payment details', () => {
    const q = new URLSearchParams({ address: encodePayAddress(keys(2)), amount: '999', token: 'eth:usdc', to: encodePayAddress(keys(3)), payee: 'x', amounts: '1000' });
    expect(parseCoffeeStyle(q)).toEqual(normalizeCoffeeStyle());
    const url = coffeeEmbedUrl(O, P, Object.fromEntries(q) as never);
    expect(url).toBe(`${O}/embed/coffee#${P}`);
    const page = readCoffeeHash(new URL(url).hash)!;
    const target = tipTarget(page, page.amounts[0])!;
    expect([page.to, page.token, page.amounts]).toEqual([PAGE.to, PAGE.token, PAGE.amounts]);
    expect(target.address).toBe(PAGE.to);
  });

  it('keeps the tip page and the button free of query reading', () => {
    const coffee = readFileSync(join(__dirname, '..', 'src', 'pages', 'Coffee.tsx'), 'utf8');
    const tipPage = coffee.slice(coffee.indexOf('export function CoffeePage'), coffee.indexOf('// ─── An ENS name link'));
    expect(tipPage).not.toMatch(/useSearchParams|location\.search|URLSearchParams|embedQuery|parseCoffeeStyle|searchParams/);
    // The one query the tip page passes on: the wallet-pay beta switch, which only shows a panel.
    // (A tip request link's page, components/coffee/AgentRequest.tsx, gets the same switch as a boolean.)
    expect([...tipPage.matchAll(/\bsearch\b/g)].length).toBe(3);
    expect(tipPage).toContain('<Tip page={page} walletPay={walletPayRequested(search)} />');
    expect(tipPage).toContain('<AgentRequestPage payload={request} walletPay={walletPayRequested(search)} />');
    // An ENS name link's page reads the query for two things only: its amounts (?a=, through
    // coffeeEnsAmounts, which keeps valid amounts or falls back to 1, 3, 5) and the same wallet-pay
    // switch. Its address comes from the API answer alone, checked by checkCoffeePage (coffeeEnsPage).
    const ensPage = coffee.slice(coffee.indexOf('export function CoffeeEnsPage'));
    expect(ensPage).not.toMatch(/useSearchParams|location\.search|URLSearchParams|embedQuery|parseCoffeeStyle|searchParams/);
    expect(ensPage).toContain('coffeeEnsPage(result.answer, coffeeEnsAmounts(search))');
    expect(ensPage).toContain('walletPay={walletPayRequested(search)}');
    // The tip page's parts (components/coffee) read no query either.
    const dir = join(__dirname, '..', 'src', 'components', 'coffee');
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/useSearchParams|location\.search|URLSearchParams|embedQuery|parseCoffeeStyle|searchParams/);
    const button = readFileSync(join(__dirname, '..', 'src', 'pages', 'CoffeeButton.tsx'), 'utf8');
    expect(button).toContain('const href = coffeeHref({ site: SITE, pathname: location.pathname, hashRouter: HASH_ROUTER, locale, hash });');
    expect([...button.matchAll(/href=\{([^}]*)\}/g)].map((m) => m[1])).toEqual(['href', 'href']);
    expect(button).not.toMatch(/dangerouslySetInnerHTML/);
  });
});

describe('coffee snippets', () => {
  const links = coffeeLinks(P);

  it('escape the label and the link in the HTML link, and style it from checked values only', () => {
    const html = coffeeHtmlLink(links.ipfs, { accent: '#7C3AED', icon: 'heart', size: 'lg', radius: 'full' }, '<img src=x onerror=alert(1)> "Tip"');
    expect(html).toBe(`<a href="${links.ipfs}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:13px 20px;border-radius:9999px;background:#7c3aed;color:${contrastText('#7c3aed')};font:600 16px/1 system-ui,sans-serif;text-decoration:none">♥ &lt;img src=x onerror=alert(1)&gt; "Tip"</a>`);
    const plain = coffeeHtmlLink('https://x.test/"onmouseover="a', { accent: 'red;background:url(x)' as never, icon: 'none' }, 'Tip');
    expect(plain).toContain('href="https://x.test/&quot;onmouseover=&quot;a"');
    expect(plain).toContain('background:#111111;color:#ffffff');
    expect(plain).not.toContain('url(x)');
    expect(plain).toMatch(/>Tip<\/a>$/);
    for (const c of ['#ffff00', '#000080', '#777777']) {
      const color = /color:(#[0-9a-f]{6})/.exec(coffeeHtmlLink(links.ipfs, { accent: c }, 'x'))![1];
      expect(contrastRatio(c, color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('escape the name and label in Markdown', () => {
    expect(coffeeMarkdown(links.ipfs, 'Tip privately', PAGE.name)).toBe(`[Tip privately – Mai \\[x\\]\\(y\\) \\\`z\\\` \\<b\\>](${links.ipfs})`);
    expect(coffeeMarkdown('https://x.test/a (b)', 'T', 'n')).toBe('[T – n](https://x.test/a%20%28b%29)');
  });

  it('escape the frame title', () => {
    expect(coffeeIframeSnippet(O, P, {}, { title: 'A "b" <c>' })).toContain('title="A &quot;b&quot; &lt;c&gt;"');
  });
});

describe('custom button text never names a token', () => {
  it('refuses token and coin names, keeps ordinary words', () => {
    for (const bad of ['Send USDC', 'tip in usdt', 'BNB please', 'Pay ETH', 'Tether me', 'XAN tip']) expect(cleanButtonText(bad), bad).toBeNull();
    for (const ok of ['Fuel the newsletter', 'Thanks a latte', 'Send a coffee', 'Ethics fund']) expect(cleanButtonText(ok), ok).toBe(ok);
  });
});
