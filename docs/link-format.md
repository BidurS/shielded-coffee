# Link formats

Everything here is implemented in `shared/anomapay.ts` and `shared/coffee-links.ts`, and pinned by
`tests/anomapay.test.ts`, `tests/coffee.test.ts` and `tests/coffee-links.test.ts`. The AnomaPay formats follow the published SDK
(`@anomaorg/anoma-app-sdk` 2.0.1, `src/keys/payAddress.ts`) and the app's own payment-request route
(`/$audience/pay/$data`), not the docs site, which still describes an older Base64URL format.

## AnomaPay Pay Address

```
base58( K1[33] ‖ K2[33] ‖ K3[33] ‖ K4[32] ‖ CRC32_BE(K1‖K2‖K3‖K4)[4] )     135 bytes, ~184 chars
```

Four public keys and a big-endian CRC-32 of them, Bitcoin base58 alphabet. The CRC catches typing
mistakes; it says nothing about who owns the address. `payAddressProblem()` names the failure:
`short`, `long`, `chars` or `checksum`.

**Fingerprint:** the first and last 10 characters (`payFingerprint`), shown in groups of five.

## AnomaPay payment request

```
https://anomapay.app/personal/pay/<base58( 135 Pay Address bytes ‖ utf8("<network>:<symbol>|<amount>") )>
```

- token id: lower case `<network>:<symbol>`, e.g. `bsc:usdt` (`TOKEN_ID`);
- amount: whole tokens as a decimal string, e.g. `5` or `2.5`, above zero, at most 1,000,000
  (`AMOUNT`).

Fallback when a request cannot be built: `https://anomapay.app/personal/send?address=<Pay Address>&token=<id>`.

## Tip page (Shielded Coffee)

A creator can share the same page in four link styles. The tip page renders whichever arrives through
the same `tipTarget`, so the fingerprint the payer checks always comes from the address it pays.

| Style | Link | Stored on a server | Works on the IPFS copy |
| --- | --- | --- | --- |
| Full (default) | `/coffee#<payload v1>` | no | yes |
| Compact | `/coffee#<payload v2>`, about a third shorter | no | yes |
| ENS name | `/coffee/<name>.eth` | no; the address comes from the name's ENS record, read through Gnoma's API | only while Gnoma's API is reachable |
| Short code | `/c/<code>` | yes, on Gnoma's server, which decides what the code opens | no |

### Full link (payload version 1)

```
https://<host>/coffee#<payload>          (English)
https://<host>/zh/coffee#<payload>       (zh, ko, vi)
https://<ipfs-host>/#/coffee#<payload>   (hash-routed IPFS build)

payload = base64url( utf8( JSON {"v":1,"t":<Pay Address>,"n":<name>,"k":<token>,"a":[<amount>…],"m":<note>?} ) )
```

| Field | Rule |
| --- | --- |
| `t` | a valid Pay Address |
| `n` | plain text, 1 to 40 characters, no control or bidi characters |
| `k` | a token id |
| `a` | 1 to 4 amounts |
| `m` | optional, plain text, up to 140 characters |

A payload over 1,500 characters, an unknown version, or any field that fails its rule makes the
page refuse to render a pay button. Punctuation a chat app glues to the end of a link is dropped.

### Compact link (payload version 2)

Same place in the link (`/coffee#<payload>`), same field rules, about two thirds of the length: the
Pay Address travels as its 135 raw bytes instead of 185 base58 characters inside JSON.
`encodeCoffeePageCompact` writes it; `decodeCoffeePage` reads both versions (a first byte of `0x02`
is version 2; anything else is read as version 1 JSON), so every version 1 link keeps working.

```
payload = base64url( bytes ), no padding

offset 0          0x02                 version
offset 1..135     135 bytes            the Pay Address (four public keys and their CRC-32), so a
                                       changed or cut link fails the CRC like a mistyped address
then, in order, each a length and that many bytes:
                  token id             ASCII, e.g. bsc:usdt
                  1 byte: n (1..4)     how many amounts follow   (a count byte, not a length)
                  n x amount           ASCII decimal, e.g. 2.5
                  name                 UTF-8
                  note                 UTF-8; length 0 means no note
end               nothing may follow
```

Each length is an unsigned LEB128 varint: one byte below 128, two bytes up to 16,383; a third byte
is refused. After reading, the page goes through the same `checkCoffeePage` as version 1 (address
CRC, token form, amounts, text rules). Text that `checkCoffeePage` would trim is refused rather than
"repaired", as are a short read, invalid UTF-8 and bytes left over. Gnoma's worked example is 271
characters as version 2 against 392 as version 1.

### ENS name link

```
https://exploreanoma.com/coffee/<name>.eth[?a=<amounts>]
https://exploreanoma.com/zh/coffee/<name>.eth          (zh, ko, vi)
https://gnoma.eth.limo/#/coffee/<name>.eth             (IPFS copy: needs Gnoma's API reachable)
```

The page asks `GET https://exploreanoma.com/api/v2/coffee/ens/<name>.eth` for the name's `anomapay`
ENS text record. The answer is `{"name", "address", "head", "tail"}`: the Pay Address and its
fingerprint, nothing else. Gnoma reads the record through the ENS Universal Resolver on two
independent public Ethereum nodes, which must agree, and checks it as a Pay Address (base58, 135
bytes, CRC-32). Errors: 400 `invalid_name`; 404 `no_record` or `not_pay_address`; 503 when ENS could
not be reached. A found record is cached up to 10 minutes, so a change can take that long to show.

The page built from the answer:

| Field | Value |
| --- | --- |
| name | the ENS name itself, so the name may be at most 40 characters, `.eth` included |
| token | `bsc:usdt` (USDT on BNB Chain) |
| amounts | 1, 3 and 5, or `?a=2,5` (one to four valid amounts, comma-separated) |
| note | none |

Nothing else is read from the query (apart from the wallet-pay beta switch). The builder only hands
out an ENS link after checking that the name's record is the Pay Address the creator pasted.

### Short code

```
https://exploreanoma.com/c/<code>            code: 6 to 8 characters, [0-9A-Za-z]
```

`GET /c/<code>` answers 302 to `/coffee#<payload>` (the payload as version 2, under the language
prefix it was made in), or a small 404 page. A code is made with:

```
POST https://exploreanoma.com/api/v2/coffee/short
{"payload": "<the part after /coffee#, version 1 or 2>", "lang": "en" | "zh" | "ko" | "vi"}

201 {"code", "path"}   new        200 {"code", "path"}   already stored
400 invalid_page | invalid_lang   409 collision         429 more than 3 a minute from this address
503 daily_limit (300 new codes a day across everyone) | temporarily_unavailable
507 full
```

Only a payload `decodeCoffeePage` accepts is stored. It is re-encoded as version 2 and coded from
a SHA-256 of the language and the payload, so the same page always gets the same code. Codes never
expire. The server decides what a code opens, so the payer compares the fingerprint with the one the
creator posted. Short codes do not exist on the IPFS copy. Reference code: `integrations/link-api`.

## Button for other sites

`/embed/coffee?…` renders a button that links to a tip page. Its look is in the query
(`layout, size, label, text, icon, align, radius, note, via, accent, bg, theme, lang`), and the tip
page in its fragment. `src/lib/widgets.ts` writes the iframe, HTML-link and Markdown snippets; the
iframe reports its height with a `postMessage` so the host page can size it.
