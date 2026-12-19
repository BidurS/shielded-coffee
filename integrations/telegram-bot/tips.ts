/**
 * Private tips in Telegram: /tip answers with a button that opens the recipient's Shielded Coffee
 * page (shared/anomapay.ts, shared/tips.ts), where the payer picks an amount and the official
 * AnomaPay app takes the payment. A plain bot: no Mini App and no payment inside Telegram. The bot
 * never moves money, never talks to AnomaPay's servers, and never asks for a key.
 *
 *   /setpay <Pay Address>   in a private chat only: keep where this person's tips go
 *   /mypay                  their fingerprint and their tip page
 *   /forgetpay              delete the row
 *   /tip [amount] [usdc]    as a reply to someone's message, or /tip @username [amount]
 *   /tiphelp                all of the above, and what is kept
 *
 * What is kept (table tg_pay, 0027_tg_pay.sql): the Telegram user id, the username the bot last
 * saw for it (lower case), the Pay Address and when the row changed. A Pay Address is public by
 * design (it is what a payer needs), but it is still only ever written back as its fingerprint, the
 * first and last ten characters, and inside the tip link. /forgetpay deletes the row; so do /stop
 * in the private chat and the person blocking the bot (the host's chat handler deletes the row: a
 * private chat's id is the user's id).
 *
 * Who is who. The user id is the identity: /setpay, /mypay and /forgetpay act on the sender's own
 * id, and /tip as a reply looks the author up by id. A username is only a way to find a row, and
 * usernames change hands, so (1) every tip command refreshes the sender's username and takes that
 * name away from any other row that still has it, in the same batch as the command's own read,
 * (2) the same is done for the author of a replied-to message, and (3) an answer found by username
 * says so and asks the payer to confirm the fingerprint or to reply to a message instead.
 *
 * Text. Every answer is plain text, sent by the host with no parse mode, so nothing in it is
 * markup. Nothing a person typed is written back except a username that passed tgUsername and an
 * amount that passed tipAmount: never a display name (it may be a link), never a rejected address.
 *
 * Cost: one batch per command, on the primary key or the unique username index; a write only when
 * something changed. The host's per-chat limiter in front of the webhook bounds each chat.
 *
 * Host modules. `./alerts`, `./i18n` and `./telegram` belong to the bot host (the Gnoma Explorer
 * Worker) and are not part of this repository; integrations/telegram-bot/README.md lists what each
 * one provides.
 */
import { payFingerprint, tokenLabel } from '../../shared/anomapay';
import { looksSecret, parseTip, TIP_LIMITS, tgUsername, tipLinks } from '../../shared/tips';
import type { BotReply, Chat } from './alerts';
import { botT, type BotT } from './i18n';
import type { TgButton } from './telegram';

/** The commands answered here; the host's chat handler hands these over and keeps the rest. */
export const TIP_COMMANDS: ReadonlySet<string> = new Set(['/setpay', '/mypay', '/forgetpay', '/tip', '/tiphelp']);

/** The parts of a Telegram message the tip commands read. Everything is checked before use. */
export interface TipMessage {
  message_id?: unknown;
  from?: unknown;
  /** Set when the message was sent in the name of a chat: an anonymous admin, or a channel. */
  sender_chat?: unknown;
  is_topic_message?: unknown;
  message_thread_id?: unknown;
  entities?: unknown;
  reply_to_message?: { message_id?: unknown; from?: unknown; sender_chat?: unknown; forum_topic_created?: unknown } | null;
}

/** A person on Telegram, as far as tips need one. */
export interface TgUser {
  id: string;
  /** Lower case, no @; null when they have none (or it is not a username the bot accepts). */
  username: string | null;
  bot: boolean;
}

/** Reads a Telegram `User`. Null when it is missing or its id is not a positive whole number. */
export function tgUser(from: unknown): TgUser | null {
  const u = from as { id?: unknown; is_bot?: unknown; username?: unknown } | null | undefined;
  if (!u || typeof u.id !== 'number' || !Number.isSafeInteger(u.id) || u.id <= 0) return null;
  return { id: String(u.id), username: tgUsername(u.username), bot: u.is_bot === true };
}

export interface PayRow {
  user_id: string;
  username: string | null;
  pay_address: string;
  updated_at: number;
}

/**
 * The bot heard from `user`: their username is theirs now. Takes it from any other row that still
 * has it (the account that held the name before), then puts it on their own row if they have one.
 * Both statements match nothing, and write nothing, when the row is already right.
 */
export function seenStatements(db: D1Database, user: TgUser, now: number): D1PreparedStatement[] {
  return [
    ...(user.username ? [db.prepare('UPDATE tg_pay SET username = NULL, updated_at = ?3 WHERE username = ?1 AND user_id <> ?2').bind(user.username, user.id, now)] : []),
    db.prepare('UPDATE tg_pay SET username = ?2, updated_at = ?3 WHERE user_id = ?1 AND username IS NOT ?2').bind(user.id, user.username, now),
  ];
}

