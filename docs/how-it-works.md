# How it works

## Pieces

| Path | What |
| --- | --- |
| `shared/anomapay.ts` | Pay Address, payment request and tip-page formats; the token list; no DOM, no React |
| `shared/fingerprint.ts`, `shared/text.ts` | the fingerprint; plain-text rules for names and notes |
| `shared/walletpay.ts` | wallet pay (beta): the switch, pins, caps and the checks that need no SDK |
| `shared/tips.ts` | Telegram `/tip` parsing and tip links (used by the bot) |
| `src/pages/Coffee.tsx` | the builder and the tip page |
| `src/pages/CoffeeButton.tsx`, `src/pages/Embed.tsx` | the button for other sites |
| `src/pages/CoffeeWalletPay.tsx`, `src/lib/walletPay/` | wallet pay UI and SDK glue (lazy-loaded) |
| `src/components/coffee/` | the parts of those pages |
| `src/i18n/` | ICU-subset messages in en, zh, ko, vi |
| `public/_headers` | security headers and CSP |
| `scripts/check-dist.mjs`, `scripts/verify-live.mjs` | build check; deployment check |
| `src/csp.ts` | the Worker-side CSP rewrite used on exploreanoma.com (reference, tested) |
| `src/fonts.css` | IBM Plex, served from the site (no font host) |
| `public/coffee/llms.txt` | the integration guide for developers and AI agents (link format, button, MCP tools) |
| `integrations/` | the Telegram `/tip` bot and the MCP tools, as examples (see their READMEs) |

## Builder (`/`, `/labs/coffee`)

1. **Your Pay Address.** Pasted, checked as you type, shown as its fingerprint. The creator ticks
   "this is mine" after comparing it with their AnomaPay app.
2. **Your page.** Name, an optional note, token and up to four amounts, with a live preview (phone or
   desktop) that is the real tip page in an iframe.
3. **Share.** The link (web and IPFS), a QR code, a "post this next to your link" sentence with the
   fingerprint, and the button snippets with style controls.

The builder never sends what is typed anywhere. Its only network use is the token list.

## Tip page (`/coffee#…`)

Decodes the fragment, checks everything again, and shows: the creator's name ("Name not verified"),
the note, amount chips (plus "Other"), the fingerprint with the instruction to compare it in
AnomaPay, the privacy summary and one button: **Pay N TOKEN with AnomaPay**, which opens the payment
request in AnomaPay. "Other ways to pay" offers the send form, the full address and a QR code.

A second option, **Pay with your wallet (beta)**, sits below it (`WALLET_PAY_ENABLED` in
`shared/walletpay.ts`; with the switch off, `?walletpay=1` still shows it).
On the first click it loads the SDK and its WebAssembly, connects an EVM wallet on BNB Chain, checks
AnomaPay's configuration against the pins, asks for one Permit2 signature for exactly the chosen
amount, and hands the transaction to AnomaPay's server to prove and submit. It then follows the
status until it is final. Limits: BNB Chain only (USDT, and USDC with the same pinned path), only
one of the page's own amounts, at most 25 tokens per tip.

## Signing in to AnomaPay

anomapay.app forgets a payment request when it has to ask for a sign-in first. Before Pay, the tip
page offers a "sign in first" link to the app's root (never carrying the address or amount); after
Pay, it says so and makes **Open AnomaPay again** the main action, on the same payment request.

## Languages

`/zh`, `/ko`, `/vi` prefixes (or `?lang=` on the embed). The language menu is on every page. Tests
check that every language has every key, the same placeholders and plural forms, and no English
left where a translation is expected.
