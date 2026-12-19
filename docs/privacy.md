# Privacy

This app (the code in this repository, outside `integrations/`) has no backend, no database, no
analytics, no cookies and no accounts. Fonts are served from the site itself, so no font host learns
of a visit. The live deployment on exploreanoma.com and the optional Telegram bot add the few things
listed below.

## What each party can see

| Party | Sees | Does not see |
| --- | --- | --- |
| The public / BNB Chain | that AnomaPay settled a shielded transaction; a public deposit into AnomaPay if the payer made one | who paid whom, how much (shielded) |
| The host serving this app | a request for `/coffee` or `/labs/coffee`, IP and user agent, as any web server does (exploreanoma.com also keeps an anonymous page count by route) | the tip page's contents (URL fragment, never sent) |
| AnomaPay | the token-list request; then everything AnomaPay itself needs to process a payment (its prover sees the payment while it works; it screens addresses and may refuse regions) | |
| A site that embeds the button | nothing about who clicks it until they open the tip page | |
| The host serving the button (iframe) | the embedding site's origin (the browser sends it as the referrer; never its path or query), which exploreanoma.com counts | who views or clicks the button |
| Anyone with the link | the creator's name, note, amounts and Pay Address | anything about payers |
| This repository's code | nothing (no backend) | everything |
| The exploreanoma.com operators | the anonymous page count by route and the embedding-site origins above; for Telegram bot users, the Telegram user id, username and Pay Address until `/forgetpay`; the pages behind short codes; which ENS names were looked up | the contents of full and compact links, who paid whom |

## Optional link styles

The full and compact links keep the page in the fragment, so no server sees it. The two optional
styles do not:

- **Short code** (`/c/<code>`): the page (Pay Address, name, token, amounts, note), its language and
  the time are stored on Gnoma's server, with no account or visitor attached, and never deleted.
  The server decides what a code opens.
- **ENS name link** (`/coffee/<name>.eth`): the name is in the path, so the host sees which name was
  opened, and Gnoma's API reads its `anomapay` record. ENS records are public and permanent: anyone
  can see which Pay Address a name points to.

## Wallet pay (beta)

The supporter's EVM wallet signs a Permit2 transfer on BNB Chain. The wallet address and the token
amount moved into AnomaPay are public on chain. What happens inside AnomaPay afterwards, including
that it landed in the creator's balance, is shielded.

While a tip is in flight, the page keeps one record in the payer's browser `localStorage` (never
sent anywhere): the wallet, chain, token, amount, permit nonce and deadline, AnomaPay's request id
and final status, and, since December 2026, who the tip is for: the first and last 10 characters of
the creator's Pay Address (the fingerprint ends) and the page's name, at most 40 characters. It is
stored only in the payer's browser, so the lock can say whose tip is in progress and "Your last
wallet tip" shows only on that creator's page. Clearing the site's data removes it. The wallet
chosen in the picker (its EIP-6963 id, such as `io.metamask`) is kept in `sessionStorage` for the
visit only.

When the payer has more than one wallet extension, the page asks them to announce themselves
(EIP-6963); this prompts nothing in any wallet. After a tip, the **View on Gnoma Explorer** link
opens the settlement on exploreanoma.com only if the payer clicks it.

## Telegram bot

Keeps the Telegram user id, last-seen username and Pay Address of people who used `/setpay`, until
`/forgetpay`, `/stop` or blocking the bot. It never learns whether anyone paid. See
`integrations/telegram-bot/README.md`.
