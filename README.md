# Shielded Coffee

**Get tipped. Keep your wallet to yourself.**

Shielded Coffee turns an AnomaPay Pay Address into a private tip page. A creator pastes their Pay
Address, picks a few amounts and shares one link (or puts a button on their site). A supporter opens
the link, compares ten characters at each end of the address, and pays in the official AnomaPay app,
or straight from a browser wallet. Who paid whom, and how much, stays out of public view, and
Shielded Coffee never holds money, keys or accounts.

There is no backend. The whole tip page lives in the link, after the `#`, which browsers never send
to a server. The same page works on exploreanoma.com, on its IPFS copy, or on any static host you
deploy this repository to. Two optional shorter link styles (an ENS name, a short code) use Gnoma's
API and say so; see [Link styles](#link-styles).

Built for the BNB Chain Privacy Hackathon (AnomaPay track).

## Live

| | |
| --- | --- |
| Make a tip page | https://exploreanoma.com/labs/coffee |
| Gnoma's own tip page (a real Pay Address) | [exploreanoma.com/coffee#…](https://exploreanoma.com/coffee#eyJ2IjoxLCJ0IjoiM1h6bkY5ZFhvdjZKVWlKanp2bXZIdmlwYk43Zlc0RGI0dUFKeUJjNnNxQnFGZFliYnpZOWtwV2RFNXJaQU1OWXJHQnFNbk54TDZiRGNIcFhQVUVQMnFLcExxRWljbWlLV1B5Y0xkQ2NlcUxIR3Bzb3dQUGo3cFlGTEZxV2l4NUZIWWhpcFZjVWZCaHNhVzFSaGpQNEFNVFA5NUd5RXhUSlFXYzg4bkFMbzN3dDd2QTdDS285YUJTUCIsIm4iOiJHbm9tYSBFeHBsb3JlciIsImsiOiJic2M6dXNkdCIsImEiOlsiMSIsIjMiLCI1Il0sIm0iOiJUaGFua3MgZm9yIGtlZXBpbmcgQW5vbWEgZGF0YSBvcGVuLiJ9) |
| IPFS copy (same code, no server) | https://gnoma.eth.limo/#/labs/coffee |
| Telegram tips | [@Exploreanomabot](https://t.me/Exploreanomabot): `/setpay`, `/tip` |
| MCP tools for AI agents | `POST https://exploreanoma.com/mcp`, tools `anomapay_*` |
| Integration guide (plain text) | https://exploreanoma.com/coffee/llms.txt (source: `public/coffee/llms.txt`) |

On exploreanoma.com the builder sits inside the Gnoma Explorer, under Experiments. This repository
builds the same pages on their own.

## Status

- This repository was published in December 2026 from the code behind the live pages. Changes
  since then are in the commit history.
- CI runs the lint, type checks, tests and build on every push.
- More is planned, for example:
  - publishing `gnoma-pay-mcp` to npm (today it is built from this repository);
  - wallet pay beyond USDT and USDC on BNB Chain, once each new token or chain is pinned and tested.

## How it works

### Four ways to tip

1. **Tip page, then the AnomaPay app.** For supporters with an AnomaPay account. Private from the
   public: who paid whom and how much. Public: only that AnomaPay settled a shielded transaction
   (plus any deposit the payer made into AnomaPay). AnomaPay itself processes the payment.
2. **Pay from any browser wallet (beta).** One Permit2 signature; AnomaPay's relayer submits the
   transaction. USDT or USDC on BNB Chain, at most 25 per tip. Private: the recipient. Public: the
   payer's wallet and the deposit amount.
3. **Telegram `/tip` with [@Exploreanomabot](https://t.me/Exploreanomabot).** The bot replies with
   two buttons, the recipient's tip page on the site and the same page on the IPFS copy, and never
   moves money. Private: the payment, made in AnomaPay. Kept by the bot: the creator's Telegram id,
   username and Pay Address, until `/forgetpay`.
4. **AI agents: your agent asks, you approve.** The `anomapay_*` tools at exploreanoma.com/mcp and
   the local `gnoma-pay-mcp` server check addresses and prepare a *tip request link*: the creator's
   tip page with one amount locked, an expiry, and a banner saying the link claims an AI agent made
   it. The person opens it, compares the fingerprint and approves in AnomaPay or their own wallet;
   no agent can pay. Private: the payment. Kept: nothing on the hosted tools; a ledger on the
   person's own machine for `gnoma-pay-mcp`. See [Agent tip requests](#agent-tip-requests).

### Paying in the AnomaPay app

```mermaid
sequenceDiagram
    autonumber
    actor C as Creator
    participant B as Builder (in the browser)
    actor S as Supporter
    participant T as Tip page (in the browser)
    participant A as AnomaPay app (anomapay.app)
    participant P as AnomaPay prover + chain

    C->>B: paste Pay Address, name, amounts
    B->>B: check base58 + CRC-32, show fingerprint
    B-->>C: one link /coffee#<payload>, a QR code, a button snippet
    C->>S: share the link (post, bio, Telegram, button on a site)
    S->>T: open the link (the #fragment is never sent to a server)
    T->>T: decode, re-check the address, show first and last 10 characters
    S->>T: pick an amount
    T->>A: open anomapay.app/personal/pay/<payment request>
    S->>A: compare the 10 + 10 characters, approve
    A->>P: shielded transfer
    P-->>C: tokens arrive in the creator's AnomaPay balance
```

### Paying from a browser wallet (beta)

```mermaid
sequenceDiagram
    autonumber
    actor S as Supporter
    participant T as Tip page (in the browser)
    participant W as Browser wallet
    participant A as AnomaPay server and relayer
    participant PA as Protocol Adapter on BNB Chain
    actor C as Creator

    S->>T: pick an amount, press Pay with your wallet
    T->>W: find wallets with EIP-6963, connect the one picked
    T->>W: switch to BNB Chain, add it first if the wallet lacks it
    T->>A: GET /configuration/all
    T->>T: compare forwarder, token and verifying key with the pinned values
    T->>W: read paused and verifier state of the Protocol Adapter, eth_call
    T->>T: check balance, build the transfer with the SDK
    T->>W: approve exactly the amount to Permit2, only if the allowance is short, gas in BNB
    S->>T: review and confirm
    T->>T: write a lock in localStorage, one signature per browser
    T->>W: one EIP-712 Permit2 signature
    T->>A: POST /transactions/bsc with the signed request
    A->>A: build the proof
    A->>PA: relayer submits the transaction
    PA-->>C: tokens reach the creator's private AnomaPay balance
    T->>A: follow the status until final, then link BscScan and Gnoma Explorer
    Note over S,C: Public on BNB Chain: the payer's wallet and the deposit amount. Private: the recipient.
```

- **The link is the page.** Compact JSON (`{v, t: Pay Address, n: name, k: token, a: amounts, m: note}`),
  base64url-encoded in the URL fragment (`encodeCoffeePage` in `shared/anomapay.ts`). The builder
  runs entirely in the browser and sends nothing that is typed into it.
- **One optional read.** The tip page asks AnomaPay's public `/configuration/all` for the live token
  list and falls back to a built-in list when it cannot; it never blocks paying.
- **Three pages:** the builder (`/`, `/labs/coffee`), the tip page (`/coffee#…`, or
  `/coffee/<name>.eth` for an ENS name link) and a sandboxed button for other sites
  (`/embed/coffee?…#…`, iframe or plain link). A fourth, `/coffee/pair#<key>`, pairs a local
  agent's key with this browser (see [Agent tip requests](#agent-tip-requests)).
- **Put it in your bios.** After the link is made, the builder offers a ready line for 13 places
  creators post (X, Farcaster, Telegram, GitHub, YouTube, Instagram, TikTok, Bluesky, Discord,
  Twitch, Linktree, Mastodon, LinkedIn): the link and the 10 + 10 fingerprint, cut to fit that
  platform's bio limit as it counts it, or the fingerprint alone where bio links cannot be clicked.
  It suggests a shorter link style when yours does not fit, and gives GitHub a `.github/FUNDING.yml`
  for a Sponsor button. The builder also notes that round amounts (1, 3, 5) blend in with other
  payments.
- **Four languages:** English, 中文, 한국어, Tiếng Việt (`/zh`, `/ko`, `/vi`), every string, checked by
  tests for missing keys, placeholders and untranslated text.
- **Sign-in caveat.** anomapay.app forgets a payment request when it has to ask for a sign-in first.
  The tip page offers "sign in first" (a link to the app's root, carrying nothing) and, after Pay,
  **Open AnomaPay again** on the same request.

Details: [docs/how-it-works.md](docs/how-it-works.md). Formats: [docs/link-format.md](docs/link-format.md).

## Link styles

Step 3 of the builder offers four ways to share the same page. Whichever a supporter opens, the tip
page shows the 10 + 10 fingerprint of the address it pays, computed from that address.

| Style | Link | Stored anywhere | Works on the IPFS copy | Trade-off |
| --- | --- | --- | --- | --- |
| **Full** (default) | `/coffee#<payload>` | no | yes | longest; needs nothing but the link |
| **Compact** | `/coffee#<payload>` (binary version 2) | no | yes | about a third shorter; needs nothing but the link |
| **ENS name** | `/coffee/<name>.eth` | no (the address is your ENS record) | only while Gnoma's API is reachable | short, and the address comes from a record you control; Gnoma's API reads and relays it. Name at most 40 characters, `.eth` included |
| **Short code** | `/c/<code>` (6 to 8 characters) | yes, on Gnoma's server | no | shortest; Gnoma's server decides what the code opens, so check the fingerprint. At most 300 new codes a day across everyone |

The full and compact links work fully in this repository. The ENS name and short code styles call
Gnoma's API at exploreanoma.com (reference code in [integrations/link-api](integrations/link-api/)).
The policy in `public/_headers` allows calls only to the site and AnomaPay. On a static host that
applies it, the builder says those two styles are unavailable here and points to
exploreanoma.com/labs/coffee. Formats: [docs/link-format.md](docs/link-format.md).

## ENS tip link

`https://exploreanoma.com/coffee/<name>.eth` opens a tip page for your Pay Address, read from your
ENS name. Set it up once in the current ENS app (names on ENS v2 included):

1. Open `https://app.ens.domains/<name>.eth` and connect the wallet that manages the name.
2. Go to **Records**, then **Edit records**, then **Add record**, and choose **Custom record** (a
   text record with your own key).
3. Key: `anomapay` (lower case, exactly).
4. Value: your AnomaPay Pay Address. In AnomaPay: account menu, then **AnomaPay Address**, then **Copy**.
5. Save and confirm. This is one Ethereum transaction, paid in gas.
6. Gnoma can take up to 10 minutes to see a change. Then `https://exploreanoma.com/coffee/<name>.eth`
   opens your tip page. Add `/zh/`, `/ko/` or `/vi/` before `coffee` for another language, and
   `?a=2,5` for your own amounts (one to four; default 1, 3 and 5). The page asks for USDT on BNB Chain.

In the builder, choose **ENS name link**, type the name and press **Check record**: the link is only
made when the record is the Pay Address you pasted. Supporters should still compare the 10 + 10
fingerprint with the one you post. On `/coffee/<name>.eth` the tip page says "Address from
<name>'s ENS record" instead of "Name not verified": only the name's owner can set the record, which
still says nothing about who the person is.

Keep in mind:

- The link is short and the address comes from a record you control, but Gnoma's API reads and
  relays it. The IPFS copy (`gnoma.eth.limo/#/coffee/<name>.eth`) needs Gnoma's API reachable.
- ENS records are public and permanent. Anyone can see which Pay Address a name points to.

## How it uses AnomaPay

The formats follow AnomaPay's published SDK (`@anomaorg/anoma-app-sdk` 2.0.1) and the app's own
routes, and are pinned by tests.

- **Pay Address.** base58 of 135 bytes: four public keys (33 + 33 + 33 + 32) and a big-endian CRC-32
  of them. Checked in the builder and again on every tip page, with a precise reason when it fails.
- **Payment request.** `https://anomapay.app/personal/pay/<base58(135 address bytes ‖ utf8("<network>:<symbol>|<amount>"))>`
  opens AnomaPay with recipient, token and amount filled in. A send form
  (`/personal/send?address=…&token=…`) is the fallback.
- **Token list.** AnomaPay's `/configuration/all`; built-in fallback of USDT and USDC on BNB Chain
  and Ethereum. Default: USDT on BNB Chain.
- **Pay with your wallet (beta).** Deposits a tip straight into the creator's Pay Address from any
  EVM browser wallet, with no AnomaPay account. The SDK builds the resources; the wallet approves
  exactly the amount for Permit2 (`0x000000000022D473030F116dDEE9F6B43aC78BA3`) when needed and signs
  one Permit2 message naming Anoma's forwarder; AnomaPay's server proves the transaction and its
  relayer submits it. Limits:
  - BNB Chain only: USDT (tested with real tips) and USDC (same pinned path); other tokens show
    "not available" and the supporter uses AnomaPay;
  - only one of the page's own amounts, never a typed one, and **at most 25 tokens per tip**;
  - one signature at a time per browser;
  - every contract, token and verifying key the signature names is pinned in `shared/walletpay.ts`
    (from Anoma's published deployments) and cross-checked with AnomaPay's configuration; the keys
    sent to AnomaPay are compared byte for byte with the Pay Address the page shows.

  Polish since the first release:
  - **Wallet picker.** With several browser wallets installed, the page lists them (EIP-6963) and
    pays from the one picked (remembered for the visit, with "Pay from another wallet"); with none
    announced it uses `window.ethereum`. A wallet's name is shown as text, its icon only when it
    is a `data:image/` URI.
  - **BNB Chain added for you.** A wallet that does not know BNB Chain (error 4902, also when
    wrapped in -32603) is asked to add it (`wallet_addEthereumChain`, from the pinned chain id,
    explorer and a public RPC), then to switch; the supporter approves or refuses both.
  - **Clear notes before Connect:** a little BNB is needed for gas (the approval only); on a phone
    with no wallet, open the link in the wallet app's browser or use AnomaPay.
  - **Whose tip is in progress.** The one-signature-per-browser lock now names the creator and the
    fingerprint ends it is for, and "Your last wallet tip" shows only on that creator's page.
  - **After a tip,** next to the BscScan link, **View on Gnoma Explorer** opens
    `https://exploreanoma.com/tx/<hash>` (Gnoma Explorer, the independent Anoma explorer; an
    absolute link, so the IPFS copy uses it too).

## Agent tip requests

An agent never pays. It hands the person a link, and the person decides.

- **The link.** A tip request link is a tip page (payload version 3, `shared/agenttip.ts`) with one
  amount locked, an expiry (24 hours by default, at most 7 days), a short reason and agent label,
  a reference, and a hash of the recipient's address. The page shows the pay controls only if the
  address it will pay matches that hash, leads with "This link says an AI agent made it. Anyone can
  make such a link.", and keeps the label and reason folded away as the link's own words.
- **First time, ask twice.** The first time a browser pays a recipient, and when it already paid
  the same request, the page asks for an extra confirmation. Once expired, the link opens the
  creator's normal tip page.
- **Reply line.** After a settled wallet payment the page shows `Done: <reference> <request id>`,
  which the person may paste back to the agent. It proves nothing about the payment.
- **Where links come from.** The hosted tool `anomapay_tip_request` takes a Pay Address, a tip
  link, an ENS name or a short code; a recipient from a name or code is marked `verified: false`.
  `gnoma-pay-mcp` (0.2.0) makes the same links on the person's own machine, inside their caps and
  allowlist, and records the reason and reference in its local ledger (`prune` removes old entries).
- **Pairing (optional).** `gnoma-pay-mcp pair` makes a key on the person's machine and prints a
  `/coffee/pair#<key>` link. In their own browser the person checks the key's fingerprint and types
  a name; links that key signs then read "A link from an agent you paired". Only the title changes:
  the fingerprint, the locked amount and the first-time confirmation stay. Pairing does not protect
  against a program that can already read files on that computer.

Formats and the exact page rules: [public/coffee/llms.txt](public/coffee/llms.txt) (section 2) and
[integrations/pay-mcp](integrations/pay-mcp/).

## What is private, and what is not

| | Private | Public or visible |
| --- | --- | --- |
| Who paid whom, how much (payment in AnomaPay) | yes, from the public | AnomaPay itself processes it; its prover sees it while it works |
| The tip page's contents | never sent to the host (URL fragment) | anyone who has the link can read the name, note, amounts and Pay Address: it is encoded, not encrypted |
| The Pay Address | | public by design: it only receives, and the page shows it |
| Short code / ENS name link (optional styles) | the full and compact links store nothing | a short code stores the page on Gnoma's server; an ENS record is public and permanent, so anyone can see which Pay Address a name points to |
| That a tip page was opened | no cookies, no analytics in this app, fonts served locally | the host sees a page load without the fragment (exploreanoma.com keeps an anonymous count by route); AnomaPay sees the token-list request |
| Where a button is embedded | the page path and query of the embedding site | the button (iframe) sends the embedding site's origin as the referrer, and exploreanoma.com counts it |
| Wallet pay (beta) | the recipient (the in-progress record naming the creator stays in the payer's browser localStorage) | the supporter's wallet address and the deposit amount are public on BNB Chain |
| Telegram bot | | keeps the creator's Telegram user id, username and Pay Address until `/forgetpay` |
| Agent tip requests | the reason, label and reference stay in the link's fragment; paired keys and paid requests are remembered in the payer's browser only | anyone who has the link can read them; `gnoma-pay-mcp` keeps a ledger on the person's own machine |

AnomaPay is not available in every region, and it screens addresses on its own servers (a refused
region gets HTTP 451; a wallet can be declined). Shielded Coffee shows AnomaPay's answer, cannot
predict it and does not work around it. More: [docs/privacy.md](docs/privacy.md).

## Security model

A tip page is a link to someone's money. The asset to protect is the Pay Address on its way from
the creator to the supporter's AnomaPay screen.

1. **Fingerprint.** The first and last 10 characters, in groups of five, on the tip page, in the
   hand-off, in the builder, in the text the creator posts next to their link, and in every
   integration. The supporter compares them with AnomaPay before approving; a tampered page cannot
   fake what the creator posted elsewhere.
2. **One source.** The fingerprint and the payment request come from the same string (`tipTarget`
   in `shared/anomapay.ts`). There is no second copy to drift.
3. **Strict Content Security Policy** (`public/_headers`): `script-src 'self' 'wasm-unsafe-eval'`, no
   inline script (`scripts/check-dist.mjs` fails the build on one), `connect-src` limited to the site
   and AnomaPay's two hosts, no font or analytics host, `object-src 'none'`, `base-uri 'self'`. The
   builder and the button get a second policy without `'wasm-unsafe-eval'`. Only the button may be
   framed. `tests/csp.test.ts` pins it.
4. **verify-live.** `npm run verify -- --base https://your.host` compares the served HTML, every
   script and the headers with a local build of the same commit (`--static` for plain static hosts,
   `--ipfs` for a gateway).

Threat model and reporting: [SECURITY.md](SECURITY.md).

## Run it

Node 20.19 or newer. No environment variables are needed.

```sh
npm ci
npm run dev          # http://localhost:5313 (builder at /, tip pages at /coffee#…)
```

## Test

```sh
npm run lint
npm run typecheck
npm test             # vitest
npm run build        # type-check, vite build, then scripts/check-dist.mjs
```

The tests cover the Pay Address, payment-request and tip-link formats (version 1 and compact
version 2 round trips, and every way a version 2 payload can be cut or changed), the ENS and short
link helpers, the tip page and builder
markup rules, the button and its resize protocol, the CSP and the live check, all four languages,
wallet-pay pins, caps and signing data, adding BNB Chain to a wallet, wallet discovery and the
pending-tip record, the bio lines against every platform's limit, the integration guide (its example and both encoders are
decoded by the site's own decoder), tip request links (encoding, the recipient hash, expiry, the
reply line, pairing and signatures), the Telegram `/tip` parsing and both MCP integrations. No test
moves money; AnomaPay and the wallet are stubbed.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the same on every push and pull
request. It needs no secrets and deploys nothing.

## Deploy (static files)

`npm run build` writes `dist/`: HTML, JS, CSS, fonts, one WebAssembly file (wallet pay) and a
`_headers` file.

- **Cloudflare Pages, Netlify:** both read `dist/_headers`. Add a single-page-app fallback
  (`/* /index.html 200`) so `/coffee` and `/labs/coffee` load the app.
- **Hosts without `_headers`:** copy the policies from `public/_headers` into the server's config.
- **IPFS:** `npm run build:ipfs` writes `dist-ipfs/` with relative paths and hash routes (`/#/coffee#…`).

Tip links the builder writes point to `COFFEE_WEB_ORIGIN` and `COFFEE_IPFS_ORIGIN` in
`shared/anomapay.ts` (exploreanoma.com and gnoma.eth.limo). A fork that hosts its own copy changes
those two lines.

## Integrations (examples)

| | |
| --- | --- |
| [integrations/link-api](integrations/link-api/) | the ENS name link and short code endpoints of exploreanoma.com (reference code; it runs inside the explorer's Worker) |
| [integrations/telegram-bot](integrations/telegram-bot/) | `/tip` in any Telegram chat, live on @Exploreanomabot (reference code; it runs inside the explorer's Worker) |
| [integrations/hosted-mcp](integrations/hosted-mcp/) | the four `anomapay_*` tools of exploreanoma.com/mcp, tip requests included (tested here) |
| [integrations/pay-mcp](integrations/pay-mcp/) | a local MCP server: an agent prepares tip request links inside a per-tip cap, a daily cap and an allowlist, optionally signed with a paired key; a person approves (tested here) |

None of them can move money: each hands a person a link to approve.

## Limitations

- **A page cannot prove who owns an address.** The name is whatever the creator typed ("Name not
  verified"). The fingerprint, posted by the creator on their own profiles, is the defence.
- **No payment confirmation.** A shielded payment cannot be seen from outside, so the page cannot
  tell a creator who paid; only their AnomaPay app shows it.
- **Wallet pay is beta**, BNB Chain only, at most 25 tokens per tip.
- **Static hosts differ.** The Worker that serves exploreanoma.com also narrows `script-src` to
  `/assets/` on payment pages (`src/csp.ts`, kept as a reference); a plain static host serves
  `public/_headers` as written.

## Credits

- Made by the team behind Gnoma Explorer, the independent Anoma explorer at exploreanoma.com. Not
  affiliated with, run or endorsed by Anoma, Heliax, AnomaPay or BNB Chain.
- AnomaPay and `@anomaorg/anoma-app-sdk` are the Anoma team's. Third-party licences: [NOTICE.md](NOTICE.md).
- Written with the help of an AI coding assistant; every change is covered by the checks above.

## License

[MIT](LICENSE).
