import { describe, expect, it } from 'vitest';
import { encodeCoffeePage, encodePayAddress, payAddressProblem } from '../shared/anomapay';
import { amountProblem, defaultPick, groupAmount, fingerprintGroups, markLetter, middleTruncate, spellOut } from '../src/lib/coffee';

describe('fingerprint text', () => {
  it('spells each character, groups of five apart', () => {
    expect(spellOut('7Kp2Qm9XvR')).toBe('7 K p 2 Q, m 9 X v R');
    expect(fingerprintGroups('Zt4Lw8nHcB')).toEqual(['Zt4Lw', '8nHcB']);
  });
});

describe('middleTruncate', () => {
  const url = `https://gnoma.eth.limo/#/coffee#${encodeCoffeePage({ to: encodePayAddress(Uint8Array.from({ length: 131 }, (_, i) => (i * 7 + 1) & 0xff)), name: 'Demo', token: 'bsc:usdt', amounts: ['1', '3', '5'] })}`;
  it('keeps the head and the last six characters, which together are the whole link', () => {
    const { head, tail } = middleTruncate(url);
    expect(tail).toBe(url.slice(-6));
    expect(head + tail).toBe(url);
    expect(tail.length).toBe(6);
  });
  it('leaves a short text alone', () => {
    expect(middleTruncate('abc')).toEqual({ head: 'abc', tail: '' });
  });
});

describe('amountProblem', () => {
  it.each([
    ['', 'empty'], ['0', 'empty'], ['0.00', 'empty'], ['1.2.3', 'format'], ['abc', 'format'], ['-1', 'format'],
    ['1000001', 'max'], ['99999999', 'max'], ['2.5', null], ['1000000', null], [' 3 ', null],
    ['0.0000000000000000000001', 'decimals'], ['1.000000000000000001', null],
  ])('%j → %s', (text, want) => expect(amountProblem(text)).toBe(want));
});

describe('groupAmount', () => {
  it.each([
    ['5', '5'], ['1000', '1000'], ['10000', '10\u202f000'], ['25000.5', '25\u202f000.5'], ['1000000', '1\u202f000\u202f000'], ['2.5', '2.5'],
  ])('%j → %j', (text, want) => expect(groupAmount(text)).toBe(want));
});

describe('defaultPick', () => {
  it('starts on the first amount unless told otherwise', () => {
    for (const n of [1, 2, 3, 4]) expect(defaultPick(n, 'first')).toBe(0);
    expect([1, 2, 3, 4].map((n) => defaultPick(n, 'middle'))).toEqual([0, 0, 1, 1]);
    expect(defaultPick(3)).toBe(0);
  });
});

describe('markLetter', () => {
  it('takes the first grapheme, upper case where the script has case', () => {
    expect(markLetter('gnoma Explorer')).toBe('G');
    expect(markLetter('  ève')).toBe('È');
    expect(markLetter('🇻🇳 Hà Nội')).toBe('🇻🇳');
    expect(markLetter('김민준')).toBe('김');
    expect(markLetter('')).toBe('');
  });
});

describe('payAddressProblem', () => {
  const keys = Uint8Array.from({ length: 131 }, (_, i) => (i * 11 + 3) & 0xff);
  const addr = encodePayAddress(keys);
  it('accepts a real Pay Address', () => {
    expect(payAddressProblem(addr)).toBeNull();
  });
  it('names each cause', () => {
    expect(payAddressProblem(addr.slice(0, -10))).toBe('short');
    expect(payAddressProblem(addr + addr)).toBe('long');
    expect(payAddressProblem(`${addr.slice(0, 20)}0OIl${addr.slice(24)}`)).toBe('chars');
    const i = 40;
    const swapped = addr.slice(0, i) + (addr[i] === 'a' ? 'b' : 'a') + addr.slice(i + 1);
    expect(payAddressProblem(swapped)).toBe('checksum');
  });
});
