# Link API: ENS name links and short codes

Two of the builder's four link styles need a server. Both run on exploreanoma.com, inside the Gnoma
Explorer's Cloudflare Worker. The full and compact links need neither: their page is in the URL
fragment, which reaches no server.

| Endpoint | What it does |
| --- | --- |
| `GET /api/v2/coffee/ens/<name>.eth` | reads the name's `anomapay` ENS text record and answers `{"name", "address", "head", "tail"}`: the Pay Address and its fingerprint, nothing else |
| `POST /api/v2/coffee/short` | body `{"payload": "<the part after /coffee#>", "lang": "en"}`: stores a valid tip page and answers `{"code", "path"}` |
| `GET /c/<code>` | 302 to `/coffee#<payload>` (with the language prefix it was made in), or a small "does not exist" page |

Full request and response details, with every status code: [docs/link-format.md](../../docs/link-format.md).

## What is in this folder

This is **reference code**, like [`../telegram-bot`](../telegram-bot/): it runs inside the Gnoma
Worker, so it is not built or deployed from this repository.

- `coffee.ts`: the three handlers, as they run in production (Hono). The page format code they use
  is in this repository: `decodeCoffeePage` and `encodeCoffeePageCompact` in `shared/anomapay.ts`,
  the code pattern and languages in `shared/coffee-links.ts`.
- `0028_coffee_short.sql`, `0029_coffee_short_daily.sql`: the one table it keeps (Cloudflare D1,
  SQLite) and the index the daily budget reads.

It imports three modules of the host Worker that are not part of this repository:

- `./env`: the Worker's bindings (`DB`, a D1 database).
- `./readCapped`: reads a request body up to a byte limit, refusing a longer one.
- `./ens`: `ensName` (ENS normalization; `null` for an invalid name), `EnsUnavailable` (thrown when
  ENS could not be asked) and `resolveEnsText(env, name, key)`. That function reads a text record
  through the ENS Universal Resolver on free public Ethereum nodes. A value found is asked again of
  a second node, and kept only when both agree. It is cached for 10 minutes (a missing record for 2),
  and only the key `anomapay` may be asked for. A failure is never remembered as "no record".

## Limits the host puts in front

| Route | Limit |
| --- | --- |
| `POST /api/v2/coffee/short` | 3 a minute per address (its own key on the host's rate limiter), then 429 |
| new short codes, across everyone | 300 in any 24 hours (`COFFEE_SHORT_DAILY`), then 503 `daily_limit`; a page already stored still gets its code |
| stored short codes in all | 100,000 (`COFFEE_SHORT_MAX`), then 507 `full` |
| `GET /api/v2/coffee/ens/*` | 60 a minute per address |
| `GET /c/<code>` | the host's per-address page limit |

Codes are 6 to 8 base62 characters of one SHA-256 of the language and the page's compact payload,
so the same page always gets the same code. Rows are never updated or deleted, so codes never expire.

## What it stores, and what it can change

- **ENS lookups** store nothing but the cache above. Gnoma's server reads the record and passes it
  on, so the payer still compares the fingerprint with the one the creator posted.
- **Short codes** store the page (Pay Address, name, token, amounts, note), its language and the time.
  No account, no visitor. Only a payload `decodeCoffeePage` accepts is stored, and it is checked again
  before any redirect. Still, the server decides what a code opens, so a short link is only as
  trustworthy as that server. The tip page always computes the fingerprint from the address it pays.

## Using it from another copy

The builder in this repository calls `https://exploreanoma.com` (`API_BASE` in
`src/lib/coffee-links.ts`; set `VITE_API_BASE` at build time to change it, `''` for the same origin).
The policy in `public/_headers` allows network calls to the site and AnomaPay's two servers only. A
static host that applies it refuses these calls. The builder then shows the ENS name and short code
styles as unavailable and points to exploreanoma.com/labs/coffee. A copy that wants them can add
`https://exploreanoma.com` to `connect-src`, or run this code on its own origin.
