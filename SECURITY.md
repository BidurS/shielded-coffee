# Security

## Reporting

Please report a vulnerability privately through GitHub: **Security → Report a vulnerability** on
this repository (private vulnerability reporting). Do not open a public issue for it. Include the
URL or file, what an attacker can do, and steps to reproduce. You should get an answer within a few
days. There is no bug bounty.

Problems in AnomaPay itself (its app, prover, servers or SDK) belong to the Anoma team, not here.

## What Shielded Coffee protects

The tip pages hold no money, keys, accounts or data; the optional Telegram bot keeps only what
`integrations/telegram-bot/README.md` lists. The asset it protects is **the recipient's
Pay Address on its way from the creator to the supporter's AnomaPay screen**: if an attacker can
swap it, the supporter pays the attacker.

| Threat | Defence |
| --- | --- |
| A tampered or look-alike tip link | The supporter is shown the first and last 10 characters and told to compare them with AnomaPay's own confirmation screen; the creator is told to post the same characters on their own profile. A link cannot fake what the creator posted elsewhere. |
| A typo or truncated address | base58 + length + CRC-32 check in the builder and on every tip page, with a reason (`shared/anomapay.ts`). |
| Code on the page changing the address after it is shown | The fingerprint and the payment request come from one string (`tipTarget`); no inline script; `script-src 'self'` only; no third-party script. |
| Injected markup in a name or note | Plain text only, length-capped, bidi and control characters refused (`shared/text.ts`); React escapes output. |
| A compromised or modified deployment | `scripts/verify-live.mjs` compares the served HTML, scripts and headers with a local build of the same commit. Anyone can run it. |
| Framing / clickjacking of the tip page | `X-Frame-Options: SAMEORIGIN`; only `/embed/*` (a button, no address input) may be framed, with `COEP`/`CORP`. |
| Data leaving the page | `connect-src` is this origin plus AnomaPay's two API hosts; `form-action 'self'`; the page itself is in the URL fragment and never sent to the host. |
| Wallet pay (beta) signing something else | Every contract, token and verifying key the Permit2 signature names is pinned (`shared/walletpay.ts`) and cross-checked with AnomaPay's configuration; only the page's amounts, at most 25 tokens; one signature at a time; keys checked byte for byte against the shown Pay Address. BNB Chain only. |

## Content Security Policy

`public/_headers` applies the payment policy to every path and a stricter one (no
`'wasm-unsafe-eval'`) to the builder and the embed. Browsers enforce every policy they receive, so
the second one can only remove permissions. `scripts/check-dist.mjs` fails a build that contains an
inline script or a cross-origin script, and `tests/csp.test.ts` pins the policies.

**Static host vs Worker.** exploreanoma.com is served by a Cloudflare Worker that additionally
narrows `script-src 'self'` to `<origin>/assets/` on payment pages (`src/csp.ts`, kept here as the
reference). A plain static host serves `public/_headers` as written. Both are checked by
`verify-live` (`--static` for the latter). Hosts that ignore `_headers` need the same headers set in
their own configuration; without them the page still works but loses this layer.

## What is out of scope

- Who owns a Pay Address: no page can prove it ("Name not verified" is shown on purpose).
- AnomaPay's region refusals (HTTP 451) and address screening: AnomaPay's servers decide; Shielded
  Coffee neither predicts nor works around them.
- The privacy of AnomaPay's shielded pool itself.
