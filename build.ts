/**
 * Build: transpile every src/*.ts to dist/*.js, one file in, one file out.
 *
 * Deliberately NOT a bundle — index.html loads dist/main.js as a plain ES
 * module and the browser follows the `./data.js` imports itself, which is the
 * whole no-bundler premise of this prototype. Bun's transpiler only strips the
 * types and leaves the import specifiers exactly as written.
 *
 *   bun run build          one-shot
 *   bun run watch          rebuild on save
 */
import { watch } from "node:fs";

const SRC = "src";
const OUT = "dist";

// trimUnusedImports is load-bearing: without it the type-only
// `import { ReturnRequest } from "./types.js"` survives into dist/main.js and
// the browser throws "does not provide an export named 'ReturnRequest'",
// because types.js transpiles to an empty module.
const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser", trimUnusedImports: true });

async function buildAll(): Promise<number> {
  const started = performance.now();
  const files = [...new Bun.Glob("*.ts").scanSync(SRC)];

  const written = await Promise.all(
    files.map(async (file) => {
      const source = await Bun.file(`${SRC}/${file}`).text();
      const js = await transpiler.transform(source);
      // types.ts is declarations only and transpiles to nothing — emitting an
      // empty dist/types.js would just be a file nobody imports.
      if (!js.trim()) return 0;
      await Bun.write(`${OUT}/${file.replace(/\.ts$/, ".js")}`, js);
      return 1;
    })
  );

  const count = written.reduce<number>((a, b) => a + b, 0);
  console.log(`built ${count} file(s) -> ${OUT}/ in ${(performance.now() - started).toFixed(1)}ms`);
  return count;
}

await buildAll();

if (process.argv.includes("--watch")) {
  console.log(`watching ${SRC}/ …`);
  let queued: ReturnType<typeof setTimeout> | undefined;
  watch(SRC, { recursive: true }, (_event, filename) => {
    if (!filename?.endsWith(".ts")) return;
    // Editors fire several events per save; collapse them into one rebuild.
    clearTimeout(queued);
    queued = setTimeout(() => void buildAll().catch(console.error), 40);
  });
}
