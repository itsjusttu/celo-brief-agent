// /s/:planId: the public checkout for one plan.
import { periodIndex, periodStart, sessionExpiryFor } from "../../lib/billing.js";
import { ICON } from "../parts.js";
import { $, esc, keep, prose, short, fmtDate, periodWord, status, busy, api, cfg, scanAddr, type ApiPlan } from "./core.js";
import { walletAddress, balances, quoteGrant, subscribe, lastPeriodFor } from "./wallet.js";
import {
  usdt, nowSec, friendly, say, problem, ext, txLink, fullAddr, addrText, chip, copyIcon, renderMe, showBalances, walletButtons, bindWalletButtons,
} from "./ui.js";

let plan: ApiPlan | null = null;
let periods = 0;
/** true: the current period is the first one and is paid now; false: start with the next period. */
let startNow = true;
let done: { txHash: string; telegramLink: string | null; startNow: boolean; firstChargeAt: number } | null = null;

/** End of the current period = start of the next one. */
const currentPeriodEnd = (p: ApiPlan) => periodStart(p.period, periodIndex(p.period, nowSec()) + 1);
/** A period "ends" on its last day (the day before the next one starts at 00:00 UTC). */
const lastDay = (nextStart: number) => fmtDate(nextStart - 1);

/**
 * Calendar billing charges a whole period at sign-up. Default to starting next period when less
 * than 2 days (weekly) or 7 days (monthly) of the current one are left.
 */
function defaultStartNow(p: ApiPlan) {
  const left = currentPeriodEnd(p) - nowSec();
  return left > (p.period === 0 ? 2 : 7) * 86400;
}

const each = (p: ApiPlan) => `${keep(`${p.priceUsdt} USDT / `)}${periodWord(p.period)}`;

