// Everything on the landing page below the hero. Each section is complete without JavaScript;
// with it (and unless the visitor prefers reduced motion) scroll.ts adds the scroll effects listed
// in docs/EFFECTS.md. Text rules for translators: see ../text.ts. Three more apply here: "agent" is
// always protected, and best placed at the end of a sentence (checked in Chrome: in "The agent ..."
// the lone "The" became "Cái" in Vietnamese, and in "Can the agent take ..." "take" became "pay").
// Text that
// changes colour while scrolling stays one plain sentence (never split into letters or words), and
// states that replace each other are all in the DOM, one shown at a time.
import { cfg } from "../../lib/config.js";
import { esc, keep, prose } from "../text.js";
import { solidSvg } from "./solid.js";

const REPO = "https://github.com/itsjusttu/recurra";
export const X_URL = "https://x.com/itsjusttu_";
const ext = `target="_blank" rel="noopener"`;
const short = (hex: string) => `${hex.slice(0, 6)}…${hex.slice(-4)}`;

// Public records on Celo (see the README for the full list).
const AGENT_TX = "0x450f8927e568ec8c3fba194403351e626f465c2b869cf9c6b228841e937fdacf";
const GRANT_TX = "0xe0ca33faa53f611e26061c780104f6a65ceea8c2d8723350903b320f1fb0e375";
const SUBSCRIBE_TX = "0x35cebaaae3128628ea8dfad88628f85b38a5ec52149ff31a8806e18e448ed27c";
/** The key recorded on chain for subscription #0. */
const KEY_HASH = "0xfbdbe8892bb23ba7e54b6931b5573c4185949e6d92ea50f8f54eb16f4755fb26";

const chip = (label: string, value: string) => `<div class="chip"><span class="lbl">${label}</span><b>${value}</b></div>`;

const ICON = {
  ok: `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9.5l3.6 3.6 7.4-8" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  no: `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 4.5l9 9m0-9l-9 9" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  out: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9l6-6M4 3h5v5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`,
};

// ---------- 1. the problem: text that fills in as you scroll ----------

const BY_HAND: [status: string, kind: "ok" | "late" | "miss"][] = [
  ["Sent", "ok"], ["3 days late", "late"], ["Sent", "ok"], ["Forgotten", "miss"], ["9 days late", "late"],
];

function why(): string {
  return `
<section class="why" data-scene="why">
  <div class="pin">
    <span class="edge l" aria-hidden="true"><i></i></span><span class="edge r" aria-hidden="true"><i></i></span>
    <div class="fit">
      <div class="says">
        <p class="say"><span class="ink">Crypto still has no real recurring payments.</span></p>
        <p class="say hot"><span class="ink">Every month, someone has to remember to pay.</span></p>
      </div>
      <div class="art">${solidSvg("broken")}</div>
      <div class="hand">
        <p class="lbl">Example: paying by hand</p>
        <ol>${BY_HAND.map(([status, kind], i) => `<li class="${kind}"><span class="lbl">Month ${i + 1}</span><b>${status}</b></li>`).join("")}</ol>
      </div>
    </div>
  </div>
</section>`;
}

// ---------- 2. the dark pinned section ----------

/** A payment that went through, or one the chain refused. */
const payment = (kind: "ok" | "no", title: string, status: string, amount: number, extra = "") =>
  `<div class="pill pay ${kind}${extra}" data-float><i>${ICON[kind]}</i><span><b>${title}</b><small>${status}</small></span><em translate="no" data-amount="${amount}">−${amount} USDT</em></div>`;
const note = (label: string, value: string, extra = "") =>
  `<div class="chip${extra}" data-float><span class="lbl">${label}</span><b translate="no">${value}</b></div>`;

function night(): string {
  return `
<section class="night" data-scene="night">
  <div class="pin">
    <div class="panel"></div>
    <div class="fit sky">
      <div class="band">
        ${note("Function blocked", "USDT.approve", " x")}
        ${payment("ok", keep("0xTu Alpha Weekly"), "Collected", 0.25)}
        ${note("Reason", "ExceededSpendLimit", " x")}
        ${payment("no", "Over the spending limit", "Blocked", 5)}
      </div>
      <div class="words">
        <h2 class="say"><span class="one">Merchants chase payments.</span><span class="two">Subscribers fear blank-⁠check approvals.</span></h2>
      </div>
      <div class="band">
        ${payment("no", "Second payment, same week", "Blocked", 0.25)}
        ${note("Reason", "AlreadyPaid", " x")}
        ${payment("ok", keep("0xTu Alpha"), "Collected", 1)}
        ${note("Function blocked", "USDT.transfer", " x")}
      </div>
      <p class="lbl tag">Examples of what gets through and what is blocked</p>
    </div>
    <p class="say answer"><span>So the${keep(" agent ")}only gets a session key, and the blockchain enforces its limits.</span></p>
  </div>
</section>`;
}

