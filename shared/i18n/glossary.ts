/**
 * How Anoma's terms are rendered in each language: the one source translators (and the tests)
 * follow. This module is shared with Gnoma Explorer, so it also lists protocol terms its other
 * pages use; the coffee pages need only a few of them. `first` is the form for a term's first use on a page where the term has no settled
 * translation: the English follows in parentheses (full-width in Chinese). Later uses take `short`.
 * Terms marked `review` want a native speaker's eye before the language is promoted widely.
 *
 * The tests check that when an English message uses a term, each translation uses one of the
 * term's `forms` (or carries the English itself), unless the key is listed in GLOSSARY_EXEMPT.
 */
import type { TranslatedLocale } from './locales';

export interface Term {
  id: string;
  /** How the term is found in an English message. */
  en: RegExp;
  /** Per language: the usual form, the first-use form, and every form accepted in a sentence. */
  tr: Record<TranslatedLocale, { short: string; first: string; forms: string[] }>;
  review?: TranslatedLocale[];
}

const term = (id: string, en: RegExp, zh: [string, string, ...string[]], ko: [string, string, ...string[]], vi: [string, string, ...string[]], review?: TranslatedLocale[]): Term => ({
  id,
  en,
  tr: {
    zh: { short: zh[0], first: zh[1], forms: zh },
    ko: { short: ko[0], first: ko[1], forms: ko },
    vi: { short: vi[0], first: vi[1], forms: vi },
  },
  review,
});

export const TERMS: Term[] = [
  term('shieldedPool', /\bshielded pool\b/i, ['屏蔽池', '屏蔽池（shielded pool）'], ['차폐 풀', '차폐 풀(shielded pool)'], ['pool ẩn danh', 'pool ẩn danh (shielded pool)']),
  term('shield', /\bshield(s|ed|ing)?\b(?! pool)/i, ['存入', '存入屏蔽池（shield）', '屏蔽'], ['차폐 입금', '차폐 입금(shield)', '차폐'], ['nạp vào pool ẩn danh', 'nạp vào pool ẩn danh (shield)', 'nạp', 'shield', 'ẩn danh']),
  term('unshield', /\bunshield(s|ed|ing)?\b/i, ['取出', '从屏蔽池取出（unshield）', '解除屏蔽'], ['차폐 해제', '차폐 해제(unshield)'], ['rút khỏi pool ẩn danh', 'rút khỏi pool ẩn danh (unshield)', 'rút', 'unshield']),
  term('settlement', /\bsettlements?\b/i, ['结算', '结算'], ['정산', '정산'], ['giao dịch quyết toán', 'giao dịch quyết toán (settlement)', 'quyết toán'], ['vi']),
  term('resourceLogic', /\bresource logics?\b/i, ['资源逻辑', '资源逻辑（resource logic）', '逻辑'], ['리소스 로직', '리소스 로직(resource logic)', '로직'], ['logic tài nguyên', 'logic tài nguyên (resource logic)', 'logic']),
  term('nullifier', /\bnullifiers?\b/i, ['作废符', '作废符（nullifier）'], ['널리파이어', '널리파이어(nullifier)'], ['nullifier', 'nullifier'], ['zh']),
  term('commitment', /\bcommitments?\b/i, ['承诺', '承诺（commitment）'], ['커밋먼트', '커밋먼트(commitment)'], ['commitment', 'commitment (cam kết)']),
  term('protocolAdapter', /\bProtocol Adapters?\b/, ['Protocol Adapter', 'Protocol Adapter（协议适配器）'], ['Protocol Adapter', 'Protocol Adapter(프로토콜 어댑터)'], ['Protocol Adapter', 'Protocol Adapter']),
  term('relayer', /\brelayers?\b/i, ['中继者', '中继者（relayer）'], ['릴레이어', '릴레이어(relayer)'], ['relayer', 'relayer']),
  term('submitter', /\bsubmitters?\b/i, ['提交者', '提交者（submitter）'], ['제출자', '제출자(submitter)'], ['người gửi', 'người gửi (submitter)']),
  term('kindTreeRoot', /\bkind tree root\b/i, ['kind 树根', 'kind 树根（kind tree root）'], ['kind 트리 루트', 'kind 트리 루트(kind tree root)'], ['gốc cây kind', 'kind tree root (gốc cây kind)']),
  term('forwarder', /\bforwarders?\b/i, ['转发合约', '转发合约（forwarder）'], ['포워더', '포워더(forwarder)'], ['forwarder', 'forwarder']),
  term('externalCall', /\bexternal calls?\b/i, ['外部调用', '外部调用'], ['외부 호출', '외부 호출'], ['lệnh gọi bên ngoài', 'lệnh gọi bên ngoài']),
  term('payload', /\bpayloads?\b/i, ['载荷', '载荷（payload）'], ['페이로드', '페이로드(payload)'], ['payload', 'payload']),
  term('complianceUnit', /\bcompliance units?\b/i, ['合规单元', '合规单元（compliance unit）'], ['컴플라이언스 유닛', '컴플라이언스 유닛(compliance unit)'], ['đơn vị tuân thủ', 'đơn vị tuân thủ (compliance unit)']),
  term('holder', /\bholders?\b/i, ['持有者', '持有者', '持有'], ['보유자', '보유자', '보유'], ['người nắm giữ', 'người nắm giữ', 'nắm giữ']),
];

/*
 * "Shielded" as an adjective (a shielded asset, shielded value) is "ẩn danh" in Vietnamese, the
 * word the shielded pool itself uses; Chinese and Korean keep 屏蔽 / 차폐 for it.
 *
 * Vietnamese: a token transfer is "lượt chuyển" (never "chuyển khoản"); a shield / unshield as a
 * noun is "lượt nạp" / "lượt rút".
 */

/**
 * Names and symbols that are never translated: when the English message has one, every
 * translation must too (tests/i18n-messages.test.ts).
 */
export const PROTECTED = ['Anoma', 'Gnoma', 'XAN', 'Protocol Adapter', 'RISC Zero', 'BNB Chain', 'Arbitrum', 'Monad', 'ENS', 'Etherscan', 'Dune', 'Telegram', 'Discord', 'Slack', 'CoinGecko', 'UTC', 'V1', 'V2', 'USDC', 'USDT', 'WBNB', 'AnomaPay', 'GitHub'] as const;

/** Keys allowed to word a term differently (a grammatical variant, or a term used as a plain word). */
export const GLOSSARY_EXEMPT: ReadonlySet<string> = new Set<string>([]);
