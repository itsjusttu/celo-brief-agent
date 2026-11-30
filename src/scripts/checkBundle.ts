// public/*.js are committed: Vercel's Hono preset serves public/ from the repo, not files the
// build step writes. This fails when a committed bundle is stale — run `npm run build` and commit.
//   npm run check:bundle
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const BUNDLES = [
  { entry: "src/web/client/main.ts", out: "public/app.js" }, // app + checkout (Altana SDK)
  { entry: "src/web/landing/client.ts", out: "public/landing.js" }, // landing page only, a few KB
];

for (const { entry, out } of BUNDLES) {
  const r = await build({
    entryPoints: [entry],
    bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true, legalComments: "none",
    write: false, outfile: out, logLevel: "silent",
  });
  if (r.outputFiles[0].text !== readFileSync(out, "utf8")) {
    console.error(`❌ ${out} is stale: run \`npm run build\` and commit it`);
    process.exit(1);
  }
  console.log(`✅ ${out} matches ${entry}`);
}
