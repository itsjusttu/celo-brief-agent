// public/app.js is committed: Vercel's Hono preset serves public/ from the repo, not files the
// build step writes. This fails when the committed bundle is stale — run `npm run build` and commit.
//   npm run check:bundle
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const r = await build({
  entryPoints: ["src/web/client/main.ts"],
  bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true, legalComments: "none",
  write: false, outfile: "public/app.js", logLevel: "silent",
});
const fresh = r.outputFiles[0].text;
const committed = readFileSync("public/app.js", "utf8");
if (fresh !== committed) {
  console.error("❌ public/app.js is stale: run `npm run build` and commit it");
  process.exit(1);
}
console.log("✅ public/app.js matches src/web/client/main.ts");
