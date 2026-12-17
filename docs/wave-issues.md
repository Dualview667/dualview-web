# Wave issues

Open tasks, each sized for one Wave. `scripts/create-issues.sh` turns every `##` section into a
GitHub issue. The test command for all of them is
`npm run lint && npm run typecheck && npm test && npm run build`.

## feat: draw the authorization tree as a graph

- Complexity: High (200)
- Type: feature

### Summary

The Authorization view lists invocations as an indented tree. Draw each entry as a graph with
the signer at the root, and link every authorized invocation to the matching call in the
timeline (same contract, function and arguments). Affected files: `src/views.tsx`, new
`src/auth-graph.tsx`, `src/style.css`.

### Acceptance Criteria

- [ ] The sample shows the signer, `relay` and the nested `transfer` as connected nodes.
- [ ] Selecting a node highlights the matching call, and calls without authorization are distinguishable.
- [ ] The graph is usable with a keyboard and at 375 px width.
- [ ] A render test covers the sample.

### Tech Stack

React, TypeScript, SVG, vitest

## feat: add a state changes view

- Complexity: Medium (150)
- Type: feature

### Summary

The model lists every ledger entry change in `state`, and the app does not show it yet. Add a
view grouped by contract or account with the entry type, durability, and before and after
values. Affected files: `src/views.tsx`, `src/format.ts`.

### Acceptance Criteria

- [ ] Created, updated, removed and restored entries are labelled.
- [ ] Changed fields are highlighted, and `ttl` changes show the old and new live-until ledger.
- [ ] A render test covers the sample.

### Tech Stack

React, TypeScript, vitest

## feat: export a self-contained HTML report

- Complexity: Medium (150)
- Type: feature

### Summary

Add a button that downloads one HTML file with the decoded transaction, its warnings and raw
XDR, readable offline with no scripts from the network. Affected files: `src/main.tsx`, new
`src/report.tsx`.

### Acceptance Criteria

- [ ] The file opens from disk and shows every view of the current transaction.
- [ ] Values from the transaction are escaped; a test feeds a string containing markup.
- [ ] The RPC URL is not written into the report.

### Tech Stack

React (`renderToStaticMarkup`), TypeScript, vitest

## feat: open saved transactions by file

- Complexity: Medium (150)
- Type: feature

### Summary

Saved `getTransaction` results have to be pasted into the Raw XDR box. Accept a JSON file by
picker and drag and drop, including a full JSON-RPC response with a `result` object, and add
a `--file` option to the command line. Affected files: `src/main.tsx`, `bin/dualview.mjs`.

### Acceptance Criteria

- [ ] Both a bare XDR object and a JSON-RPC response load.
- [ ] Invalid files show an error and keep the page usable.
- [ ] `dualview --file <path>` opens the file, with a server test.

### Tech Stack

React, Node.js, TypeScript, vitest

## test: add browser tests for loading and switching views

- Complexity: Medium (150)
- Type: test

### Summary

Tests render the views to static markup and exercise the local server. Loading, form
validation and view switching run only by hand. Add browser tests against the built app.
Affected files: new `test/e2e/`, `package.json`, `.github/workflows/ci.yml`.

### Acceptance Criteria

- [ ] Tests start `bin/dualview.mjs`, load the sample and open each view without network access.
- [ ] An invalid hash shows its error message.
- [ ] CI runs them in a separate job.

### Tech Stack

Playwright, TypeScript, GitHub Actions

## feat: add copy buttons for addresses and XDR

- Complexity: Trivial (100)
- Type: feature

### Summary

Addresses are shortened on screen and the full value is only in a tooltip. Add a copy button
to addresses, the transaction hash and each raw XDR block. Affected files: `src/views.tsx`,
`src/main.tsx`.

### Acceptance Criteria

- [ ] The full value is copied, with a visible and screen-reader announced confirmation.
- [ ] Buttons are reachable by keyboard.

### Tech Stack

React, TypeScript

## feat: add a light theme

- Complexity: Trivial (100)
- Type: feature

### Summary

The app has one dark theme. Add a light theme that follows `prefers-color-scheme`. Affected
files: `src/style.css`, `index.html`.

### Acceptance Criteria

- [ ] All views are readable in both schemes, with WCAG AA text contrast.
- [ ] Colors are defined as CSS custom properties.

### Tech Stack

CSS

## feat: support arrow keys in the view switcher

- Complexity: Trivial (100)
- Type: feature

### Summary

The view buttons are reached one by one with the Tab key. Apply the WAI-ARIA tabs pattern
with arrow, Home and End keys. Affected file: `src/main.tsx`.

### Acceptance Criteria

- [ ] Roles `tablist`, `tab` and `tabpanel` are set with `aria-selected` and `aria-controls`.
- [ ] Arrow keys move between views and focus stays visible.

### Tech Stack

React, TypeScript
