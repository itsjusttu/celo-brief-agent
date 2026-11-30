// Local dev server: npm run build && npm run dev  (needs the Upstash vars in .env)
// On Vercel the CDN serves public/; locally serveStatic stands in for it.
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cfg } from "./lib/config.js";
import { createApp } from "./service.js";

const port = Number(process.env.PORT || cfg.web.port);
const app = new Hono();
app.use("/app.js*", serveStatic({ root: "./public" }));
app.use("/landing.js", serveStatic({ root: "./public" }));
app.use("/fonts/*", serveStatic({ root: "./public" }));
app.use("/logo.png", serveStatic({ root: "./public" }));
app.route("/", createApp());
serve({ fetch: app.fetch, port });
console.log(`dev on http://localhost:${port}  public ${cfg.publicUrl()}`);