/** What the subscriber agrees to, as label and value rows (amounts stay out of translated sentences). */
function summary(p: ApiPlan, n: number, open: boolean) {
  const price = `${p.priceUsdt} USDT`, next = fmtDate(currentPeriodEnd(p));
  const first = [
    ["You pay now", startNow ? keep(price) : "Nothing"],
    ...(startNow ? (n > 1 ? [["Then", each(p)], ["Next payment", next]] : []) : [["Each period", each(p)], ["First payment", next]]),
  ];
  const rest = [
    ["Number of payments", keep(n)],
    ["Total, at most", keep(`${usdt(BigInt(p.price) * BigInt(n))} USDT`)],
    ["Last period ends", lastDay(periodStart(p.period, lastPeriodFor(p, n, startNow) + 1))],
  ];
  const dl = (rows: string[][]) => `<dl class="kv">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
  // On a phone the rest is folded, so the steps start sooner; on wider screens it is always shown.
  return `${dl(first)}<details class="co-more"${open ? " open" : ""}><summary>Number of payments, total and end date</summary>${dl(rest)}</details>`;
}
const wide = () => matchMedia("(min-width:821px)").matches;
/** Keep the fold as the reader left it when the summary is drawn again. */
const sumOpen = () => document.querySelector<HTMLDetailsElement>("#co-sum .co-more")?.open ?? wide();

/** The limits of the key about to be granted: permissionsFor(), FEE_CAP and expiryFor() in wallet.ts. */
function limits(p: ApiPlan, n: number) {
  return chip("Spending cap", each(p))
    + chip("Allowlist", keep("RecurraBilling.pay"), ext(scanAddr(cfg.billing), "View contract"))
    + chip("Key expires", fmtDate(sessionExpiryFor(p.period, lastPeriodFor(p, n, startNow))))
    + chip("Network fee limit", `${keep("1 CELO / ")}day`);
}

function startChoice(p: ApiPlan) {
  const end = lastDay(currentPeriodEnd(p));
  const first = fmtDate(currentPeriodEnd(p));
  const opt = (value: "now" | "next", title: string, desc: string) => `
    <label class="choice"><input type="radio" name="co-start" value="${value}"${(value === "now") === startNow ? " checked" : ""}>
      <span><b>${prose(title)}</b><span class="soft small">${prose(desc)}</span></span></label>`;
  return `<div class="field" role="radiogroup" aria-labelledby="co-when"><span class="cap" id="co-when">When to start</span>
    ${opt("now", "Start now", `Pay now for the current ${periodWord(p.period)}. This ${periodWord(p.period)} ends on ${end}.`)}
    ${opt("next", `Start next ${periodWord(p.period)}`, `Pay nothing now. First payment: ${first}.`)}</div>`;
}

/** When the first payment is due, for the "You need" table. */
const usdtWhen = (p: ApiPlan) => (startNow ? "First payment, due now" : `First payment, due on ${fmtDate(currentPeriodEnd(p))}`);

/** The merchant's address: whole on wide screens, 0x1234…abcd on phones (the copy button copies it whole). */
const payoutLink = (a: string) =>
  `<a class="mono adr two" translate="no" href="${scanAddr(a)}" target="_blank" rel="noopener" aria-label="Merchant address ${esc(a)} on Celoscan"><span class="long">${addrText(a)}</span><span class="short">${esc(short(a))}</span></a>`;

type StepState = "now" | "done" | "";
const step = (n: number, id: string, title: string, state: StepState, body: string) =>
  `<li class="step${state ? ` ${state}` : ""}" id="${id}"><span class="n">${ICON.check}<span translate="no">${n}</span></span><div class="in"><h2>${title}</h2>${body}</div></li>`;
const setStep = (id: string, state: StepState) => ($(`#${id}`).className = `step${state ? ` ${state}` : ""}`);

function planCard(p: ApiPlan, chosen: boolean) {
  const price = `<p class="price"><span translate="no">${esc(p.priceUsdt)}</span><span><span translate="no">USDT </span>per ${periodWord(p.period)}</span></p>`;
  return `<section class="ticket mossy">
    <p class="lbl">Subscribe to</p>
    <h1>${keep(p.name)}</h1>
    ${p.description ? `<p class="soft">${prose(p.description)}</p>` : ""}
    ${price}
    <div class="field"><span class="lbl">Merchant address</span><div class="addr">${payoutLink(p.payout)}${copyIcon(p.payout, "Copy merchant address")}</div></div>
    ${chosen ? `<div id="co-sum">${summary(p, periods, wide())}</div>` : ""}
  </section>`;
}

function success(p: ApiPlan, r: NonNullable<typeof done>) {
  return `<div class="co-grid">${planCard(p, false)}
    <section class="ticket leafy" role="status"><h2>You are subscribed</h2>
      <dl class="kv">
        <div><dt>First payment</dt><dd>${r.startNow ? "Paid" : fmtDate(r.firstChargeAt)}</dd></div>
        <div><dt>Price</dt><dd>${each(p)}</dd></div>
      </dl>
      <div>${txLink(r.txHash)}</div>
      <div class="row">${r.telegramLink ? `<a class="b solid" href="${esc(r.telegramLink)}" target="_blank" rel="noopener">${prose("Get notifications on Telegram")}</a>` : ""}<a class="b line" href="/app#subscriptions">Open the app</a></div>
    </section></div>`;
}

function render() {
  const v = $("#view");
  if (!plan) return;
  const p = plan;
  const addr = walletAddress();
  if (done) {
    v.innerHTML = success(p, done);
    return;
  }
  if (!p.active) {
    v.innerHTML = `<div class="co-grid">${planCard(p, false)}${problem("This plan is closed", "It is not taking new subscribers right now. Ask the merchant for another checkout link.")}</div>`;
    return;
  }
  v.innerHTML = `<div class="co-grid">
  ${planCard(p, true)}
  <div class="flow">
    <section class="box"><h2>Your subscription</h2>
      <div class="field"><label for="co-n">Number of periods</label><input id="co-n" type="number" min="1" max="120" step="1" value="${periods}" inputmode="numeric"></div>
      ${startChoice(p)}
    </section>
    <ol class="flow">
      ${step(1, "co-s1", "Your wallet", addr ? "done" : "now", addr
        ? `<div class="field"><span class="cap">Your wallet address</span><div class="addr">${fullAddr(addr)}${copyIcon(addr, "Copy wallet address")}</div></div>`
        : `<p class="soft">${prose("A smart wallet, secured on this device with a passkey.")}</p>${walletButtons()}`)}
      ${step(2, "co-s2", "Add funds", addr ? "now" : "", `
        <table class="needs"><thead><tr><th scope="col"><span class="vh">Token</span></th><th class="lbl" scope="col">You need</th><th class="lbl" scope="col">Wallet balance</th></tr></thead><tbody>
          <tr><td><span translate="no">USDT</span><small id="co-when-usdt">${usdtWhen(p)}</small></td><td translate="no">${esc(p.priceUsdt)}</td><td translate="no" id="co-usdt">${addr ? "…" : "No wallet yet"}</td></tr>
          <tr><td><span translate="no">CELO</span><small>Key registration fee and network fees</small></td><td translate="no" id="co-celo-need">~20</td><td translate="no" id="co-celo">${addr ? "…" : "No wallet yet"}</td></tr>
        </tbody></table>
        <p class="soft small">${prose(addr ? "Transfer these amounts to your wallet address above, from your own exchange account or wallet. Network: Celo." : "Create your wallet first. Then top it up with these amounts, from your own exchange account or wallet. Network: Celo.")}</p>
        ${addr ? `<div id="co-need" class="status hidden" role="status"></div>
        <div class="row"><button class="b line sm" id="co-ref">${ICON.refresh}<span>Refresh balances</span></button></div>` : ""}`)}
      ${step(3, "co-s3", "Grant key and subscribe", "", `
        <p class="soft">You grant a session key with these limits. You can cancel at any time: one transaction revokes the key.</p>
        <div class="chips" id="co-limits">${limits(p, periods)}</div>
        <div id="co-status" class="status hidden" role="status"></div>
        <button class="b solid wide" id="co-go"${addr ? "" : " disabled"}>Grant key and subscribe</button>
        ${addr ? "" : `<p class="soft small">Create or open your wallet first (step 1).</p>`}`)}
    </ol>
  </div></div>`;
  bind();
}

let asked = 0;
async function refreshFunds() {
  const addr = walletAddress();
  if (!addr || !plan) return;
  const mine = ++asked; // only the latest answer is shown
  const need = $("#co-need");
  // Both checks are shown together: a new user usually lacks USDT and CELO at the same time.
  // USDT is needed now only when the current period is paid at sign-up.
  let usdtLine = "", read = false;
  try {
    const b = await balances(addr);
    if (mine !== asked) return;
    read = true;
    showBalances(b);
    $("#co-usdt").textContent = b.usdtText;
    $("#co-celo").textContent = b.celoText;
    if (b.usdt < BigInt(plan.price))
      usdtLine = startNow ? `Your balance is too low. The first period is paid now: ${plan.priceUsdt} USDT.` : `First payment: ${fmtDate(currentPeriodEnd(plan))}. Before then, top up at least ${plan.priceUsdt} USDT.`;
  } catch {
    if (mine !== asked) return;
    showBalances(null);
    $("#co-usdt").textContent = $("#co-celo").textContent = "Unavailable";
    usdtLine = "We can't read your balances right now. Wait a moment, then refresh.";
  }
  const usdtIsError = (startNow && !!usdtLine) || !read;
  const show = (celoLine: string, celoOk: boolean) => {
    if (mine !== asked) return;
    const ready = celoOk && !usdtIsError;
    status(need, [usdtLine, celoLine].filter(Boolean).join("\n"), ready ? "ok" : "err");
    setStep("co-s2", ready ? "done" : "now");
    setStep("co-s3", ready ? "now" : "");
  };
  status(need, [usdtLine, "Checking the key registration fee…"].filter(Boolean).join("\n"), usdtIsError ? "err" : "info");
  try {
    const q = await quoteGrant(plan, periods, startNow);
    if (q && mine === asked) $("#co-celo-need").textContent = `~${q.need}`;
    if (!q) return show("", true);
    if (q.ok) show("Your wallet balance covers the key registration fee.", true);
    else show(`Top up before subscribing. Key registration fee: ~${q.need} CELO. In your wallet: ${q.have} CELO.`, false);
  } catch {
    show("Couldn't check the key registration fee right now. A new wallet needs ~20 CELO.", false);
  }
}

function bind() {
  const p = plan!;
  const redraw = () => {
    $("#co-sum").innerHTML = summary(p, periods, sumOpen());
    $("#co-limits").innerHTML = limits(p, periods);
  };
  $<HTMLInputElement>("#co-n")?.addEventListener("input", (ev) => {
    const n = Math.round(Number((ev.target as HTMLInputElement).value));
    if (n >= 1 && n <= 120) {
      periods = n;
      redraw();
    }
  });
  // Left empty or out of range: show the number that will really be used.
  $<HTMLInputElement>("#co-n")?.addEventListener("change", (ev) => ((ev.target as HTMLInputElement).value = String(periods)));
  document.querySelectorAll<HTMLInputElement>('input[name="co-start"]').forEach((r) =>
    r.addEventListener("change", () => {
      startNow = r.value === "now";
      redraw();
      $("#co-when-usdt").textContent = usdtWhen(p);
      if (walletAddress()) void refreshFunds();
    }),
  );
  bindWalletButtons(render);
  $("#co-ref")?.addEventListener("click", (ev) => void busy(ev.currentTarget as HTMLButtonElement, refreshFunds));
  $("#co-go")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const st = $("#co-status");
      const chosen = startNow;
      try {
        const r = await subscribe(p, periods, chosen, (s) =>
          say(
            st,
            s === "grant" ? "Step 1/2: grant a key to the agent. Confirm the passkey…"
            : s === "save" ? "Saving…"
            : chosen ? "Step 2/2: approve and pay the first period. Confirm the passkey…"
            : "Step 2/2: approve and subscribe. Confirm the passkey…",
          ),
        );
        done = { txHash: r.txHash, telegramLink: r.telegramLink, startNow: chosen, firstChargeAt: chosen ? nowSec() : currentPeriodEnd(p) };
        render();
        window.scrollTo(0, 0);
        void renderMe();
      } catch (e) {
        say(st, friendly(e), "err");
      }
    }),
  );
  if (walletAddress()) void refreshFunds();
}

export async function startCheckout() {
  void renderMe();
  const id = Number($("#view").dataset.plan);
  try {
    plan = (await api<{ plan: ApiPlan }>(`/api/plans/${id}`)).plan;
  } catch (e) {
    const missing = /no such plan|bad plan id/.test(String((e as Error)?.message));
    $("#view").innerHTML = missing
      ? problem("We can't find this plan", "Check the link, or ask the merchant for a new one.")
      : problem("This page did not load", friendly(e), `<button class="b solid" id="retry">Try again</button>`);
    document.querySelector("#retry")?.addEventListener("click", () => location.reload());
    return;
  }
  periods = plan.period === 0 ? 8 : 12;
  startNow = defaultStartNow(plan);
  document.title = `${plan.name} · Recurra`;
  document.querySelector("title")!.translate = false; // a plan name, like the one on the page
  render();
}
