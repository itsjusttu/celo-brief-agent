// Server-rendered pages, in English (see text.ts for how they stay safe to machine-translate).
// The landing page is in landing/; the app and checkout bodies are filled by /app.js.
import { Hono, type Context } from "hono";
import { cfg } from "../lib/config.js";
import { CSS } from "./theme.js";
import { esc } from "./text.js";
import { ICON, skeleton } from "./parts.js";
import { solidSvg } from "./landing/solid.js";
import { landingPage } from "./landing/page.js";

const ABOUT =
  "Merchants bill weekly or monthly in USDT on Celo. An agent collects each payment from the subscriber's own wallet, under a cap the chain enforces. Cancel in one transaction.";

export type PageCfg = {
  /** Canonical public origin of the landing page (https://recurra.pro). */
  publicUrl: string;
  /** Origin of the app and checkout (https://app.recurra.pro). Shared links use it, whatever host served the page. */
  appUrl: string;
  /** WebAuthn rpId for passkeys on the recurra.pro hosts ("" = the browser's default, the page hostname). */
  passkeyRpId: string;
  appCodes: string[];
  usdt: string;
  billing: string;
  rpc: string;
  agentId: string;
  botUsername: string;
};

function pageCfg(): PageCfg {
  return { publicUrl: cfg.publicUrl(), appUrl: cfg.appUrl(), passkeyRpId: cfg.passkeyRpId(), appCodes: cfg.appCodes(), usdt: cfg.usdt, billing: cfg.billing, rpc: cfg.rpc, agentId: cfg.agentId, botUsername: cfg.telegram.botUsername };
}

function shell(page: string, title: string, body: string, canonical: string, extraHead = ""): string {
  const json = JSON.stringify(pageCfg()).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#F1F6EC">
<title translate="no">${esc(title)}</title>
<meta name="description" content="${esc(ABOUT)}">
<link rel="icon" href="/logo.png">
<link rel="preload" href="/fonts/bricolage-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="canonical" href="${esc(canonical)}">
${extraHead}
<style>${CSS}</style>
</head>
<body data-page="${page}">
${body}
<script id="cfg" type="application/json">${json}</script>
<script type="module" src="/app.js"></script>
</body>
</html>`;
}

/** Where "Launch app" and checkout links go: the app host when there is one. */
const appHref = (path: string) => `${cfg.appUrl()}${path}`;

/** Brand, and the wallet on this device (filled in by the browser: address, balances, copy). */
const topBar = () => `
<header class="top">
  <a class="brand" translate="no" href="${esc(cfg.publicUrl())}/"><img src="/logo.png" alt="" width="32" height="32"><span>Recurra</span></a>
  <div class="me" id="me"></div>
</header>`;

function appPage(): string {
  const tab = (id: keyof typeof ICON, label: string) => `<a href="#${id}" data-tab="${id}">${ICON[id]}<span>${label}</span></a>`;
  // One menu: a sidebar on wide screens, a tab bar at the bottom on phones.
  return shell("app", "Recurra app", `
${topBar()}
<div class="shell">
  <nav class="side" aria-label="App">
    ${tab("dashboard", "Dashboard")}${tab("plans", "Plans")}${tab("subscriptions", "Subscriptions")}${tab("profile", "Profile")}${tab("help", "Help")}
  </nav>
  <main class="page" id="view">${skeleton("app")}</main>
</div>
<template id="art">${solidSvg("lock")}</template>`, appHref("/"));
}

function checkoutPage(planId: number): string {
  return shell("checkout", "Recurra checkout", `
${topBar()}
<main class="co" id="view" data-plan="${planId}">${skeleton("checkout")}</main>`, appHref(`/s/${planId}`));
}

/**
 * Which site a request is for, from its host:
 *   "landing": PUBLIC_URL's host (and its www.): the landing page; app paths move to the app host
 *   "app":     APP_URL's host: the app at "/", checkout at /s/:id
 *   "any":     anything else (the original *.vercel.app host, local dev): every page, as before,
 *               so passkeys created there keep working there
 */
function site(c: Context): "landing" | "app" | "any" {
  const pub = new URL(cfg.publicUrl()).host.toLowerCase();
  const app = new URL(cfg.appUrl()).host.toLowerCase();
  if (pub === app) return "any";
  const host = (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "").toLowerCase();
  if (host === app) return "app";
  if (host === pub || host === `www.${pub}`) return "landing";
  return "any";
}

export function createPagesApp() {
  const app = new Hono();
  app.get("/", (c) => c.html(site(c) === "app" ? appPage() : landingPage()));
  app.get("/app", (c) => (site(c) === "landing" ? c.redirect(appHref("/"), 308) : c.html(appPage())));
  app.get("/s/:planId", (c) => {
    const id = Number(c.req.param("planId"));
    if (!Number.isInteger(id) || id < 0) return c.notFound();
    if (site(c) === "landing") return c.redirect(appHref(`/s/${id}`), 308);
    return c.html(checkoutPage(id));
  });
  return app;
}
