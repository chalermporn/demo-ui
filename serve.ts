/**
 * Static file server for the prototype — `bun run serve`.
 *
 * index.html loads dist/main.js as an ES module, and browsers refuse module
 * scripts over file://, so the page needs to be served over http to work.
 * No dependency needed: Bun.serve + Bun.file covers it.
 */
const port = Number(process.env.PORT ?? 3000);
const root = new URL(".", import.meta.url);

Bun.serve({
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");

    // Keep requests inside the project directory.
    const target = new URL(rel, root);
    if (!target.href.startsWith(root.href)) return new Response("Forbidden", { status: 403 });

    const file = Bun.file(target);
    return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
  },
});

console.log(`serving on http://localhost:${port}`);