// ---------- 3. how it works, with the padlock ----------

function how(): string {
  const steps: [title: string, text: string, example: string][] = [
    [
      "The merchant creates a plan",
      "Set a name, a price, and weekly or monthly billing. Then share the checkout link.",
      chip("Plan", keep("0xTu Alpha Weekly")) + chip("Price", `${keep("0.25 USDT / ")}week`),
    ],
    [
      "The subscriber grants a capped key",
      "They choose how many periods to pay for and confirm with their wallet. The key can spend up to the plan price in each period, then it expires.",
      chip("Spending cap", `${keep("0.25 USDT / ")}week`) + chip("Allowlist", keep("RecurraBilling.pay")) + chip("Key expires", "26 Jan 2027"),
    ],
    [
      `Every payment is collected by the${keep(" agent")}`,
      "There is one charge each week or month. The contract refuses a second payment for the same period, and a missed one is never charged later.",
      `<div class="pill" translate="no"><i>${ICON.ok}</i><span>0xTu Alpha Weekly</span><b>−0.25 USDT</b></div>`,
    ],
  ];
  const states = ["No key yet", "Key granted", "Collecting each week"];
  return `
<section class="sec how" id="how" data-scene="how">
  <h2 class="wipe">How it works</h2>
  <div class="duo">
    <div class="hold"><div class="frame" data-step="3">
      <div class="corner tl"><span class="lbl">Session key</span><b class="mono" translate="no" data-scramble>${short(KEY_HASH)}</b></div>
      ${solidSvg("lock")}
      <div class="corner bl"><span class="lbl">Status</span><span class="states">${states.map((s) => `<b>${s}</b>`).join("")}</span></div>
      <div class="corner br" aria-hidden="true"><span class="wk">${"<i></i>".repeat(8)}</span></div>
    </div></div>
    <ol class="steps">
      ${steps.map(([title, text, example], i) => `<li><span class="n" translate="no">${i + 1}</span><h3>${title}</h3><p>${prose(text)}</p><div class="ex">${example}</div></li>`).join("")}
    </ol>
  </div>
</section>`;
}

// ---------- 4. three cards ----------

function safety(): string {
  const row = (kind: "ok" | "no", name: string) =>
    `<li class="${kind}"><b class="mono" translate="no">${name}</b><span>${ICON[kind]}${kind === "ok" ? "Allowed" : "Blocked"}</span></li>`;
  return `
<section class="sec safety" id="safety">
  <h2 class="wipe">What’s off-limits to the${keep(" agent")}</h2>
  <p class="lead">These limits live in the subscriber’s wallet and in the contract, not on our server.</p>
  <div class="cards">
    <article class="card mintc" data-in>
      <div class="demo meter">
        <p><span>Weekly cap</span><b translate="no">0.25 USDT</b></p>
        <div class="bar"><i></i><s></s></div>
        <p class="ok"><span>${ICON.ok}Allowed</span><b translate="no">0.25 USDT</b></p>
        <p class="no"><span>${ICON.no}Blocked</span><b translate="no">0.26 USDT</b></p>
      </div>
      <h3>Capped on-chain</h3>
      <p>The wallet itself stops any spending above the plan price, in every week or month.</p>
    </article>
    <article class="card mossc" data-in>
      <ul class="demo calls">${row("ok", "RecurraBilling.pay")}${row("no", "USDT.transfer")}${row("no", "USDT.approve")}</ul>
      <h3>Pays only this merchant</h3>
      <p>The key can use one contract function. It always sends the plan’s fixed price to the merchant’s fixed wallet address.</p>
    </article>
    <article class="card orangec" data-in>
      <div class="demo revoke">
        <p><span>Session key</span><i class="switch"></i></p>
        <div class="swap"><b>In use</b><b>Revoked</b></div>
        <p><span>Next payment</span><span class="swap"><b>7 December</b><b>None</b></span></p>
      </div>
      <h3>Cancel in one transaction</h3>
      <p>Revoke the key and nobody can charge the subscription again, not even another key of the same wallet.</p>
    </article>
  </div>
</section>`;
}

// ---------- 5. live totals ----------

function totals(): string {
  const stat = (name: string, label: string) => `<div><dt>${label}</dt><dd translate="no" data-stat="${name}">…</dd></div>`;
  return `
<section class="sec totals">
  <div class="yellow" id="stats" data-in>
    <div class="intro-row">
      <h2>Counted on-chain</h2>
      <p>These totals come from the contract’s own events. They include test subscriptions the builder created or funded.</p>
    </div>
    <dl>
      ${stat("subscribers", "Subscribers")}
      ${stat("collected", `Total collected${keep(" (USDT)")}`)}
      ${stat("charges", "Payments collected")}
    </dl>
    <p class="lbl src"><span>Read at block<span translate="no">: <span data-stat="block">…</span></span></span><a href="https://celoscan.io/address/${esc(cfg.billing)}#events" ${ext}>See the events ${ICON.out}</a></p>
    <p class="failed" role="status" hidden>The totals could not be loaded right now. The contract’s events show the same data.</p>
  </div>
</section>`;
}

