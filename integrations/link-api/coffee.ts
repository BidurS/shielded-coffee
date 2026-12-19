/**
 * Shielded Coffee's two server-backed link styles (the builder offers four, src/components/coffee/LinkStyle.tsx):
 *
 *   ENS name link  /coffee/<name>.eth: the tip page asks GET /api/v2/coffee/ens/<name> for the
 *                  name's `anomapay` text record. The answer is the Pay Address and its fingerprint,
 *                  nothing else; the page renders it through the same tipTarget as any other link.
 *   Short code     /c/<code>: POST /api/v2/coffee/short stores a tip page that decodeCoffeePage
 *                  accepts (no other text can be stored) and answers its code; GET /c/<code>
 *                  redirects to /coffee#<payload>. One row per page, a daily budget and a row cap
 *                  across all addresses, never a write for a page already stored.
 *
 * The full and compact links need neither: their page is in the fragment, which reaches no server.
 */
import { Hono, type Context } from 'hono';
import { decodeCoffeePage, encodeCoffeePageCompact, payFingerprint, isPayAddress } from '../../shared/anomapay';
import { COFFEE_SHORT_CODE, COFFEE_SHORT_LANGS, type CoffeeEnsAnswer } from '../../shared/coffee-links';
// Host modules (the Gnoma Explorer Worker), not part of this repository: integrations/link-api/README.md.
import { readCapped } from './readCapped';
import { EnsUnavailable, ensName, resolveEnsText } from './ens';
import { limiterKey, type Env } from './env';

/** The ENS text record key an ENS name link reads: lower case, exactly. */
export const ANOMAPAY_ENS_RECORD = 'anomapay';

type Ctx = Context<{ Bindings: Env }>;

/**
 * The ENS lookup's own limit: 60 a minute per address on the explorer limiter, on a key of its own
 * (`coffee-ens:<ip>`). The route's middleware (in the host Worker) and the hosted MCP tool
 * anomapay_tip_request (integrations/hosted-mcp, through the host) both ask here, so an agent's lookups and a page's share
 * one allowance. A limiter that cannot be reached lets the lookup through, like every limit here.
 */
export const coffeeEnsKey = (ip: string | undefined): string => `coffee-ens:${limiterKey(ip)}`;
export async function coffeeEnsAllowed(env: Pick<Env, 'RATE_LIMIT_EXPLORER'>, ip: string | undefined): Promise<boolean> {
  const r = await (env.RATE_LIMIT_EXPLORER?.limit({ key: coffeeEnsKey(ip) }) ?? Promise.resolve({ success: true })).catch(() => ({ success: true }));
  return r.success;
}
const CORS = { 'access-control-allow-origin': '*' };

/**
 * Short codes kept at most. A stored page is about 250 bytes, so a full table is about 25 MB. With
 * the daily budget below, filling it takes at least COFFEE_SHORT_MAX / COFFEE_SHORT_DAILY days
 * (about 330) however many addresses ask. Rows are never deleted (codes never expire), so the
 * largest rowid is the count.
 *
 * Operator recovery once POST /short answers 507 `full`: raise this number and deploy. Nothing else
 * changes and every stored link keeps working; the table only grows by the daily budget. Deleting
 * rows does not free room (the cap counts rows ever stored) and would break links promised never to
 * expire.
 */
export const COFFEE_SHORT_MAX = 100_000;
/**
 * New short codes stored at most in any 24 hours, across all addresses: the per-address limit
 * (three a minute, see README.md) alone would let a few addresses fill the table in days.
 * Counted from created_at through its index (0029_coffee_short_daily.sql), so the check reads at most this many
 * rows. Over it, POST /short answers 503 `daily_limit` until the oldest of those rows is a day old;
 * pages already stored still get their code.
 */
export const COFFEE_SHORT_DAILY = 300;
const DAY = 86_400;
/** The most a POST body may be: a payload is at most 1,500 characters. */
const SHORT_BODY_MAX = 2_048;
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * The codes a page may get, shortest first: 6, 7 and 8 base62 characters of one SHA-256 of the
 * language and the page's compact payload. The same page always gets the same code; only when its
 * six-character code is held by another page does it take the seven-character one, and so on.
 */
