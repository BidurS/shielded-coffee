import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANOMAPAY_SIGN_IN, encodePayAddress, tipTarget } from '../shared/anomapay';
import { coffee as en } from '../src/i18n/messages/en/coffee';
import { coffee as zh } from '../src/i18n/messages/zh/coffee';
import { coffee as ko } from '../src/i18n/messages/ko/coffee';
import { coffee as vi } from '../src/i18n/messages/vi/coffee';

/**
 * anomapay.app forgets a payment request when it has to ask for a sign-in first. The coffee pages
 * answer with a "sign in first" link before Pay (the app's root only, never the address or amount)
 * and, after Pay, a note plus "Open AnomaPay again" as the primary action, on the same tipTarget link.
 */
const src = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', ...p), 'utf8');
const keys = (seed: number) => {
  const k = Uint8Array.from({ length: 131 }, (_, i) => (i * 7 + seed * 13 + 5) & 0xff);
  k[0] = 0x02; k[33] = 0x03; k[66] = 0x02;
  return k;
};

describe('sign in to AnomaPay first', () => {
  it('links to the app root only: no path, query or fragment to carry a payment', () => {
    const u = new URL(ANOMAPAY_SIGN_IN);
    expect(ANOMAPAY_SIGN_IN).toBe('https://anomapay.app/');
    expect([u.pathname, u.search, u.hash]).toEqual(['/', '', '']);
    // Whatever the page, the sign-in link names neither the address nor the amount.
    const page = { to: encodePayAddress(keys(3)), name: 'X', token: 'bsc:usdt', amounts: ['7.25'] };
    const t = tipTarget(page, '7.25')!;
    expect(t.payUrl).toContain('/personal/pay/');
    for (const part of [t.address, t.head, t.tail, '7.25', t.payUrl!.split('/pay/')[1]]) expect(ANOMAPAY_SIGN_IN).not.toContain(part);
  });

  it('is the only href of the before-Pay line, which stays a quiet link and never cobalt', () => {
    const pay = src('components', 'coffee', 'PayButton.tsx');
    const fn = pay.slice(pay.indexOf('export function SignInFirst'), pay.indexOf('export function PayNeeds'));
    expect(fn).toMatch(/href=\{inert \? undefined : ANOMAPAY_SIGN_IN\}/);
    expect(fn).toMatch(/rel="noopener noreferrer"/);
    expect(fn).toMatch(/target="_blank"/);
    expect(fn).not.toMatch(/payUrl|href=\{href\}|cbtn-pay|bg-accent/);
    expect(pay).toMatch(/<SignInFirst k="cof\.p\.signin"/);
    // The Blocked state's "Try AnomaPay anyway" gets the same line; the builder preview keeps it inert.
    const tip = src('components', 'coffee', 'Tip.tsx');
    expect(tip).toMatch(/<SignInFirst k="cof\.p\.signinAnyway"/);
    expect(tip).toMatch(/<PayNeeds [^>]*inert=\{preview\}/);
  });
});

describe('after Pay: the hand-off survives the sign-in', () => {
  const hand = src('components', 'coffee', 'HandOff.tsx');
  const tip = src('components', 'coffee', 'Tip.tsx');

  it('says so before the steps, keeps the recipient check as step 1, and makes Open again the ink primary', () => {
    const note = hand.indexOf("t('cof.h.signin')");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(hand.indexOf('<ol className="steps'));
    expect(hand.indexOf('<Fingerprint')).toBeGreaterThan(hand.indexOf('data-now="true">1'));
    expect(hand.indexOf('<Fingerprint')).toBeLessThan(hand.indexOf('rest.map('));
    expect(hand).toMatch(/<a href=\{payUrl\} target="_blank" rel="noopener noreferrer" className="cbtn cbtn-ink" data-coffee-again>/);
    expect(hand).not.toMatch(/cbtn-pay|bg-accent /);
    expect(hand).toMatch(/onClick=\{onChange\}/);
  });

  it('opens the same tipTarget link as Pay, never a second source', () => {
    expect(tip).toMatch(/<HandOff [^>]*payUrl=\{target\.payUrl\}/);
    expect(tip).toMatch(/<PayButton href=\{problem \? null : target\.payUrl\}/);
  });

  it('points to wallet pay only when the wallet panel is on the page', () => {
    expect(tip).toMatch(/onWallet=\{withWallet \? toWallet : undefined\}/);
    expect(hand).toMatch(/\{onWallet && \(/);
    expect(src('pages', 'CoffeeWalletPay.tsx')).toMatch(/tabIndex=\{-1\} data-coffee-wallet-heading/);
  });

  it('adds no storage or tracking to the tip page', () => {
    for (const f of [hand, src('components', 'coffee', 'PayButton.tsx')]) expect(f).not.toMatch(/localStorage|sessionStorage|document\.cookie|fetch\(|sendBeacon/);
  });
});

describe('sign-in wording in every language', () => {
  it('keeps the link tag in each "sign in first" line', () => {
    for (const [lang, m] of Object.entries({ en, zh, ko, vi })) {
      for (const k of ['cof.p.signin', 'cof.p.signinAnyway'] as const) expect(m[k], `${lang} ${k}`).toMatch(/^[^<]*<a>[^<]+<\/a>[^<]*$/);
      for (const k of ['cof.h.signinTitle', 'cof.h.signin', 'cof.h.walletQ', 'cof.h.walletGo'] as const) expect(m[k], `${lang} ${k}`).not.toMatch(/[<{]/);
    }
  });

  it('names the buttons as each language labels them', () => {
    for (const [lang, m] of Object.entries({ en, zh, ko, vi })) {
      expect(m['cof.h.signin'], lang).toContain(m['cof.h.again']);
      expect(m['cof.p.signinAnyway'], lang).toContain(m['cof.p.tryAnyway']);
    }
  });
});
