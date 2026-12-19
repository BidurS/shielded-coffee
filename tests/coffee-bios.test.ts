import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coffeeLinks } from '../shared/anomapay';
import { coffeeEnsLink, coffeeShortLink } from '../shared/coffee-links';
import { parse, shape } from '../shared/i18n/icu';
import { LOCALES } from '../shared/i18n/locales';
import { BIO_MESSAGES, bioT, type BioKey } from '../src/components/coffee/bioLinks.messages';
import { BIO_PLATFORMS, bareNoLink, bareWithLink, bioFingerprint, bioLength, bioPlan, fitBio, fundingYml, type BioPlatform } from '../src/lib/coffee-bios';
import { PLATFORM_ICONS } from '../src/lib/platform-icons';

const FRONTEND = join(import.meta.dirname, '..');
const src = (p: string) => readFileSync(join(FRONTEND, 'src', p), 'utf8');

const head = 'A7CKo9aBSP';
const tail = '3XznF9dXov';
const fp = bioFingerprint(head, tail);
// A real-length full link: the v1 payload of a typical page is about 380 characters.
const payload = 'eyJ2IjoxLCJ0IjoiM1h6bkY5ZFhvdjZKVWlKanp2bXZIdmlwYk43Zlc0RGI0dUFKeUJjNnNxQnFGZFliYnpZOWtwV2RFNXJaQU1OWXJHQnFNbk54TDZiRGNIcFhQVUVQMnFLcExxRWljbWlLV1B5Y0xkQ2NlcUxIR3Bzb3dQUGo3cFlGTEZxV2l4NUZIWWhpcFZjVWZCaHNhVzFSaGpQNEFNVFA5NUd5RXhUSlFXYzg4bkFMbzN3dDd2QTdDS285YUJTUCJ9';
const LINKS = {
  full: coffeeLinks(payload).ipfs,
  fullVi: coffeeLinks(payload, { lang: 'vi' }).ipfs,
  ens: coffeeEnsLink('alice.eth'),
  ensLongName: coffeeEnsLink('a-rather-long-creator-name.eth', { amounts: ['2', '10', '25', '100'] }),
  short: coffeeShortLink('Ab3dE6gH'),
};

const plan = (p: BioPlatform, link: string, locale: (typeof LOCALES)[number]) => {
  const withLink = (['withLink.1', 'withLink.2', 'withLink.3'] as const).map((k) => bioT(locale, k, { link, fp }));
  const noLink = (['noLink.1', 'noLink.2', 'noLink.3'] as const).map((k) => bioT(locale, k, { fp }));
  return bioPlan(p, link, { withLink: [...withLink, bareWithLink(link, fp)], noLink: [...noLink, bareNoLink(fp)] });
};

describe('bioLength', () => {
  it('counts as each platform does', () => {
    expect(bioLength('打赏 ab', 'codepoints')).toBe(5);
    expect(bioLength('打赏 ab', 'utf8')).toBe(9);
    expect(bioLength('👍🏽 x', 'codepoints')).toBe(4);
    expect(bioLength('👍🏽 x', 'graphemes')).toBe(3);
    expect(bioLength(`Tips: ${LINKS.full} ok`, 'mastodon')).toBe('Tips: '.length + 23 + ' ok'.length);
  });
});

describe('fitBio', () => {
  it('takes the friendliest wording that fits and gives up rather than cut', () => {
    expect(fitBio(['long wording here', 'short'], 10, 'codepoints')).toBe('short');
    expect(fitBio(['long wording here'], 5, 'codepoints')).toBeNull();
  });
});

