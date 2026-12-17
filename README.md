# Dualview web

A local web app for reading one Stellar transaction: its operations and contract calls, the
authorization it carries, who gained and lost which asset, and the raw XDR. It runs on your
machine and talks only to the Stellar RPC server you choose.

[![CI](https://github.com/Dualview667/dualview-web/actions/workflows/ci.yml/badge.svg)](https://github.com/Dualview667/dualview-web/actions/workflows/ci.yml)

The decoding is done by [`@dualview/core`](https://github.com/Dualview667/dualview-library), which
is vendored into this repository.

## Quick start

Needs Node.js 22.12 or later. The package is not on npm yet, so run it from a checkout:

```sh
git clone https://github.com/Dualview667/dualview-web.git
cd dualview-web
npm ci
npm run build
node bin/dualview.mjs
```

It prints a local address such as `http://127.0.0.1:4173` and opens it. The page starts with a
sample, a contract-to-contract call recorded on testnet. Then:

* **Transaction hash**: enter a hash and an RPC URL. The testnet RPC is filled in for you.
* **Raw XDR**: paste a base64 envelope, or a JSON object with `envelopeXdr`, `resultXdr` and
  `resultMetaXdr`. Nothing leaves your browser in this mode.

Open a transaction directly from the shell:

```sh
node bin/dualview.mjs <hash> --network testnet
node bin/dualview.mjs <hash> --network mainnet --rpc-url https://your-mainnet-rpc
```

## Views

| View | Shows |
|---|---|
| Timeline | Classic operations and contract calls in order, with arguments, return values, nested calls and events |
| Authorization | Each authorization entry, who it belongs to, whether it is signed, and the invocation tree it covers |
| Balances | Balance changes per holder and asset, with before and after when a ledger entry exists; trustline changes |
| Raw XDR | The envelope, result and metadata as base64 |

The header shows the ledger, the charged fee and the result. Warnings explain unusual shapes,
such as a contract holding an asset or a trustline created by a contract call.

## Command line

| Option | Default | Meaning |
|---|---|---|
| `[hash]` | none | Transaction to open |
| `--network testnet\|mainnet` | `testnet` | Network of the transaction |
| `--rpc-url <url>` | `DUALVIEW_RPC_URL`, else public testnet | RPC to query. Mainnet needs one |
| `--port <n>` | `4173` | Local port; `0` picks a free one |
| `--no-open` | off | Do not open the browser |

The RPC URL is served to the page by the local server and is not put in the page address.

## Configuration

| Variable | Meaning |
|---|---|
| `DUALVIEW_RPC_URL` | Default for `--rpc-url` |

## Development

```sh
npm run dev           # Vite dev server on 127.0.0.1
npm run lint
npm run typecheck
npm run check:vendor  # the vendored decoder matches its manifest
npm test
npm run build
```

`vendor/dualview-core` is a copy of the decoder, so the app builds from this repository alone. To
update it, change the library first, then run `npm run sync:core -- ../dualview-library`. The
manifest records a hash of every vendored file, and CI fails when they drift.

## What is verified

* Unit and render tests for the local server (path traversal, host check, methods), the command
  line, and each view, using the bundled sample.
* A production build, `npm pack`, and installing the tarball to run `dualview --help`.
* A manual check in a browser of the sample, a hash lookup against the public testnet RPC, the
  authorization and balance views, the empty XDR error, and a 375 px wide layout.
* Mainnet lookups work the same way and have not been exercised against a mainnet RPC.

## Current limitations

* Not published to npm, so `npx dualview` does not work yet.
* The RPC server must allow requests from the page, and must still keep the transaction.
* Nested calls need diagnostic events from the RPC server.
* There is no state diff view, graph view of authorization, or HTML export yet. See the
  [open issues](docs/wave-issues.md).
* Signatures are reported, not verified.

## Security

The server listens on `127.0.0.1` only, answers only loopback host names, serves static files
and does not accept writes. The app never asks for a key. See [SECURITY.md](SECURITY.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/wave-issues.md](docs/wave-issues.md).

## Maintainer

[@Dualview667](https://github.com/Dualview667)

## Contributors

[![Contributors](https://contrib.rocks/image?repo=Dualview667/dualview-web)](https://github.com/Dualview667/dualview-web/graphs/contributors)

## License

[Apache-2.0](LICENSE)
