# Telegram tips: @Exploreanomabot

Private tips inside Telegram chats, live on [@Exploreanomabot](https://t.me/Exploreanomabot). A plain
bot: no Mini App and no payment inside Telegram. `/tip` answers with a button that opens the
recipient's Shielded Coffee tip page, where the payer picks an amount and the official AnomaPay app
takes the payment. The bot never moves money, never talks to AnomaPay's servers and never asks for
a key.

| Command | Where | What it does |
| --- | --- | --- |
| `/setpay <Pay Address>` | private chat only | keeps where this person's tips go (the address is checked: base58, 135 bytes, CRC-32) |
| `/mypay` | anywhere | their fingerprint (first and last 10 characters) and their tip page |
| `/forgetpay` | anywhere | deletes the row |
| `/tip [amount] [usdc]` | as a reply to someone's message | a button to that person's tip page |
| `/tip @username [amount]` | anywhere | the same, found by username (the reply says so and asks for a fingerprint check) |
| `/tiphelp` | anywhere | all of the above, and what is kept |

## What is in this folder

This is **reference code**: the bot runs inside the Gnoma Explorer's Cloudflare Worker, next to its
alert bot, so it is not built or deployed from this repository.

- `tips.ts`: the command handlers, as they run in production. It imports three modules of the host
  Worker that are not part of this repository: `./alerts` (the `Chat` and `BotReply` types and the
  webhook that routes a message to `tipCommand`), `./telegram` (the `TgButton` type; sending is done
  by the host with no parse mode, so nothing in a reply is markup) and `./i18n` (`botT`, which reads
  the strings in `messages/`).
- `messages/{en,zh,ko,vi}.ts`: every reply the tip commands send, in all four languages.
- `0027_tg_pay.sql`: the one table it keeps (Cloudflare D1, SQLite).
- The framework-free half, which reads what follows `/tip` and `/setpay` and builds the tip link, is
  `shared/tips.ts` in this repository, tested in `tests/tips.test.ts`.

## What is kept, and what is not

Per person who sent `/setpay`: the Telegram user id, the username the bot last saw for it (lower
case) and the Pay Address. A Pay Address is public by design (it only receives), but the bot only
ever writes it back as its fingerprint and inside the tip link. `/forgetpay`, `/stop` in the private
chat, or blocking the bot deletes the row. Nothing about tips is kept: the bot never learns whether
anyone paid, and a shielded payment cannot be seen from outside.

A message that looks like a recovery phrase or a private key sent to `/setpay` is refused, and the
reply asks the person to delete it (`looksSecret` in `shared/tips.ts`).

## Running your own

Configuration is by environment variables (Worker secrets) only; see `.env.example` for the names.
The host also needs the webhook route, a per-chat rate limiter and the table above. The handlers'
own tests (real SQL over the migrations, Telegram stubbed, nothing leaves the machine) live in the
Gnoma Explorer's repository.