const BY_ID = 'SELECT user_id, username, pay_address, updated_at FROM tg_pay WHERE user_id = ?1';
const BY_NAME = 'SELECT user_id, username, pay_address, updated_at FROM tg_pay WHERE username = ?1';

/** The statements, then one read: the row the last statement returns, or null. One round trip. */
async function readAfter(db: D1Database, before: D1PreparedStatement[], read: D1PreparedStatement): Promise<PayRow | null> {
  const out = await db.batch<PayRow>([...before, read]);
  return out.at(-1)?.results?.[0] ?? null;
}

/** The Pay Address kept for a Telegram user id, or null. */
export const payOf = (db: D1Database, userId: string): Promise<PayRow | null> => db.prepare(BY_ID).bind(userId).first<PayRow>();

/**
 * Keep `address` (already checked) for `user`. False when the table is full and the user has no
 * row yet: the insert happens only for someone already in it, or while the row at the limit's
 * offset does not exist (a probe that stops at the end of the table).
 */
export async function savePay(db: D1Database, user: TgUser, address: string, now: number): Promise<boolean> {
  const out = await db.batch<{ user_id: string }>([
    ...(user.username ? [db.prepare('UPDATE tg_pay SET username = NULL, updated_at = ?3 WHERE username = ?1 AND user_id <> ?2').bind(user.username, user.id, now)] : []),
    db
      .prepare(
        `INSERT INTO tg_pay (user_id, username, pay_address, updated_at)
         SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM tg_pay WHERE user_id = ?1) OR NOT EXISTS (SELECT 1 FROM tg_pay LIMIT 1 OFFSET ?5)
         ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, pay_address = excluded.pay_address, updated_at = excluded.updated_at
         RETURNING user_id`,
      )
      .bind(user.id, user.username, address, now, TIP_LIMITS.rows - 1),
  ]);
  return (out.at(-1)?.results?.length ?? 0) > 0;
}