export async function shortCodes(payload: string, lang: string): Promise<string[]> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${lang}|${payload}`)));
  const n = digest.subarray(0, 8).reduce((acc, b) => (acc << 8n) | BigInt(b), 0n);
  return [6, 7, 8].map((len) => {
    let v = n % 62n ** BigInt(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out = B62[Number(v % 62n)] + out;
      v /= 62n;
    }
    return out;
  });
}

export type ShortResult = { ok: true; code: string; created: boolean } | { ok: false; reason: 'full' | 'daily' | 'collision' };

/**
 * Stores one page under its code (or finds it already stored). One read for the three candidate
 * codes, then at most one insert, which refuses once the table holds COFFEE_SHORT_MAX rows (rows are
 * never deleted, so the largest rowid is the count: no table scan) or COFFEE_SHORT_DAILY rows were
 * stored in the last 24 hours (read through the created_at index).
 */
export async function storeShort(db: D1Database, payload: string, lang: string, now: number): Promise<ShortResult> {
  const codes = await shortCodes(payload, lang);
  const pick = async (): Promise<{ code: string; exists: boolean } | null> => {
    const rows = (await db.prepare('SELECT code, payload, lang FROM coffee_short WHERE code IN (?1, ?2, ?3)').bind(...codes).all<{ code: string; payload: string; lang: string }>()).results;
    for (const code of codes) {
      const row = rows.find((r) => r.code === code);
      if (!row) return { code, exists: false };
      if (row.payload === payload && row.lang === lang) return { code, exists: true };
    }
    return null;
  };
  const first = await pick();
  if (!first) return { ok: false, reason: 'collision' };
  if (first.exists) return { ok: true, code: first.code, created: false };
  const r = await db
    .prepare(
      'INSERT INTO coffee_short (code, payload, lang, created_at) SELECT ?1, ?2, ?3, ?4'
      + ' WHERE (SELECT COALESCE(MAX(rowid), 0) FROM coffee_short) < ?5'
      + ' AND (SELECT COUNT(*) FROM (SELECT 1 FROM coffee_short WHERE created_at > ?6 LIMIT ?7)) < ?7'
      + ' ON CONFLICT(code) DO NOTHING',
    )
    .bind(first.code, payload, lang, now, COFFEE_SHORT_MAX, now - DAY, COFFEE_SHORT_DAILY)
    .run();
  if ((r.meta?.changes ?? 0) > 0) return { ok: true, code: first.code, created: true };
  // Nothing written: the cap, the daily budget, or the same code taken a moment ago (by this page or another).
  const again = await pick();
  if (again?.exists) return { ok: true, code: again.code, created: false };
  if (!again) return { ok: false, reason: 'collision' };
  const n = await db
    .prepare('SELECT (SELECT COALESCE(MAX(rowid), 0) FROM coffee_short) AS total, (SELECT COUNT(*) FROM (SELECT 1 FROM coffee_short WHERE created_at > ?1 LIMIT ?2)) AS today')
    .bind(now - DAY, COFFEE_SHORT_DAILY)
    .first<{ total: number; today: number }>();
  if (n && n.total >= COFFEE_SHORT_MAX) return { ok: false, reason: 'full' };
  if (n && n.today >= COFFEE_SHORT_DAILY) return { ok: false, reason: 'daily' };
  return { ok: false, reason: 'collision' };
}

/** A stored code's page, remembered per isolate (codes never change once stored). */
const seen = new Map<string, { payload: string; lang: string }>();
const SEEN_MAX = 2_000;

export async function readShort(db: D1Database, code: string): Promise<{ payload: string; lang: string } | null> {
  if (!COFFEE_SHORT_CODE.test(code)) return null;
  const hit = seen.get(code);
  if (hit) return hit;
  const row = await db.prepare('SELECT payload, lang FROM coffee_short WHERE code = ?1').bind(code).first<{ payload: string; lang: string }>();
  // Checked again on the way out: only a page that still decodes is ever sent anywhere.
  if (!row || !decodeCoffeePage(row.payload)) return null;
  seen.set(code, row);
  while (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value!);
  return row;
}

/** Tests only. */
export const resetCoffeeState = () => seen.clear();

export const coffee = new Hono<{ Bindings: Env }>();

/**
 * An ENS name's Pay Address, read from its `anomapay` text record (ANOMAPAY_ENS_RECORD), and its
 * fingerprint. 404 when the name has no such record or it is not a Pay Address (isPayAddress: the
 * characters, length and CRC); 503 when ENS could not be asked.
 */
coffee.get('/ens/:name', async (c) => {
  const name = ensName(decodeURIComponent(c.req.param('name') ?? '').slice(0, 255));
  if (!name) return c.json({ error: 'invalid_name' }, 400, CORS);
  let record: string | null;
  try {
    record = await resolveEnsText(c.env, name, ANOMAPAY_ENS_RECORD);
  } catch (e) {
    if (!(e instanceof EnsUnavailable)) console.warn('coffee ens failed', (e as Error).message);
    return c.json({ error: 'temporarily_unavailable', message: 'ENS could not be reached just now. Try again shortly.' }, 503, { ...CORS, 'cache-control': 'public, max-age=15', 'retry-after': '15' });
  }
  const miss = (error: 'no_record' | 'not_pay_address') => c.json({ error, name }, 404, { ...CORS, 'cache-control': 'public, max-age=60' });
  const address = record?.trim() ?? '';
  if (!address) return miss('no_record');
  if (!isPayAddress(address)) return miss('not_pay_address');
  const fp = payFingerprint(address)!;
  const body: CoffeeEnsAnswer = { name, address, head: fp.head, tail: fp.tail };
  return c.json(body, 200, { ...CORS, 'cache-control': 'public, max-age=300' });
});

const shortError = (c: Ctx, status: 400 | 409 | 503 | 507, error: string, message: string, extra: Record<string, string> = {}) => c.json({ error, message }, status, { ...CORS, 'cache-control': 'no-store', ...extra });

/**
 * Stores a tip page for a short link. Body: {"payload": "<what follows /coffee#>", "lang": "zh"?}.
 * Only a payload decodeCoffeePage accepts is stored, re-encoded as the compact payload, so the same
 * page in either format gets the same code. Rate-limited per address by the host (README.md).
 */
coffee.post('/short', async (c) => {
  const text = await readCapped(c.req.raw, SHORT_BODY_MAX).catch(() => null);
  type Body = { payload?: unknown; lang?: unknown };
  const body = ((): Body | null => {
    try {
      const v = text === null ? null : (JSON.parse(text) as unknown);
      return v && typeof v === 'object' ? (v as Body) : null;
    } catch {
      return null;
    }
  })();
  const page = typeof body?.payload === 'string' ? decodeCoffeePage(body.payload) : null;
  if (!page) return shortError(c, 400, 'invalid_page', 'payload must be a valid Shielded Coffee tip page (the part after /coffee#).');
  const lang = body?.lang === undefined || body.lang === '' || body.lang === 'en' ? '' : body.lang;
  if (typeof lang !== 'string' || !COFFEE_SHORT_LANGS.includes(lang)) return shortError(c, 400, 'invalid_lang', 'lang must be en, zh, ko or vi.');
  const payload = encodeCoffeePageCompact(page);
  let r: ShortResult;
  try {
    r = await storeShort(c.env.DB, payload, lang, Math.floor(Date.now() / 1000));
  } catch (e) {
    console.warn('coffee short failed', (e as Error).message);
    return shortError(c, 503, 'temporarily_unavailable', 'The short link could not be stored just now. Try again shortly, or share the full link.');
  }
  if (!r.ok) {
    if (r.reason === 'full') return shortError(c, 507, 'full', 'No more short links can be stored. Share the full or compact link instead.');
    if (r.reason === 'daily') return shortError(c, 503, 'daily_limit', 'Gnoma has stored as many new short links as it will today. Try again later, or share the full or compact link.', { 'retry-after': '3600' });
    return shortError(c, 409, 'collision', 'This page could not get a short code. Share the full or compact link instead.');
  }
  return c.json({ code: r.code, path: `/c/${r.code}` }, r.created ? 201 : 200, { ...CORS, 'cache-control': 'no-store' });
});

// ─── /c/<code> ────────────────────────────────────────────────────

const NOT_FOUND: Record<string, { lang: string; title: string; body: string; make: string }> = {
  '': { lang: 'en', title: 'This short link does not exist', body: 'Check that the link was copied whole. Short links are made in Shielded Coffee and never expire, so a code that is not found was never made.', make: 'Make a tip page' },
  zh: { lang: 'zh-CN', title: '这个短链接不存在', body: '请检查链接是否完整复制。短链接由 Shielded Coffee 生成且永不过期，找不到的代码从未被生成过。', make: '创建打赏页面' },
  ko: { lang: 'ko', title: '이 짧은 링크는 없습니다', body: '링크가 끝까지 복사되었는지 확인하세요. 짧은 링크는 Shielded Coffee에서 만들어지며 만료되지 않으므로, 찾을 수 없는 코드는 만들어진 적이 없는 코드입니다.', make: '후원 페이지 만들기' },
  vi: { lang: 'vi', title: 'Liên kết rút gọn này không tồn tại', body: 'Hãy kiểm tra liên kết đã được sao chép đầy đủ. Liên kết rút gọn được tạo trong Shielded Coffee và không bao giờ hết hạn, nên mã không tìm thấy là mã chưa từng được tạo.', make: 'Tạo trang nhận tip' },
};

/** The language a person reads, from Accept-Language: the first of zh, ko or vi named, else English. */
export function notFoundLang(accept: string | undefined): string {
  for (const part of (accept ?? '').toLowerCase().split(',')) {
    const tag = part.trim().slice(0, 2);
    if (tag === 'en') return '';
    if (COFFEE_SHORT_LANGS.includes(tag)) return tag;
  }
  return '';
}

/** A small page of its own: no script, nothing loaded, so it needs no part of the app. */
export function notFoundPage(lang: string): string {
  const m = NOT_FOUND[lang] ?? NOT_FOUND[''];
  const make = `${lang ? `/${lang}` : ''}/labs/coffee`;
  return `<!doctype html><html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${m.title} · Shielded Coffee</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:48px 20px;background:#fafaf9;color:#1c1917}main{max-width:520px;margin:0 auto}h1{font-size:22px;line-height:1.3}a{display:inline-block;margin-top:12px;padding:10px 16px;border-radius:8px;background:#1c1917;color:#fafaf9;text-decoration:none}@media (prefers-color-scheme:dark){body{background:#1c1917;color:#f5f5f4}a{background:#f5f5f4;color:#1c1917}}</style></head><body><main><h1>${m.title}</h1><p>${m.body}</p><a href="${make}">${m.make}</a></main></body></html>`;
}

/** GET /c/<code>: 302 to the stored page (its language kept), or the not-found page. */
export async function shortRedirect(c: Ctx): Promise<Response> {
  const code = c.req.param('code') ?? '';
  let row: { payload: string; lang: string } | null = null;
  try {
    row = await readShort(c.env.DB, code);
  } catch (e) {
    console.warn('coffee short read failed', (e as Error).message);
    return new Response('Short links are briefly unavailable. Try again in a moment.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '30' } });
  }
  if (!row) {
    return new Response(notFoundPage(notFoundLang(c.req.header('accept-language'))), {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
    });
  }
  const prefix = row.lang ? `/${row.lang}` : '';
  // A stored code never changes, so a short cache is safe; the fragment is the whole page.
  return new Response(null, { status: 302, headers: { location: `${prefix}/coffee#${row.payload}`, 'cache-control': 'public, max-age=300', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });
}