describe('bio lines', () => {
  for (const locale of LOCALES) {
    for (const p of BIO_PLATFORMS) {
      for (const [kind, link] of Object.entries(LINKS)) {
        it(`${locale} ${p.id} ${kind}: within the limit, link and fingerprint whole`, () => {
          const r = plan(p, link, locale);
          if (r.line === null) {
            // No line only when the link fits neither the bio nor the link field: the builder then offers a shorter style.
            expect(r.linkFits).toBe(false);
            expect(link.length).toBeGreaterThan(p.fieldMax ?? 0);
            return;
          }
          expect(bioLength(r.line, p.bio.count)).toBeLessThanOrEqual(p.bio.limit);
          expect(r.line).toContain(fp);
          if (r.linkInBio) expect(r.line).toContain(link);
          else expect(r.line).not.toContain('https://');
        });
      }
    }
  }

  const byId = (id: string) => BIO_PLATFORMS.find((p) => p.id === id)!;
  it('puts a short link in a 70-character Telegram bio, in every language', () => {
    for (const locale of LOCALES) {
      const r = plan(byId('telegram'), LINKS.short, locale);
      expect(r.linkInBio).toBe(true);
      expect(bioLength(r.line!, 'codepoints')).toBeLessThanOrEqual(70);
    }
  });
  it('says a full link does not fit X (bio 160, Website field 100) and suggests nothing it cannot keep', () => {
    expect(plan(byId('x'), LINKS.full, 'en')).toEqual({ line: null, linkInBio: false, linkFits: false });
    expect(plan(byId('x'), LINKS.short, 'en').linkInBio).toBe(true);
  });
  it('never puts the link in an Instagram or TikTok bio, where it would not be clickable', () => {
    for (const id of ['instagram', 'tiktok', 'linktree', 'linkedin']) {
      const r = plan(byId(id), LINKS.short, 'en');
      expect(r.linkInBio).toBe(false);
      expect(r.linkFits).toBe(true);
    }
  });
  it('fits even a full link in a Mastodon bio, where every link counts as 23', () => {
    const r = plan(byId('mastodon'), LINKS.full, 'en');
    expect(r.linkInBio).toBe(true);
    expect(r.line).toBe(`Tip me privately: ${LINKS.full} · AnomaPay ${fp}`);
  });
  it('counts Farcaster in bytes: the Chinese line is held to 256 bytes, not 256 characters', () => {
    const r = plan(byId('farcaster'), LINKS.ensLongName, 'zh');
    expect(new TextEncoder().encode(r.line!).length).toBeLessThanOrEqual(256);
  });
  it('uses the friendliest wording when there is room', () => {
    expect(plan(byId('youtube'), LINKS.short, 'en').line).toBe(`Tip me privately: ${LINKS.short} · AnomaPay ${fp}`);
    // 70 characters leave room for no wording at all: the link and the fingerprint, nothing cut.
    expect(plan(byId('telegram'), LINKS.short, 'en').line).toBe(`${LINKS.short} · AnomaPay ${fp}`);
  });
  it('keeps the compact link usable where long links are fine', () => {
    const compact = coffeeLinks(payload.slice(0, 250)).ipfs;
    expect(plan(byId('youtube'), compact, 'en').linkInBio).toBe(true);
  });
});

describe('FUNDING.yml', () => {
  it('is one custom key with the link quoted', () => {
    expect(fundingYml(LINKS.short)).toBe(`custom: ["${LINKS.short}"]\n`);
    expect(fundingYml(LINKS.full)).toBe(`custom: ["${LINKS.full}"]\n`);
    expect(fundingYml('a"b\\c')).toBe('custom: ["a\\"b\\\\c"]\n');
  });
});

describe('bio messages', () => {
  const en = BIO_MESSAGES.en;
  for (const locale of LOCALES) {
    it(`${locale}: the English keys, placeholders and plurals`, () => {
      const msgs = BIO_MESSAGES[locale];
      expect(Object.keys(msgs).sort()).toEqual(Object.keys(en).sort());
      for (const k of Object.keys(en) as BioKey[]) {
        const a = shape(parse(en[k]));
        const b = shape(parse(msgs[k]));
        expect([...b.args].sort(), `${locale} ${k}`).toEqual([...a.args].sort());
        expect([...b.plurals].sort(), `${locale} ${k}`).toEqual([...a.plurals].sort());
        expect(msgs[k].trim(), `${locale} ${k}`).not.toBe('');
      }
    });
  }
  it('has where and how for every platform, and a gate where the platform has one', () => {
    for (const p of BIO_PLATFORMS) {
      expect(en).toHaveProperty(`${p.id}.where`);
      expect(en).toHaveProperty(`${p.id}.how`);
      expect(`${p.id}.gate` in en).toBe(Boolean(p.gate));
    }
  });
  it('keeps platform names untranslated (the buttons use the name from the data)', () => {
    for (const locale of LOCALES) expect(bioT(locale, 'helpLink', { name: 'GitHub' })).toContain('GitHub');
  });
});

