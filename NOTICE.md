# Third-party notices

Shielded Coffee is MIT-licensed (see [LICENSE](LICENSE)). It depends on the packages below, which
keep their own licences. Nothing from them is copied into this repository; they are installed by
`npm ci` and bundled into `dist/` by `npm run build`. The full, exact list is `package-lock.json`.

## Shipped in the built site

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| @anomaorg/anoma-app-sdk | 2.0.1 | Apache-2.0 | wallet pay (beta): resources, keys, AnomaPay's API types |
| @anomaorg/arm-bindings | 2.0.0 | Apache-2.0 | WebAssembly used by the SDK (loaded only when wallet pay is used) |
| crc-32 | 1.2.2 | Apache-2.0 | dependency of the SDK |
| uniffi-bindgen-react-native, @ubjs/core | 0.31.0-5 | MPL-2.0 | dependencies of arm-bindings (unmodified) |
| viem | 2.x | MIT | EVM wallet connection and Permit2 typed data (wallet pay) |
| react, react-dom | 19.x | MIT | UI |
| react-router-dom | 7.x | MIT | routing |
| lucide-react | 0.563.0 | ISC | icons |
| qrcode-generator | 2.0.4 | MIT | QR codes |
| clsx | 2.1.1 | MIT | class names |
| Other transitive packages | | MIT | see `package-lock.json` |

Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0. MPL-2.0: https://mozilla.org/MPL/2.0/
(the MPL-licensed files are used unmodified; their source is the published npm package).

## Fonts

IBM Plex Sans and IBM Plex Mono, SIL Open Font License 1.1 (https://openfontlicense.org), installed
from the @fontsource-variable/ibm-plex-sans and @fontsource/ibm-plex-mono packages and served from
the site itself (src/fonts.css): no request goes to a font host.

## Names

AnomaPay, Anoma, BNB Chain, Telegram and other names are their owners' marks, used only to say what
this project works with. Shielded Coffee is independent and not affiliated with or endorsed by them.

## Development only

TypeScript (Apache-2.0), Vite, Vitest, ESLint, Tailwind CSS and their plugins (MIT) are build and
test tools; they are not shipped.
