// /s/:planId — the public checkout for one plan.
import { periodIndex, periodStart } from "../../lib/billing.js";
import { $, esc, keep, prose, short, scanTx, addrLink, fmtDate, periodWord, status, busy, api, type ApiPlan } from "./core.js";
import { walletAddress, createWallet, recoverWallet, balances, quoteGrant, subscribe, explain, lastPeriodFor } from "./wallet.js";

let plan: ApiPlan | null = null;
let periods = 0;
/** true: the current period is the first one and is paid now; false: start with the next period. */
let startNow = true;
let done: { txHash: string; telegramLink: string | null; startNow: boolean; firstChargeAt: number } | null = null;

const usdt = (base: bigint) => {
  const whole = base / 1_000_000n, frac = (base % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};
const nowSec = () => Math.floor(Date.now() / 1000);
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

/** What the subscriber agrees to, as label and value rows (amounts stay out of translated sentences). */
function summary(p: ApiPlan, n: number) {
  const price = `${p.priceUsdt} USDT`, next = fmtDate(currentPeriodEnd(p));
  const each = `${keep(`${price} / `)}${periodWord(p.period)}`;
  const rows = [
    ["You pay now", startNow ? keep(price) : "nothing"],
    ...(startNow ? (n > 1 ? [["Then", each], ["Next payment", next]] : []) : [["Each period", each], ["First payment", next]]),
    ["Number of payments", keep(n)],
    ["Total, at most", keep(`${usdt(BigInt(p.price) * BigInt(n))} USDT`)],
    ["Last period ends", lastDay(periodStart(p.period, lastPeriodFor(p, n, startNow) + 1))],
  ];
  return rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("");
}

function startChoice(p: ApiPlan) {
  const end = lastDay(currentPeriodEnd(p));
  const first = fmtDate(currentPeriodEnd(p));
  const opt = (value: "now" | "next", title: string, desc: string) => `
    <label class="choice"><input type="radio" name="co-start" value="${value}"${(value === "now") === startNow ? " checked" : ""}>
      <span><b>${prose(title)}</b><span class="small muted">${prose(desc)}</span></span></label>`;
  return `<label>When to start</label>
    ${opt("now", "Start now", `Pay now for the current ${periodWord(p.period)}. This ${periodWord(p.period)} ends on ${end}.`)}
    ${opt("next", `Start next ${periodWord(p.period)}`, `Pay nothing now. First payment: ${first}.`)}`;
}

function render() {
  const v = $("#view");
  if (!plan) return;
  const p = plan;
  const addr = walletAddress();
  if (done) {
    const head = done.startNow ? "✅ Subscribed. First period paid." : `✅ Subscribed. First payment: ${fmtDate(done.firstChargeAt)}.`;
    v.innerHTML = `<div class="card"><h3>${esc(head)}</h3><p><b>${keep(p.name)}</b>${keep(` · ${p.priceUsdt} USDT / `)}${periodWord(p.period)}</p>
      <p><a href="${scanTx(done.txHash)}" target="_blank" rel="noopener" translate="no">tx ${esc(short(done.txHash))}</a></p>
      <div class="row" style="margin-top:14px">${done.telegramLink ? `<a class="btn" href="${esc(done.telegramLink)}" target="_blank" rel="noopener">${prose("Get notifications on Telegram")}</a>` : ""}<a class="btn ghost" href="/app#subscriptions">Open the app</a></div></div>`;
    return;
  }
  v.innerHTML = `
  <div class="card">
    <p class="muted small" style="margin:0 0 4px">Subscribe</p>
    <h1 style="margin:0 0 6px;font-size:1.5rem">${keep(p.name)}</h1>
    ${p.description ? `<p>${prose(p.description)}</p>` : ""}
    <div class="price" style="margin-top:12px"><span translate="no">${esc(p.priceUsdt)} <small>USDT </small></span><small>per ${periodWord(p.period)}</small></div>
    <p class="small muted" style="margin-top:8px">Recipient:${addrLink(p.payout)}</p>
  </div>
  ${!p.active ? `<p class="status err">This plan is not taking new subscribers.</p>` : `
  <div class="card" style="margin-top:14px">
    <label for="co-n">Number of periods</label>
    <input id="co-n" type="number" min="1" max="120" step="1" value="${periods}" inputmode="numeric">
    ${startChoice(p)}
    <dl class="kv" id="co-sum" style="margin-bottom:0">${summary(p, periods)}</dl>
  </div>
  <div class="card" style="margin-top:14px">
    <h3>1. Wallet</h3>
    ${addr ? `<p class="small"><code translate="no">${esc(addr)}</code></p>` : `<div class="row"><button class="btn" id="w-create">Create wallet</button><button class="btn ghost" id="w-recover">I already have a wallet</button></div><div id="w-status" class="status hidden"></div>`}
  </div>
  ${addr ? `
  <div class="card" style="margin-top:14px">
    <h3>2. Fund your wallet</h3>
    <p class="small muted">${prose("Send from your own exchange account or wallet. Network: Celo.")}</p>
    <ul class="list"><li><span>${"Plan price"}</span><span class="r">${keep(`≥ ${p.priceUsdt} USDT`)}</span></li><li><span>${"One-time key registration fee, and relay fees"}</span><span class="r">${keep("~20 CELO")}</span></li></ul>
    <p class="small" style="margin-top:10px">Wallet balance:<span id="co-bal" translate="no"> …</span> <button class="btn ghost sm" id="co-ref">↻</button></p>
    <div id="co-need" class="status hidden"></div>
  </div>
  <div class="card" style="margin-top:14px">
    <h3>3. Grant &amp; subscribe</h3>
    <button class="btn" id="co-go" style="width:100%">Grant key &amp; subscribe</button>
    <div id="co-status" class="status hidden"></div>
  </div>` : ""}`}`;
  bind();
}

async function refreshFunds() {
  const addr = walletAddress();
  if (!addr || !plan) return;
  const need = $("#co-need");
  // Both checks are shown together: a new user usually lacks USDT and CELO at the same time.
  // USDT is needed now only when the current period is paid at sign-up.
  let usdtLine = "";
  try {
    const b = await balances(addr);
    $("#co-bal").textContent = ` ${b.usdtText} USDT · ${b.celoText} CELO`;
    if (b.usdt < BigInt(plan.price))
      usdtLine = startNow ? `Your balance is too low. The first period is paid now: ${plan.priceUsdt} USDT.` : `First payment: ${fmtDate(currentPeriodEnd(plan))}. Before then, top up at least ${plan.priceUsdt} USDT.`;
  } catch {
    $("#co-bal").textContent = " —";
  }
  const usdtIsError = startNow && !!usdtLine;
  const show = (celoLine: string, celoOk: boolean) =>
    status(need, [usdtLine, celoLine].filter(Boolean).join("\n"), usdtIsError || !celoOk ? "err" : "ok");
  status(need, [usdtLine, "Pricing the key…"].filter(Boolean).join("\n"), usdtIsError ? "err" : "info");
  try {
    const q = await quoteGrant(plan, periods, startNow);
    if (!q) return show("", true);
    if (q.ok) show("✓ Your wallet balance covers the key registration fee.", true);
    else show(`Top up before subscribing. Key registration fee: ~${q.need} CELO. In your wallet: ${q.have} CELO.`, false);
  } catch {
    show("Couldn't price the key right now. A new wallet needs ~20 CELO.", false);
  }
}

function bind() {
  const p = plan!;
  $<HTMLInputElement>("#co-n")?.addEventListener("input", (ev) => {
    const n = Math.round(Number((ev.target as HTMLInputElement).value));
    if (n >= 1 && n <= 120) {
      periods = n;
      $("#co-sum").innerHTML = summary(p, n);
    }
  });
  document.querySelectorAll<HTMLInputElement>('input[name="co-start"]').forEach((r) =>
    r.addEventListener("change", () => {
      startNow = r.value === "now";
      $("#co-sum").innerHTML = summary(p, periods);
      if (walletAddress()) void refreshFunds();
    }),
  );
  const go = (fn: () => Promise<void>, msg: string) => (ev: Event) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      status($("#w-status"), msg);
      try {
        await fn();
        render();
      } catch (e) {
        status($("#w-status"), explain(e), "err");
      }
    });
  $("#w-create")?.addEventListener("click", go(createWallet, "Creating your wallet — confirm the passkey…"));
  $("#w-recover")?.addEventListener("click", go(recoverWallet, "Pick your wallet's passkey…"));
  $("#co-ref")?.addEventListener("click", () => void refreshFunds());
  $("#co-go")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const st = $("#co-status");
      const chosen = startNow;
      try {
        const r = await subscribe(p, periods, chosen, (s) =>
          status(
            st,
            s === "grant" ? "Step 1/2: grant a key to the agent — confirm the passkey…"
            : s === "save" ? "Saving…"
            : chosen ? "Step 2/2: approve and pay the first period — confirm the passkey…"
            : "Step 2/2: approve and subscribe — confirm the passkey…",
          ),
        );
        done = { txHash: r.txHash, telegramLink: r.telegramLink, startNow: chosen, firstChargeAt: chosen ? nowSec() : currentPeriodEnd(p) };
        render();
      } catch (e) {
        status(st, explain(e), "err");
      }
    }),
  );
  if (walletAddress()) void refreshFunds();
}

export async function startCheckout() {
  const id = Number($("#view").dataset.plan);
  try {
    plan = (await api<{ plan: ApiPlan }>(`/api/plans/${id}`)).plan;
  } catch {
    $("#view").innerHTML = `<p class="status err">Plan not found.</p>`;
    return;
  }
  periods = plan.period === 0 ? 8 : 12;
  startNow = defaultStartNow(plan);
  document.title = `${plan.name} — Recurra`;
  document.querySelector("title")!.translate = false; // a plan name, like the one on the page
  render();
}
