// The recurra.pro landing page, rendered on the server. /landing.js (a few KB, no wallet SDK)
// adds the motion; without it the page is complete. English only, all text in the DOM: see
// ../text.ts for what browser translators may and may not change. This file holds the header and
// the hero; sections.ts has the rest.
import { cfg } from "../../lib/config.js";
import { Period, periodStart } from "../../lib/billing.js";
import { esc, keep, prose } from "../text.js";
import { coinSvg } from "./coin.js";
import { sections } from "./sections.js";
import { LANDING_CSS } from "./styles.js";
import { SECTIONS_CSS } from "./styles-sections.js";

const SUMMARY = ["USDT on Celo. Capped on-chain.", "Cancel in one transaction."];

/** Subscription #0 on RecurraBilling v2, as recorded on chain by its Subscribed event. */
const SUB0 = { first: 2970, last: 2977 };
const weeks = Array.from({ length: SUB0.last - SUB0.first + 1 }, (_, i) => periodStart(Period.Week, SUB0.first + i));
const DAYS = weeks.length * 7;

/** A period's first day (UTC): "30 Nov". */
const dayLabel = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

function header(): string {
  const app = esc(cfg.appUrl());
  return `
<header class="hd">
  <a class="brand" translate="no" href="#top"><img src="/logo.png" alt="" width="32" height="32"><span>Recurra</span></a>
  <nav aria-label="Page"><a href="#how">How it works</a><a href="#safety">Safety</a><a href="#proof">Proof</a></nav>
  <div class="act"><a class="b solid" href="${app}/">Launch app</a><a class="b line" href="${app}/s/1">Try the demo plan</a></div>
</header>`;
}

function hero(): string {
  const chip = (label: string, value: string) => `<div class="chip"><span class="lbl">${label}</span><b>${value}</b></div>`;
  const ticks = Array.from({ length: DAYS + 1 }, (_, d) => `M${d} 0V1`).join("");
  return `
<section class="hero">
  <span class="edge l" aria-hidden="true"></span><span class="edge r" aria-hidden="true"></span>
  <div class="split">
    <div class="copy">
      <h1>Subscriptions, collected by an${keep(" agent.")}</h1>
      <p>${SUMMARY.map(prose).join("<br>")}</p>
      <div class="go"><a class="b solid" href="${esc(cfg.appUrl())}/">Launch app</a><a class="b line" href="${esc(cfg.appUrl())}/s/1">Try the demo plan</a></div>
    </div>
    <div class="rig">
      <div class="limits">
        ${chip("Spending cap", `${keep("0.25 USDT / ")}week`)}
        ${chip("Allowlist", keep("RecurraBilling.pay"))}
      </div>
      <div class="stage">${coinSvg()}</div>
      <div class="pill" id="pill" translate="no"><i><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9a6 6 0 0 1 10.2-4.3L15 6.5M15 2.5v4h-4M15 9a6 6 0 0 1-10.2 4.3L3 11.5m0 4v-4h4" fill="none" stroke="#0B0B0B" stroke-width="1.8"/></svg></i><span>0xTu Alpha Weekly</span><b>−0.25 USDT</b></div>
    </div>
  </div>

  <div class="rail" id="rail">
    <span class="now"></span>
    <svg class="ticks" viewBox="0 0 ${DAYS} 1" preserveAspectRatio="none" aria-hidden="true"><path d="${ticks}"/></svg>
    <ol class="weeks">${weeks.map((ts, n) => `<li class="lbl${n === 0 ? " on" : ""}"><span>${dayLabel(ts)}</span></li>`).join("")}</ol>
  </div>
  <div class="foot lbl">
    <span>Weekly schedule${keep(" · Sub #0")}</span>
    <span class="count">Week<span translate="no"> <span id="count">1</span> / ${weeks.length}</span></span>
    <button class="lbl" id="motion" type="button" hidden>Pause</button>
  </div>
</section>`;
}

export function landingPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#F1F6EC">
<title>Recurra: USDT subscriptions on Celo</title>
<meta name="description" content="${esc(SUMMARY.join(" "))}">
<link rel="icon" href="/logo.png">
<link rel="canonical" href="${esc(cfg.publicUrl())}/">
<link rel="preload" href="/fonts/bricolage-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${LANDING_CSS}${SECTIONS_CSS}</style>
<script>if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("motion")</script>
</head>
<body data-page="landing" id="top">
${header()}
<main>${hero()}${sections()}</main>
<script type="module" src="/landing.js" onerror="document.documentElement.classList.remove('motion')"></script>
</body>
</html>`;
}
