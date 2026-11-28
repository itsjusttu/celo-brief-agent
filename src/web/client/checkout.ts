// /s/:planId — the public checkout for one plan.
import { periodIndex, periodStart } from "../../lib/billing.js";
import { $, esc, short, scanTx, scanAddr, fmtDate, periodWord, status, busy, api, t, onLang, type ApiPlan } from "./core.js";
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

function summary(p: ApiPlan, n: number) {
  const vars = {
    price: p.priceUsdt, period: periodWord(p.period), n,
    total: usdt(BigInt(p.price) * BigInt(n)), end: lastDay(periodStart(p.period, lastPeriodFor(p, n, startNow) + 1)),
    start: fmtDate(currentPeriodEnd(p)),
  };
  return t(startNow ? "co.summary" : "co.summary.next", vars);
}

function startChoice(p: ApiPlan) {
  const end = lastDay(currentPeriodEnd(p));
  const first = fmtDate(currentPeriodEnd(p));
  const opt = (value: "now" | "next", title: string, desc: string) => `
    <label class="choice"><input type="radio" name="co-start" value="${value}"${(value === "now") === startNow ? " checked" : ""}>
      <span><b>${esc(title)}</b><br><span class="small muted">${esc(desc)}</span></span></label>`;
  return `<label>${esc(t("co.start.label"))}</label>
    ${opt("now", t("co.start.now"), t("co.start.now.d", { price: p.priceUsdt, period: periodWord(p.period), date: end }))}
    ${opt("next", t("co.start.next", { period: periodWord(p.period) }), t("co.start.next.d", { date: first }))}`;
}

function render() {
  const v = $("#view");
  if (!plan) return;
  const p = plan;
  const addr = walletAddress();
  if (done) {
    const head = done.startNow ? t("co.done") : t("co.done.next", { date: fmtDate(done.firstChargeAt) });
    v.innerHTML = `<div class="card"><h3>${esc(head)}</h3><p><b>${esc(p.name)}</b> · ${esc(p.priceUsdt)} USDT / ${esc(periodWord(p.period))}</p>
      <p><a href="${scanTx(done.txHash)}" target="_blank" rel="noopener">tx ${esc(short(done.txHash))}</a></p>
      <div class="row" style="margin-top:14px">${done.telegramLink ? `<a class="btn" href="${esc(done.telegramLink)}" target="_blank" rel="noopener">${esc(t("co.tg"))}</a>` : ""}<a class="btn ghost" href="/app#subscriptions">${esc(t("co.open"))}</a></div></div>`;
    return;
  }
  v.innerHTML = `
  <div class="card">
    <p class="muted small" style="margin:0 0 4px">${esc(t("co.title"))}</p>
    <h1 style="margin:0 0 6px;font-size:1.5rem">${esc(p.name)}</h1>
    ${p.description ? `<p>${esc(p.description)}</p>` : ""}
    <div class="price" style="margin-top:12px">${esc(p.priceUsdt)} <small>USDT ${esc(t("co.per"))} ${esc(periodWord(p.period))}</small></div>
    <p class="small muted" style="margin-top:8px">${esc(t("co.payout"))}: <a class="mono" href="${scanAddr(p.payout)}" target="_blank" rel="noopener">${esc(short(p.payout))}</a></p>
  </div>
  ${!p.active ? `<p class="status err">${esc(t("co.inactive"))}</p>` : `
  <div class="card" style="margin-top:14px">
    <label for="co-n">${esc(t("co.periods"))}</label>
    <input id="co-n" type="number" min="1" max="120" step="1" value="${periods}" inputmode="numeric">
    ${startChoice(p)}
    <p class="small" id="co-sum" style="margin-top:10px">${esc(summary(p, periods))}</p>
  </div>
  <div class="card" style="margin-top:14px">
    <h3>${esc(t("co.step.wallet"))}</h3>
    ${addr ? `<p class="small"><code>${esc(addr)}</code></p>` : `<div class="row"><button class="btn" id="w-create">${esc(t("wallet.create"))}</button><button class="btn ghost" id="w-recover">${esc(t("wallet.recover"))}</button></div><div id="w-status" class="status hidden"></div>`}
  </div>
  ${addr ? `
  <div class="card" style="margin-top:14px">
    <h3>${esc(t("co.step.fund"))}</h3>
    <p class="small muted">${esc(t("co.fund.d"))}</p>
    <ul class="list"><li><span>${esc(t("co.fund.usdt"))}</span><span class="r">≥ ${esc(p.priceUsdt)} USDT</span></li><li><span>${esc(t("co.fund.celo"))}</span><span class="r">~20 CELO</span></li></ul>
    <p class="small" style="margin-top:10px">${esc(t("wallet.balance"))}: <span id="co-bal">…</span> <button class="btn ghost sm" id="co-ref">↻</button></p>
    <div id="co-need" class="status hidden"></div>
  </div>
  <div class="card" style="margin-top:14px">
    <h3>${esc(t("co.step.sub"))}</h3>
    <button class="btn" id="co-go" style="width:100%">${esc(t("co.btn"))}</button>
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
    $("#co-bal").textContent = `${b.usdtText} USDT · ${b.celoText} CELO`;
    if (b.usdt < BigInt(plan.price))
      usdtLine = startNow ? t("co.usdt.short", { price: plan.priceUsdt }) : t("co.usdt.later", { price: plan.priceUsdt, date: fmtDate(currentPeriodEnd(plan)) });
  } catch {
    $("#co-bal").textContent = "—";
  }
  const usdtIsError = startNow && !!usdtLine;
  const show = (celoLine: string, celoOk: boolean) =>
    status(need, [usdtLine, celoLine].filter(Boolean).join("\n"), usdtIsError || !celoOk ? "err" : "ok");
  status(need, [usdtLine, t("co.need.pricing")].filter(Boolean).join("\n"), usdtIsError ? "err" : "info");
  try {
    const q = await quoteGrant(plan, periods, startNow);
    if (!q) return show("", true);
    if (q.ok) show(t("co.need.ok"), true);
    else show(t("co.need.short", { need: q.need, have: q.have }), false);
  } catch {
    show(t("co.need.fail"), false);
  }
}

function bind() {
  const p = plan!;
  $<HTMLInputElement>("#co-n")?.addEventListener("input", (ev) => {
    const n = Math.round(Number((ev.target as HTMLInputElement).value));
    if (n >= 1 && n <= 120) {
      periods = n;
      $("#co-sum").textContent = summary(p, n);
    }
  });
  document.querySelectorAll<HTMLInputElement>('input[name="co-start"]').forEach((r) =>
    r.addEventListener("change", () => {
      startNow = r.value === "now";
      $("#co-sum").textContent = summary(p, periods);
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
  $("#w-create")?.addEventListener("click", go(createWallet, t("wallet.creating")));
  $("#w-recover")?.addEventListener("click", go(recoverWallet, t("wallet.recovering")));
  $("#co-ref")?.addEventListener("click", () => void refreshFunds());
  $("#co-go")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const st = $("#co-status");
      const chosen = startNow;
      try {
        const r = await subscribe(p, periods, chosen, (s) =>
          status(st, t(s === "grant" ? "co.s.grant" : s === "sub" ? (chosen ? "co.s.sub" : "co.s.sub.next") : "co.s.save")),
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
    $("#view").innerHTML = `<p class="status err">${esc(t("co.notfound"))}</p>`;
    return;
  }
  periods = plan.period === 0 ? 8 : 12;
  startNow = defaultStartNow(plan);
  document.title = `${plan.name} — Recurra`;
  onLang(render);
  render();
}
