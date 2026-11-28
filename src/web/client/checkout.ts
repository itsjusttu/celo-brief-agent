// /s/:planId — the public checkout for one plan.
import { periodIndex, periodStart } from "../../lib/billing.js";
import { $, esc, short, scanTx, scanAddr, fmtDate, periodWord, status, busy, api, t, onLang, type ApiPlan } from "./core.js";
import { walletAddress, createWallet, recoverWallet, balances, quoteGrant, subscribe, explain } from "./wallet.js";

let plan: ApiPlan | null = null;
let periods = 0;
let done: { txHash: string; telegramLink: string | null } | null = null;

const usdt = (base: bigint) => {
  const whole = base / 1_000_000n, frac = (base % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};

function summary(p: ApiPlan, n: number) {
  const last = periodIndex(p.period, Math.floor(Date.now() / 1000)) + n - 1;
  return t("co.summary", {
    price: p.priceUsdt, period: periodWord(p.period), n,
    total: usdt(BigInt(p.price) * BigInt(n)), end: fmtDate(periodStart(p.period, last + 1)),
  });
}

function render() {
  const v = $("#view");
  if (!plan) return;
  const p = plan;
  const addr = walletAddress();
  if (done) {
    v.innerHTML = `<div class="card"><h3>${esc(t("co.done"))}</h3><p><b>${esc(p.name)}</b> · ${esc(p.priceUsdt)} USDT / ${esc(periodWord(p.period))}</p>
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
  let usdtLine = "";
  try {
    const b = await balances(addr);
    $("#co-bal").textContent = `${b.usdtText} USDT · ${b.celoText} CELO`;
    if (b.usdt < BigInt(plan.price)) usdtLine = t("co.usdt.short", { price: plan.priceUsdt });
  } catch {
    $("#co-bal").textContent = "—";
  }
  const show = (celoLine: string, celoOk: boolean) =>
    status(need, [usdtLine, celoLine].filter(Boolean).join("\n"), usdtLine || !celoOk ? "err" : "ok");
  status(need, [usdtLine, t("co.need.pricing")].filter(Boolean).join("\n"), usdtLine ? "err" : "info");
  try {
    const q = await quoteGrant(plan, periods);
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
      try {
        const r = await subscribe(p, periods, (s) => status(st, t(s === "grant" ? "co.s.grant" : s === "sub" ? "co.s.sub" : "co.s.save")));
        done = { txHash: r.txHash, telegramLink: r.telegramLink };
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
  document.title = `${plan.name} — Recurra`;
  onLang(render);
  render();
}
