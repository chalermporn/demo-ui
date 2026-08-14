# Fikri Store — Return & Refund UI (clone)

A static, framework-free HTML / CSS / TypeScript clone of the "Return & Refund"
dashboard shown in the reference video. It's a **click-through prototype**:
nothing auto-plays — every screen only appears because a real person clicked
something, exactly like the finished product should behave.

## What's included

- **Returns table** — sortable-looking columns, live search, status tabs
  (All / Pending Approval / Approved / Rejected), and a working **Shipping
  Status** filter (multi-select checkbox dropdown that live-filters the table).
- **Right-slide modal stack** — every modal (Return Details, Approve, Reject,
  File Library, Refund Details) slides in from the right edge of the screen.
  Opening a second modal on top of another doesn't replace it — the previous
  one shrinks to a "peeking" sliver behind it (partially visible, dimmed),
  and **clicking that peek brings it back to the front**, exactly like a
  real modal-stack UI. Closing slides the panel back out to the right.
- **Return Details** — loads with a skeleton placeholder first (header/footer
  render immediately, body content "loads in" ~400ms later), then shows
  product info, return reason, return-proof thumbnails (click to open a
  lightbox), order details, customer details, notes, and a comment timeline.
  Prev/Next arrows step through requests (with the same brief skeleton).
- **Approve Return Request modal** — an email composer with a working
  **"Ask AI"** panel (pick a tone/template, type a prompt, hit *Generate* —
  shows a spinner, then fills the message with merge-tag chips like
  `Customer_name`), plus a **Preview Email** view and a **File Library**
  modal (attach mock files) — both open as further stacked panels.
- **Reject modal** — capture a rejection reason.
- **Refund Details panel** — reachable from each row's "⋯" menu; pick
  Full / Partial / No Refund, leave a message, confirm.
- Success toasts, and the table updates in place after every action.

## Running it

Powered by [Bun](https://bun.sh) — package manager, build tool and test runner
in one. No build step is required to just *view* it: `dist/main.js` is already
compiled and committed.

```bash
bun install
bun run serve       # http://localhost:3000
```

Serving matters: `index.html` loads `dist/main.js` as an ES module, and browsers
block module scripts over `file://`, so opening the file directly shows an empty
table.

If you want to edit the TypeScript source in `src/` and rebuild:

```bash
bun run build       # transpiles src/*.ts -> dist/*.js
bun run watch       # or: rebuild on every save
bun run typecheck   # tsc --noEmit (Bun itself does not typecheck)
```

## Project structure

```text
index.html           Page shell (sidebar, topbar, table) — modals are injected by JS
css/styles.css       All styling (design tokens at the top of the file)
src/types.ts         Shared TypeScript types
src/data.ts          Mock return-request data (based on the reference video)
src/main.ts          All interactivity: rendering, modals, panels, state
dist/                Transpiled JS (what index.html actually loads)
build.ts             Bun transpile step (src/*.ts -> dist/*.js), with --watch
serve.ts             Zero-dependency static server (Bun.serve)
test/smoke.test.ts   happy-dom smoke test exercising the main flows
```

## Notes / scope

This is the "basic version" requested — a faithful static/interactive clone
of the layout and flows seen in the clip, without a backend. All data lives
in `src/data.ts` and updates only live in memory (refresh the page to reset).
Swap in real data/API calls in `src/main.ts` when you're ready to wire it up.

To re-run the smoke test (requires devDependencies):

```bash
bun install
bun test
```

The test imports `src/main.ts` straight into a happy-dom document, so it always
exercises the current source. Its 14 steps are sequential and share state — they
must run in order.
