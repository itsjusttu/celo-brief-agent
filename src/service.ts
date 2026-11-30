// The whole service as one Hono app. It runs as Vercel Functions (src/index.ts) or locally (src/dev.ts).
// (Not named src/app.ts: Vercel would try it as the zero-config entry.)
//   /                               landing page
//   /app                            the app (dashboard, plans, subscriptions, profile, help)
//   /s/:planId                      public checkout for a plan
//   /api/...                        JSON API (src/routes/api.ts)
//   /.well-known/agent-card.json    ERC-8004 agent card (agentId 10173)
//   /api/cron/daily, /api/cron/status   daily charging run (Vercel Cron, CRON_SECRET)
//   /api/telegram                   Telegram webhook (TELEGRAM_WEBHOOK_SECRET)
// Static files (public/: app.js, logo.png) are served by the Vercel CDN.
import { Hono } from "hono";
import { createApiApp } from "./routes/api.js";
import { createAgentCardApp } from "./routes/agentCard.js";
import { createCronApp } from "./routes/cron.js";
import { createTelegramApp } from "./routes/telegram.js";
import { createPagesApp } from "./web/pages.js";

export function createApp() {
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true }));
  app.route("/", createCronApp());
  app.route("/", createTelegramApp());
  app.route("/", createApiApp());
  app.route("/", createAgentCardApp());
  app.route("/", createPagesApp());
  app.onError((e, c) => {
    console.error("unhandled", e);
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
