// Server-rendered pages. Text is rendered in English from the shared dictionary and switched to
// Vietnamese in the browser (data-i18n). The app and checkout bodies are filled by /app.js.
import { Hono, type Context } from "hono";
import { cfg } from "../lib/config.js";
import { CSS } from "./theme.js";
import { t, type Key } from "./i18n.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
/** An element whose text is the dictionary entry `key` (EN on the server). */
const T = (tag: string, key: Key, attrs = "") => `<${tag} data-i18n="${key}"${attrs ? " " + attrs : ""}>${esc(t("en", key))}</${tag}>`;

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
<meta name="theme-color" content="#0F1A14">
<title>${esc(title)}</title>
<meta name="description" content="${esc(t("en", "hero.sub"))}">
<link rel="icon" href="/logo.png">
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

const topBar = (cta: boolean) => `
<header class="top"><div class="wrap">
  <a class="brand" href="${esc(cfg.publicUrl())}/"><img src="/logo.png" alt="" width="32" height="32">Recurra</a>
  <span class="sp"></span>
  <button class="lang" id="lang" type="button" aria-label="Language">VI</button>
  ${cta ? T("a", "nav.launch", `class="btn sm" href="${esc(appHref("/"))}"`) : ""}
</div></header>`;

const AGENT_TX = "0x450f8927e568ec8c3fba194403351e626f465c2b869cf9c6b228841e937fdacf";

function landing(): string {
  const scan = (a: string) => `https://celoscan.io/address/${a}`;
  return shell("landing", "Recurra — USDT subscriptions on Celo", `
${topBar(true)}
<main class="wrap">
  <section class="hero">
    <h1 data-i18n="hero.title">${esc(t("en", "hero.title"))}</h1>
    ${T("p", "hero.sub")}
    <div class="row">
      <a class="btn" href="${esc(appHref("/"))}" data-i18n="nav.launch">${esc(t("en", "nav.launch"))}</a>
      <a class="btn ghost" href="${esc(appHref("/s/1"))}" data-i18n="hero.demo">${esc(t("en", "hero.demo"))}</a>
    </div>
  </section>

  <section class="block">
    ${T("h2", "problem.title")}
    ${T("p", "problem.body", 'class="muted" style="max-width:720px"')}
  </section>

  <section class="block">
    ${T("h2", "how.title")}
    <div class="grid g3">
      ${[1, 2, 3].map((n) => `<div class="card"><span class="step-n">${n}</span>${T("h3", `how.${n}.t` as Key)}${T("p", `how.${n}.d` as Key)}</div>`).join("")}
    </div>
  </section>

  <section class="block">
    ${T("h2", "safe.title")}
    <div class="grid g4">
      ${(["cap", "merchant", "cancel", "twice"] as const).map((k, i) => `<div class="card"><span class="ico">${["◎", "→", "✕", "1×"][i]}</span>${T("h3", `safe.${k}.t` as Key)}${T("p", `safe.${k}.d` as Key)}</div>`).join("")}
    </div>
  </section>

  <section class="block proof">
    ${T("h2", "proof.title")}
    <div class="card"><dl>
      ${T("dt", "proof.agent")}<dd>#${esc(cfg.agentId || "10173")} · <a href="https://celoscan.io/tx/${AGENT_TX}" target="_blank" rel="noopener">registration tx</a> · <a href="${esc(cfg.publicUrl())}/.well-known/agent-card.json">agent card</a></dd>
      ${T("dt", "proof.contract")}<dd><a class="mono" href="${scan(cfg.billing)}" target="_blank" rel="noopener">${esc(cfg.billing)}</a> · <a href="https://repo.sourcify.dev/42220/${esc(cfg.billing)}" target="_blank" rel="noopener" data-i18n="proof.verified">${esc(t("en", "proof.verified"))}</a></dd>
      ${T("dt", "proof.tag")}<dd><code>${esc(cfg.appCodes().join(","))}</code></dd>
      ${T("dt", "proof.plans")}<dd><a href="${esc(appHref("/s/0"))}">0xTu Alpha — 1 USDT / month</a><br><a href="${esc(appHref("/s/1"))}">0xTu Alpha Weekly — 0.25 USDT / week</a></dd>
    </dl></div>
  </section>
</main>
<footer><div class="wrap row" style="justify-content:space-between">
  <span>Recurra · Celo · Altana</span>
  <span><span data-i18n="foot.contact">${esc(t("en", "foot.contact"))}</span>: <a href="https://x.com/itsjusttu_" target="_blank" rel="noopener">X @itsjusttu_</a> · <a href="https://t.me/itsjusttu" target="_blank" rel="noopener">Telegram @itsjusttu</a> · <a href="https://github.com/itsjusttu/celo-brief-agent" target="_blank" rel="noopener" data-i18n="foot.source">${esc(t("en", "foot.source"))}</a></span>
</div></footer>`, `${cfg.publicUrl()}/`);
}

function appPage(): string {
  const tab = (id: string, icon: string, key: Key) => `<a href="#${id}" data-tab="${id}"><span class="i">${icon}</span><span data-i18n="${key}">${esc(t("en", key))}</span></a>`;
  return shell("app", "Recurra — App", `
<div class="app">
${topBar(false)}
<div class="wrap">
  <nav class="tabs" aria-label="App">
    ${tab("dashboard", "▦", "tab.dashboard")}${tab("plans", "◧", "tab.plans")}${tab("subscriptions", "↻", "tab.subs")}${tab("profile", "◉", "tab.profile")}${tab("help", "?", "tab.help")}
  </nav>
  <main id="view" aria-live="polite"><p class="muted" data-i18n="common.loading">${esc(t("en", "common.loading"))}</p></main>
</div>
</div>`, appHref("/"));
}

function checkoutPage(planId: number): string {
  return shell("checkout", "Recurra — Subscribe", `
${topBar(false)}
<main class="co" id="view" data-plan="${planId}"><p class="muted" data-i18n="common.loading">${esc(t("en", "common.loading"))}</p></main>`, appHref(`/s/${planId}`));
}

/**
 * Which site a request is for, from its host:
 *   "landing" — PUBLIC_URL's host (and its www.): the landing page; app paths move to the app host
 *   "app"     — APP_URL's host: the app at "/", checkout at /s/:id
 *   "any"     — anything else (the original *.vercel.app host, local dev): every page, as before,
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
  app.get("/", (c) => c.html(site(c) === "app" ? appPage() : landing()));
  app.get("/app", (c) => (site(c) === "landing" ? c.redirect(appHref("/"), 308) : c.html(appPage())));
  app.get("/s/:planId", (c) => {
    const id = Number(c.req.param("planId"));
    if (!Number.isInteger(id) || id < 0) return c.notFound();
    if (site(c) === "landing") return c.redirect(appHref(`/s/${id}`), 308);
    return c.html(checkoutPage(id));
  });
  return app;
}