describe('platform buttons', () => {
  it('have a visible name each and an icon for every platform but LinkedIn', () => {
    for (const p of BIO_PLATFORMS) {
      expect(p.name.trim()).not.toBe('');
      if (p.textOnly) expect(PLATFORM_ICONS[p.id]).toBeUndefined();
      else expect(PLATFORM_ICONS[p.id]).toMatch(/^[Mm][\d.\s,\-A-Za-z]+$/);
    }
    expect(new Set(BIO_PLATFORMS.map((p) => p.id)).size).toBe(BIO_PLATFORMS.length);
    expect(BIO_PLATFORMS.map((p) => p.id)).toEqual(['x', 'farcaster', 'telegram', 'github', 'youtube', 'instagram', 'tiktok', 'bluesky', 'discord', 'twitch', 'linktree', 'mastodon', 'linkedin']);
  });
  it('are toggle buttons named by their text, 44 px, icons hidden from screen readers and drawn in the text colour', () => {
    const c = src('components/coffee/BioLinks.tsx');
    expect(c).toContain('aria-pressed={on}');
    expect(c).toContain('<span>{p.name}</span>');
    expect(c).toMatch(/min-h-11 min-w-11/);
    expect(c).toMatch(/<svg aria-hidden [^>]*fill="currentColor"/);
    expect(c).toContain('role="group" aria-label={bt(\'group\')}');
  });
  it('link to each platform over https', () => {
    for (const p of BIO_PLATFORMS) expect(p.help).toMatch(/^https:\/\/[a-z0-9.-]+\//);
  });
});

describe('no new static files, nothing in the entry chunk', () => {
  it('draws the marks from inline paths, with no file, package or image', () => {
    for (const f of ['components/coffee/BioLinks.tsx', 'lib/platform-icons.ts', 'lib/coffee-bios.ts', 'components/coffee/bioLinks.messages.ts']) {
      const c = src(f);
      expect(c, f).not.toMatch(/from ['"][^'"]+\.(svg|png|webp|jpg)['"]|simple-icons['"]|src=["{]/);
    }
    const pkg = JSON.parse(readFileSync(join(FRONTEND, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object };
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain('simple-icons');
    const pub = readdirSync(join(FRONTEND, 'public'), { recursive: true }).map(String);
    expect(pub.filter((f) => /x\.svg|github|telegram|farcaster|bluesky|mastodon|tiktok|instagram|discord|twitch|linktree|youtube/i.test(f))).toEqual([]);
  });
  it('loads BioLinks lazily from the share step', () => {
    const share = src('components/coffee/ShareBlock.tsx');
    expect(share).toContain("lazy(() => import('./BioLinks'))");
    expect(share).not.toMatch(/import [^;]*from '\.\/BioLinks'/);
  });
  const dist = join(FRONTEND, 'dist');
  it.skipIf(!existsSync(join(dist, 'index.html')))('built: the marks are in a lazy chunk, not the entry chunk', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const entry = html.match(/<script type="module"[^>]*src="\.?\/?([^"]+)"/)![1];
    const probe = PLATFORM_ICONS.farcaster!.slice(0, 40);
    const assets = join(dist, 'assets');
    const holders = readdirSync(assets).filter((f) => f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').includes(probe));
    expect(holders.length).toBe(1);
    expect(`assets/${holders[0]}`).not.toBe(entry);
    expect(readFileSync(join(dist, entry), 'utf8')).not.toContain('Put it in your bios');
  });
});
