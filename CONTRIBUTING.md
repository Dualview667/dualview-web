# Contributing

Open tasks are in [docs/wave-issues.md](docs/wave-issues.md), each with acceptance criteria.

## Setup

Node.js 22.12 or later:

```sh
npm ci
npm run lint && npm run typecheck && npm run check:vendor && npm test && npm run build
```

CI runs the same commands on every pull request.

## Guidelines

- Decoding lives in [dualview-library](https://github.com/Dualview667/dualview-library). Change it
  there first, then run `npm run sync:core -- ../dualview-library` here. Do not edit
  `vendor/dualview-core` by hand; `npm run check:vendor` fails if you do.
- UI changes need a render test in `test/` using the bundled sample.
- Keep views readable at 375 px width and usable with a keyboard.
- Values from a transaction are untrusted text. Render them as text, never as HTML.
- Add a line to [CHANGELOG.md](CHANGELOG.md) for user-visible changes.
- Start the pull request description with `Closes #<issue>`.