/** Delete what is kept for a user id. True when there was a row. */
export async function forgetPay(db: D1Database, userId: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM tg_pay WHERE user_id = ?1').bind(userId).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

const fingerprint = (address: string) => payFingerprint(address) ?? { head: '', tail: '' };

/** The two buttons under a tip: the page on the site, and the same page on the IPFS copy. */
function tipButtons(t: BotT, links: { web: string; ipfs: string }, amount: string | null, token: string): TgButton[][] {
  const symbol = (token.split(':')[1] ?? '').toUpperCase();
  return [
    [{ text: t('bot.tip.button', { has: amount ? 'yes' : 'no', amount: amount ?? '', symbol }), url: links.web }],
    [{ text: t('bot.tip.buttonIpfs'), url: links.ipfs }],
  ];
}

/** What a tip page calls its recipient: their @username, or a neutral phrase (never a display name). */
const pageName = (t: BotT, username: string | null) => (username ? `@${username}` : t('bot.tip.someone'));

/** /setpay: private chats only; a group is told to use one, and nothing from the message is repeated. */
async function setPay(db: D1Database, chat: Chat, t: BotT, sender: TgUser | null, args: string[], now: number): Promise<BotReply> {
  if (!chat.private) return t('bot.pay.group');
  if (!sender) return t('bot.pay.who');
  if (args.length === 0) return t('bot.pay.how');
  if (looksSecret(args)) return t('bot.pay.secret');
  // An address a chat app broke over two lines is put back together; the checksum decides.
  const address = args.join('');
  const fp = payFingerprint(address);
  if (!fp) return t('bot.pay.bad');
  if (!(await savePay(db, sender, address, now))) return t('bot.pay.full');
  return t('bot.pay.saved', { ...fp, named: sender.username ? 'yes' : 'no', who: sender.username ?? '' });
}

async function myPay(db: D1Database, chat: Chat, t: BotT, sender: TgUser | null, now: number): Promise<BotReply> {
  if (!sender) return t('bot.pay.who');
  const row = await readAfter(db, seenStatements(db, sender, now), db.prepare(BY_ID).bind(sender.id));
  const links = row && tipLinks(row.pay_address, { name: pageName(t, sender.username), lang: chat.locale });
  if (!row || !links) return t('bot.pay.none');
  return { text: t('bot.pay.mine', fingerprint(row.pay_address)), buttons: tipButtons(t, links, null, '') };
}

/** The person a text_mention entity names (someone without a username, picked from the member list), if any. */
function mentioned(entities: unknown): { user: TgUser | null; offset: number; length: number } | null {
  if (!Array.isArray(entities)) return null;
  for (const e of entities.slice(0, 20) as { type?: unknown; offset?: unknown; length?: unknown; user?: unknown }[]) {
    if (e?.type !== 'text_mention' || typeof e.offset !== 'number' || typeof e.length !== 'number' || e.offset < 0 || e.length <= 0) continue;
    return { user: tgUser(e.user), offset: e.offset, length: e.length };
  }
  return null;
}

type Target = { by: 'id'; user: TgUser } | { by: 'name'; username: string };

/**
 * /tip: who is meant, then one batch (the sender seen, the replied-to author seen, the recipient
 * read). A named recipient (@username, or a mention) wins over the message replied to: in a forum
 * topic every message is technically a reply to the topic's first message.
 */
async function tip(db: D1Database, chat: Chat, t: BotT, sender: TgUser | null, msg: TipMessage, text: string, now: number): Promise<BotReply> {
  const mention = mentioned(msg.entities);
  // The mention's own characters (a display name, spaces and all) are not arguments.
  const rest = mention ? text.slice(0, mention.offset) + ' ' + text.slice(mention.offset + mention.length) : text;
  const parsed = parseTip(rest.trim().split(/\s+/).slice(1));
  if ('error' in parsed) return parsed.error === 'amount' ? t('bot.tip.amount', { max: TIP_LIMITS.max, decimals: TIP_LIMITS.decimals }) : t('bot.tip.how');

  let target: Target;
  const reply = msg.reply_to_message;
  const topicStart = !!reply && (reply.forum_topic_created !== undefined || (msg.is_topic_message === true && reply.message_id !== undefined && reply.message_id === msg.message_thread_id));
  if (mention) {
    if (parsed.username) return t('bot.tip.how');
    if (!mention.user) return t('bot.tip.anonymous');
    target = { by: 'id', user: mention.user };
  } else if (parsed.username) {
    target = { by: 'name', username: parsed.username };
  } else if (reply && !topicStart) {
    const author = reply.sender_chat === undefined || reply.sender_chat === null ? tgUser(reply.from) : null;
    if (!author) return t('bot.tip.anonymous');
    target = { by: 'id', user: author };
  } else {
    return t('bot.tip.how');
  }
  if (target.by === 'id' && target.user.bot) return t('bot.tip.bot');
  if (sender && (target.by === 'id' ? target.user.id === sender.id : target.username === sender.username)) return t('bot.tip.self');

  const row = await readAfter(
    db,
    [...(sender ? seenStatements(db, sender, now) : []), ...(target.by === 'id' ? seenStatements(db, target.user, now) : [])],
    target.by === 'id' ? db.prepare(BY_ID).bind(target.user.id) : db.prepare(BY_NAME).bind(target.username),
  );
  const username = target.by === 'id' ? target.user.username : target.username;
  const who = { named: username ? 'yes' : 'no', who: username ?? '' };
  // A row found by username may be an earlier holder's (the name is only corrected when the bot
  // hears from the old or the new holder), so the tip page does not carry the name as its title:
  // only a recipient Telegram identified by id gets "@name" there.
  const links = row && tipLinks(row.pay_address, { name: pageName(t, target.by === 'id' ? username : null), amount: parsed.amount, token: parsed.token, lang: chat.locale });
  if (!row || !links) return t('bot.tip.unknown', who);
  const ready = t('bot.tip.ready', { ...who, ...fingerprint(row.pay_address), has: parsed.amount ? 'yes' : 'no', amount: parsed.amount ?? '', token: tokenLabel(parsed.token) });
  return { text: target.by === 'name' ? `${t('bot.tip.byName')}\n\n${ready}` : ready, buttons: tipButtons(t, links, parsed.amount, parsed.token) };
}

/**
 * The tip commands. Null when the text is none of them. In a group the answer is sent as a reply
 * to the command, so it sits under it (and in its topic).
 */
export async function tipCommand(db: D1Database, chat: Chat, msg: TipMessage, text: string, now: number): Promise<BotReply | null> {
  const [head, ...args] = text.trim().split(/\s+/);
  const cmd = head.split('@')[0].toLowerCase();
  if (!TIP_COMMANDS.has(cmd)) return null;
  const t = botT(chat.locale ?? 'en');
  // A message sent in the name of a chat (an anonymous admin, a channel) has no person behind it that the bot can tell.
  const person = msg.sender_chat === undefined || msg.sender_chat === null ? tgUser(msg.from) : null;
  const sender = person && !person.bot ? person : null;
  let reply: BotReply;
  if (cmd === '/tiphelp') reply = t('bot.tip.help');
  else if (cmd === '/setpay') reply = await setPay(db, chat, t, sender, args, now);
  else if (cmd === '/mypay') reply = await myPay(db, chat, t, sender, now);
  else if (cmd === '/forgetpay') reply = !sender ? t('bot.pay.who') : (await forgetPay(db, sender.id)) ? t('bot.pay.forgot') : t('bot.pay.forgotNone');
  else reply = await tip(db, chat, t, sender, msg, text, now);
  if (chat.private || typeof msg.message_id !== 'number') return reply;
  return typeof reply === 'string' ? { text: reply, replyTo: msg.message_id } : { ...reply, replyTo: msg.message_id };
}
