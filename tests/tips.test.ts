import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodePayAddress, readCoffeeHash } from '../shared/anomapay';
import { looksSecret, parseTip, TIP_BOT, TIP_BOT_URL, TIP_DEFAULT_AMOUNTS, TIP_LIMITS, tgUsername, tipAmount, tipLinks } from '../shared/tips';

/**
 * Private tips in Telegram, the framework-free half (shared/tips.ts): what /tip and /setpay read, and
 * the tip page a /tip links to. The bot's handlers (integrations/telegram-bot/) are tested in the Gnoma
 * Explorer's repository, against real SQL; AnomaPay is never called: the bot only builds a link.
 */

const keys = (seed: number) => {
  const k = Uint8Array.from({ length: 131 }, (_, i) => (i * 7 + seed * 13 + 5) & 0xff);
  k[0] = 0x02; k[33] = 0x03; k[66] = 0x02;
  return k;
};
const ADDR_A = encodePayAddress(keys(1));

// ─── reading what was typed ───────────────────────────────────

describe('a Telegram username', () => {
  it('is lower-cased, loses its @, and is refused when it is not one', () => {
    expect(tgUsername('@Alice_01')).toBe('alice_01');
    expect(tgUsername('BOB1')).toBe('bob1');
    expect(tgUsername('a'.repeat(32))).toBe('a'.repeat(32));
    for (const bad of ['', '@', 'abc', '@ab', '1abc', '_abcd', 'a'.repeat(33), 'al ice', 'alice.b', 'alice-b', '@@alice', 'alice<b>', 'ａｌｉｃｅ', 'alice‮', undefined, null, 5, {}]) expect(tgUsername(bad), String(bad)).toBeNull();
  });
});

describe('a tip amount', () => {
  it('takes plain positive numbers, and writes them without trailing zeros', () => {
    expect(tipAmount('5')).toBe('5');
    expect(tipAmount('2.5')).toBe('2.5');
    expect(tipAmount('2.50')).toBe('2.5');
    expect(tipAmount('5.0')).toBe('5');
    expect(tipAmount('0.000001')).toBe('0.000001');
    expect(tipAmount('$5')).toBe('5');
    expect(tipAmount('10')).toBe('10');
    expect(tipAmount(String(TIP_LIMITS.max))).toBe(String(TIP_LIMITS.max));
  });

  it('refuses zero, negatives, too much, too many decimals and anything that is not plain digits', () => {
    for (const bad of ['0', '0.0', '-5', '+5', '10001', '10000.01', '100000', '0.0000001', '1e3', '0x10', '1,5', '1,000', '.5', '5.', '05', '5 ', ' 5', '', '$', '$$5', '5$', 'five', '５', '1.2.3', 'NaN', 'Infinity', '9'.repeat(40)]) expect(tipAmount(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('what follows /tip', () => {
  it('reads a username, an amount and a token name in any order', () => {
    expect(parseTip([])).toEqual({ username: null, amount: null, token: 'bsc:usdt' });
    expect(parseTip(['5'])).toEqual({ username: null, amount: '5', token: 'bsc:usdt' });
    expect(parseTip(['@Alice', '2.50'])).toEqual({ username: 'alice', amount: '2.5', token: 'bsc:usdt' });
    expect(parseTip(['3', '@alice', 'USDC'])).toEqual({ username: 'alice', amount: '3', token: 'bsc:usdc' });
    expect(parseTip(['usdt'])).toEqual({ username: null, amount: null, token: 'bsc:usdt' });
  });

  it('says which kind of mistake it is, and never guesses', () => {
    for (const a of [['0'], ['-1'], ['99999'], ['1,5'], ['1e9'], ['5usd'], ['@alice', '1.2345678']]) expect(parseTip(a), a.join(' ')).toEqual({ error: 'amount' });
    for (const a of [['@al'], ['@alice', '@bob1'], ['5', '6'], ['usdt', 'usdc'], ['hello'], ['5', 'please'], ['<b>'], ['eth'], ['constructor'], ['__proto__']]) expect(parseTip(a), a.join(' ')).toEqual({ error: 'usage' });
  });
});

describe('a secret sent to /setpay', () => {
  it('is recognised: a recovery phrase or a private key, never a Pay Address', () => {
    expect(looksSecret('abandon ability able about above absent absorb abstract absurd abuse access accident'.split(' '))).toBe(true);
    expect(looksSecret([`0x${'ab'.repeat(32)}`])).toBe(true);
    expect(looksSecret(['ab'.repeat(32)])).toBe(true);
    expect(looksSecret([ADDR_A])).toBe(false);
    expect(looksSecret(['my', 'address', 'is', ADDR_A])).toBe(false);
    expect(looksSecret([])).toBe(false);
  });
});

describe('the tip page a /tip links to', () => {
  it('is a Shielded Coffee page for that address, with the amount chosen when one was given', () => {
    const links = tipLinks(ADDR_A, { name: '@alice', amount: '5', token: 'bsc:usdc', lang: 'ko' })!;
    expect(links.web.startsWith('https://exploreanoma.com/ko/coffee#')).toBe(true);
    expect(links.ipfs.startsWith('https://gnoma.eth.limo/#/ko/coffee#')).toBe(true);
    expect(readCoffeeHash(links.web)).toEqual({ to: ADDR_A, name: '@alice', token: 'bsc:usdc', amounts: ['5'] });
    expect(readCoffeeHash(links.ipfs)).toEqual(readCoffeeHash(links.web));
    const open = tipLinks(ADDR_A, { name: 'a Telegram user' })!;
    expect(open.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(readCoffeeHash(open.web)).toEqual({ to: ADDR_A, name: 'a Telegram user', token: 'bsc:usdt', amounts: [...TIP_DEFAULT_AMOUNTS] });
    // A button's link stays far inside what Telegram takes for one.
    expect(links.web.length).toBeLessThan(600);
  });

  it('is not built for anything that is not a Pay Address, or a name a page would refuse', () => {
    expect(tipLinks('not an address', { name: '@alice' })).toBeNull();
    expect(tipLinks(`${ADDR_A.slice(0, -1)}${ADDR_A.endsWith('1') ? '2' : '1'}`, { name: '@alice' })).toBeNull();
    expect(tipLinks(ADDR_A, { name: 'x‮y' })).toBeNull();
    expect(tipLinks(ADDR_A, { name: '@alice', amount: '0' })).toBeNull();
  });

  it('names the bot the READMEs name', () => {
    for (const f of [['README.md'], ['integrations', 'telegram-bot', 'README.md']]) expect(readFileSync(join(__dirname, '..', ...f), 'utf8'), f.join('/')).toContain(`(${TIP_BOT_URL})`);
    const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    expect(readme).toContain(`(${TIP_BOT_URL})`);
    expect(TIP_BOT_URL).toBe(`https://t.me/${TIP_BOT}`);
  });
});
