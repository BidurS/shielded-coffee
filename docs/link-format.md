# Link formats

Everything here is implemented in `shared/anomapay.ts` and pinned by `tests/anomapay.test.ts` and
`tests/coffee.test.ts`. The AnomaPay formats follow the published SDK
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

## Button for other sites

`/embed/coffee?…` renders a button that links to a tip page. Its look is in the query
(`layout, size, label, text, icon, align, radius, note, via, accent, bg, theme, lang`), and the tip
page in its fragment. `src/lib/widgets.ts` writes the iframe, HTML-link and Markdown snippets; the
iframe reports its height with a `postMessage` so the host page can size it.
