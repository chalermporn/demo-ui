# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A framework-free, backend-free click-through prototype of a "Return & Refund" dashboard: plain `index.html` + `css/styles.css` + TypeScript compiled to ES modules in `dist/`. No bundler, no runtime dependencies. All state lives in memory in `src/data.ts` and resets on reload.

## Commands

```bash
npm install
npm run build     # tsc: src/*.ts -> dist/*.js  (index.html loads dist/main.js)
npm run watch     # tsc --watch
npm test          # esbuild-bundles src/main.ts -> test/bundle.js, then runs test/smoke.mjs under jsdom
npx serve .       # or just open index.html
```

There is no lint step and no test framework — `test/smoke.mjs` is a single hand-written jsdom script with an inline `assert()` helper. To run a "single test", comment out or early-`return` past the numbered steps in `run()`; the steps are sequential and stateful (step 9 depends on the approve in step 8), so you cannot reorder them freely.

**`dist/` is committed and is what the page actually loads.** `npm test` bundles from `src/` with esbuild and never touches `dist/`, so tests can pass green while the browser still runs stale code. Always `npm run build` after editing `src/`.

## Architecture

Three source files, one global scope. `src/main.ts` (~1100 lines) is intentionally a single top-level script: it imports the mock data, defines every render/modal function, and attaches all event listeners at module load. There is no component model, no framework, no exported API from `main.ts` — the last line is a bare `renderTable()`.

- `src/types.ts` — domain types. `ReturnRequest` is the single record type everything renders from.
- `src/data.ts` — `returns: ReturnRequest[]` plus `findIndexById()`. Mutated in place by the approve/reject/refund flows; the UI then calls `renderTable()` to re-render.
- `src/main.ts` — everything else, organized by `// ---` banner comments (overlay stack → toast → badges → table → row menu → return details → reject → compose/AI → file library → refund → filters → init).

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
- Elements are wired by `id` looked up with the `$()` helper, and the smoke test asserts against those same ids (`#rdApprove`, `#cmConfirm`, `#flSave`, `#rfConfirm`, `#shippingStatusChip`, …) plus class hooks (`.rd-modal`, `.cm-modal`, `.fl-modal`, `.rf-panel`, `.modal-host.host-active`). Renaming an id or modal class breaks the test — update `test/smoke.mjs` in the same change.
- All colors, radii, and shadows are CSS custom properties in the `:root` token block at the top of `css/styles.css`. Add tokens there rather than hard-coding hex values.
- Async feels (skeleton loading, AI "Generate" spinner) are deliberate `setTimeout` fakes, not real I/O.
