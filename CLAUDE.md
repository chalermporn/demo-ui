# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A framework-free, backend-free click-through prototype of a "Return & Refund" dashboard: plain `index.html` + `css/styles.css` + TypeScript compiled to ES modules in `dist/`. No bundler, no runtime dependencies. All state lives in memory in `src/data.ts` and resets on reload.

### The build is deliberately not a bundle

`build.ts` runs each `src/*.ts` through `Bun.Transpiler` one-file-in-one-file-out, so `dist/main.js` keeps its literal `import { returns } from "./data.js"` and the browser resolves it — that is the no-bundler premise. Two details there are load-bearing:

- `trimUnusedImports: true` — without it the type-only `import { ReturnRequest } from "./types.js"` survives into the output and the browser throws *"does not provide an export named 'ReturnRequest'"*, because `types.ts` transpiles to nothing.
- Files that transpile to empty output are skipped, which is why there is no `dist/types.js`.

Bun does not typecheck. `bun run typecheck` (tsc) is the only thing that will catch a type error, so run it before calling a change done.

## Commands

This is a **Bun** project — Bun is the package manager, the build tool, and the test runner. There is no npm/node step anywhere.

```bash
bun install
bun run build      # build.ts: transpiles src/*.ts -> dist/*.js (index.html loads dist/main.js)
bun run watch      # same, rebuilding on save
bun test           # test/smoke.test.ts under happy-dom
bun run typecheck  # tsc --noEmit — the ONLY thing tsc still does here
bun run serve      # Bun.serve static server on :3000 (PORT= to change)
```

`index.html` loads `dist/main.js` as an ES module, and browsers block module scripts over `file://` — **opening index.html directly gives you a blank table**. Use `bun run serve`.

There is no lint step. `bun test` runs 14 ordered `test()` blocks in one file; they are **sequential and stateful** (step 9 asserts the approve done in step 8), so filtering to one with `bun test -t "..."` will usually fail — that is expected, not a broken test.

**`dist/` is committed and is what the page actually loads.** `bun test` imports `src/` directly and never touches `dist/`, so tests can pass green while the browser still runs stale code. Always `bun run build` after editing `src/`.

## Architecture

Three source files, one global scope. `src/main.ts` (~1100 lines) is intentionally a single top-level script: it imports the mock data, defines every render/modal function, and attaches all event listeners at module load. There is no component model, no framework, no exported API from `main.ts` — the last line is a bare `renderTable()`.

- `src/types.ts` — domain types. `ReturnRequest` is the single record type everything renders from.
- `src/data.ts` — `returns: ReturnRequest[]` plus `findIndexById()`. Mutated in place by the approve/reject/refund flows; the UI then calls `renderTable()` to re-render.
- `src/main.ts` — everything else, organized by `// ---` banner comments (overlay stack → toast → badges → table → row menu → return details → reject → compose/AI → file library → refund → filters → init).

Supporting files at the root: `build.ts` (transpile + `--watch`), `serve.ts` (static server), `test/smoke.test.ts`.

### How the test drives the app

`test/smoke.test.ts` registers happy-dom globals, injects `index.html`'s markup (minus its `<script>`), then `await import`s `src/main.ts` — Bun runs the TypeScript directly, so the test exercises the exact source you edit with no build artifact in between. Because `main.ts` wires everything at module load, that import *is* the app starting up.

### The overlay stack (the one non-obvious subsystem)

Every modal is pushed onto a single `stack: StackEntry[]` (index 0 = active/front) via `pushPanel(size, {enableStack})`, which returns the `.modal-panel` element for the caller to fill. Positioning is entirely JS-driven in `layoutStack()`: the active host is pinned near the right edge, up to two inactive hosts peek as `PEEK_WIDTH`-wide slivers behind it with stepped opacity, anything deeper gets `host-hidden`. Clicking a peeking host calls `activateEntry()` to bring it back to front rather than opening a duplicate.

Two details are load-bearing and easy to break:

- `pushPanel` sets an off-screen `right` then forces `void host.offsetWidth` before `layoutStack()`. Without that reflow the two style writes coalesce and the slide-in animation never runs.
- The host click listener is registered in the **capture** phase, because a click that opens a nested panel would otherwise reorder the stack after the new push.

`closeEntry()` waits 200ms for the exit transition before removing the node — smoke-test assertions after a close must `await wait(260)` or similar.

Modal panels are appended to a deck inside `#overlayRoot`; the lightbox (`pushLightbox`) is a separate simpler centered overlay that does not participate in the stack.

### Table filtering

`renderTable()` re-renders `#tableBody` from scratch, filtered by three independent predicates that must all pass: `matchesTab()` (status tab), `matchesStatusFilter()` (the multi-select Shipping Status checkbox dropdown, backed by `selectedStatusFilters: Set<string>`), and `matchesQuery()` (search box). Adding a filter means adding a predicate and calling `renderTable()`.

### Conventions

- DOM is built with the local `el(tag, className, html)` helper and template strings; interpolated data goes through `escapeHtml()`.
- Elements are wired by `id` looked up with the `$()` helper, and the smoke test asserts against those same ids (`#rdApprove`, `#cmConfirm`, `#flSave`, `#rfConfirm`, `#shippingStatusChip`, …) plus class hooks (`.rd-modal`, `.cm-modal`, `.fl-modal`, `.rf-panel`, `.modal-host.host-active`). Renaming an id or modal class breaks the test — update `test/smoke.test.ts` in the same change.
- All colors, radii, and shadows are CSS custom properties in the `:root` token block at the top of `css/styles.css`. Add tokens there rather than hard-coding hex values.
- **Responsive:** breakpoints are 1180 / 980 / 720 / 480 at the bottom of `styles.css`. Overflowing rows (tabs, filter chips, the table) scroll inside their own container instead of being `display: none`d, so no control becomes unreachable on a phone. Note that `layoutStack()` writes `opacity` as an *inline* style, so any media query trying to hide a stacked panel needs `!important` to win.
- Async feels (skeleton loading, AI "Generate" spinner) are deliberate `setTimeout` fakes, not real I/O.