// ---------- 6. proof ----------

function proof(): string {
  const tx = (h: string) => `https://celoscan.io/tx/${h}`;
  const link = (href: string, text: string) => `<a href="${esc(href)}" ${ext}>${text} ${ICON.out}</a>`;
  const rows: [label: string, value: string, links: string][] = [
    [keep("Agent ID (ERC-8004)"), `#${cfg.agentId || "10173"}`, link(tx(AGENT_TX), "Registration") + link(`${cfg.publicUrl()}/.well-known/agent-card.json`, keep("Agent card"))],
    [`Contract${keep(" (RecurraBilling)")}`, cfg.billing, link(`https://celoscan.io/address/${cfg.billing}`, keep("Celoscan")) + link(`https://repo.sourcify.dev/42220/${cfg.billing}`, `Verified source${keep(" (Sourcify)")}`)],
    ["First key granted (our test)", short(GRANT_TX), link(tx(GRANT_TX), "Transaction")],
    ["First subscription (our test)", short(SUBSCRIBE_TX), link(tx(SUBSCRIBE_TX), "Transaction")],
    ["Attribution tag", cfg.appCodes()[1], ""],
  ];
  return `
<section class="sec proof" id="proof">
  <h2 class="wipe">Check it yourself</h2>
  <p class="lead">${prose("Every record below is public on Celo.")}</p>
  <dl class="ledger">
    ${rows.map(([label, value, links]) => `<div data-in><dt>${label}</dt><dd class="mono" translate="no" data-scramble>${esc(value)}</dd><dd class="links">${links}</dd></div>`).join("")}
  </dl>
</section>`;
}

// ---------- 7. questions ----------

const FAQ: [question: string, answer: string][] = [
  ["Can a payment be higher than the plan price?", "No. The wallet blocks anything above the spending cap for that week or month. The contract also refuses a second payment for the same period."],
  ["Can the merchant raise the price?", "No. The price and the merchant’s wallet address are fixed when the plan is created. A new price needs a new plan, and you would have to subscribe again."],
  ["What if a payment fails?", "The payment is tried again every day for 3 days, then the subscription is paused. A missed week or month is never charged later."],
  ["What does it cost to start?", "Each new key has a one-time registration fee: $0.50. A new wallet registers two keys, and each later subscription registers one more. Every payment also has a small network fee. All fees are paid in CELO."],
  ["Has the contract been audited?", "No outside firm has audited it. The source code is public and verified. It is tested with unit, fuzz, invariant and mainnet fork tests."],
];

function faq(): string {
  return `
<section class="sec faq">
  <h2 class="wipe">Questions</h2>
  <div class="qa">
    ${FAQ.map(([q, a], i) => `<details${i ? "" : " open"}><summary>${prose(q)}</summary><p>${prose(a)}</p></details>`).join("")}
    <p class="more"><a href="${REPO}/blob/main/docs/CONTRACT.md" ${ext}>Read the security notes ${ICON.out}</a></p>
  </div>
</section>`;
}

// ---------- 8. last call and footer ----------

function end(): string {
  const app = esc(cfg.appUrl());
  return `
<section class="end" data-scene="end">
  <div class="panel"></div>
  <div class="last">
    <div>
      <h2 class="wipe">Collect payments on schedule, without asking.</h2>
      <p class="lead">Create your own plan, or subscribe to the demo plan to see how it works.</p>
      <div class="act"><a class="b solid" href="${app}/">Launch app</a><a class="b line" href="${app}/s/1">Try the demo plan</a></div>
    </div>
    <div class="art">${solidSvg("loop")}</div>
  </div>
  <footer>
    <a class="brand" translate="no" href="#top"><img src="/logo.png" alt="" width="32" height="32" loading="lazy"><span>Recurra</span></a>
    <nav aria-label="Links">
      <a href="${REPO}" ${ext} translate="no">GitHub</a>
      <a href="${esc(cfg.publicUrl())}/.well-known/agent-card.json" ${ext} translate="no">Agent card</a>
      <a href="${X_URL}" ${ext} translate="no">X @itsjusttu_</a>
    </nav>
    <p>Built for${keep(" Celo Agents Open for Business")}</p>
  </footer>
</section>`;
}

export const sections = () => why() + night() + how() + safety() + totals() + proof() + faq() + end();
