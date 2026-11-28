// /app: Dashboard, Plans (merchant), Subscriptions (subscriber), Profile, Help.
import { parseUnits, isAddress, type Address, type Hex } from "viem";
import {
  $, esc, short, scanTx, scanAddr, fmtDate, fmtDateTime, periodWord, status, busy, copy, api, t, onLang, setLang, getLang, cfg,
  type ApiPlan,
} from "./core.js";
import { walletAddress, createWallet, recoverWallet, forgetWallet, balances, explain, cancel, createPlan, updatePlan } from "./wallet.js";

type Charge = { at: number; subId: number; planId: number; wallet: string; period: number; amount: string; txHash: string; planName?: string };
type SubView = {
  id: number; status: string; lastError?: string; plan: ApiPlan; keyHash: string; lastPaid: number; lastPeriod: number;
  nextChargeAt: number | null; endsAt: number; sessionExpiry: number; sessionPublicKey: Hex;
  permissions: { calls?: { to?: string; signature?: string }[]; spend?: { limit: string; period: string; token?: string }[] };
  charges: Charge[];
};
type WalletView = {
  wallet: string;
  subscriptions: SubView[];
  merchant: { plans: ApiPlan[]; revenueThisMonth: string; activeSubscribers: number; recent: Charge[]; upcoming: { subId: number; planName: string; wallet: string; at: number; amount: string; status: string }[] };
};

const TABS = ["dashboard", "plans", "subscriptions", "profile", "help"] as const;
type Tab = (typeof TABS)[number];
const view = () => $("#view");
const usdt = (base: string) => {
  const n = BigInt(base);
  const whole = n / 1_000_000n, frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};
const badge = (s: string) => {
  const cls = s === "active" ? "ok" : s === "grace" ? "warn" : s === "paused" || s === "cancelled" ? "bad" : "";
  return `<span class="badge ${cls}">${esc(t(`subs.status.${s}` as any))}</span>`;
};
const planPrice = (p: ApiPlan) => `${esc(p.priceUsdt)} USDT / ${esc(periodWord(p.period))}`;

let data: WalletView | null = null;
let lookup: WalletView | null = null;

async function load(force = false) {
  const addr = walletAddress();
  if (!addr) return (data = null);
  if (!data || force) data = await api<WalletView>(`/api/wallet/${addr}`);
  return data;
}

// ---------- no wallet ----------
function walletPrompt(): string {
  return `<div class="card">
    <h3>${esc(t("wallet.none.t"))}</h3><p>${esc(t("wallet.none.d"))}</p>
    <div class="row" style="margin-top:14px">
      <button class="btn" id="w-create">${esc(t("wallet.create"))}</button>
      <button class="btn ghost" id="w-recover">${esc(t("wallet.recover"))}</button>
    </div><div id="w-status" class="status hidden"></div></div>`;
}
function bindWalletPrompt() {
  const go = (fn: () => Promise<void>, msg: string) => (ev: Event) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      status($("#w-status"), msg);
      try {
        await fn();
        data = null;
        await render();
      } catch (e) {
        status($("#w-status"), explain(e), "err");
      }
    });
  $("#w-create")?.addEventListener("click", go(createWallet, t("wallet.creating")));
  $("#w-recover")?.addEventListener("click", go(recoverWallet, t("wallet.recovering")));
}

// ---------- dashboard ----------
function merchantBlock(m: WalletView["merchant"]): string {
  const recent = m.recent.length
    ? m.recent.map((c) => `<li><span>${esc(fmtDate(c.at / 1000))} · ${esc(c.planName ?? "")}<br><span class="muted small mono">${esc(short(c.wallet))}</span></span><span class="r">+${esc(usdt(c.amount))} USDT<br><a class="small" href="${scanTx(c.txHash)}" target="_blank" rel="noopener">tx</a></span></li>`).join("")
    : `<li class="muted">${esc(t("dash.nothing"))}</li>`;
  const upcoming = m.upcoming.length
    ? m.upcoming.map((u) => `<li><span>${esc(fmtDate(u.at))} · ${esc(u.planName)}<br><span class="muted small mono">${esc(short(u.wallet))}</span></span><span class="r">${esc(usdt(u.amount))} USDT<br>${badge(u.status)}</span></li>`).join("")
    : `<li class="muted">${esc(t("dash.nothing"))}</li>`;
  return `<div class="kpis">
      <div class="card kpi"><div class="v">${esc(m.revenueThisMonth)}</div><div class="l">${esc(t("dash.revenue"))} (USDT)</div></div>
      <div class="card kpi"><div class="v">${m.activeSubscribers}</div><div class="l">${esc(t("dash.subscribers"))}</div></div>
    </div>
    <div class="grid g2" style="margin-top:12px">
      <div class="card"><h3>${esc(t("dash.recent"))}</h3><ul class="list">${recent}</ul></div>
      <div class="card"><h3>${esc(t("dash.upcoming"))}</h3><ul class="list">${upcoming}</ul></div>
    </div>`;
}

async function renderDashboard(): Promise<string> {
  const d = await load();
  const lookupForm = `<div class="card"><label for="lk">${esc(t("dash.lookup"))}</label>
    <div class="row"><input id="lk" placeholder="0x…" style="flex:1;min-width:220px" value="${esc(lookup?.wallet ?? "")}"><button class="btn ghost" id="lk-go">${esc(t("dash.lookup.go"))}</button></div>
    ${lookup ? `<div style="margin-top:14px">${lookup.merchant.plans.length ? merchantBlock(lookup.merchant) : `<p class="muted">${esc(t("dash.nothing"))}</p>`}</div>` : ""}</div>`;
  if (!d) return `<h1 class="page-title">${esc(t("tab.dashboard"))}</h1><div class="stack">${walletPrompt()}${lookupForm}</div>`;
  const live = d.subscriptions.filter((s) => s.status !== "cancelled" && s.status !== "ended");
  const subs = live.length
    ? `<ul class="list">${live.map((s) => `<li><span><b>${esc(s.plan.name)}</b><br><span class="muted small">${planPrice(s.plan)}</span></span><span class="r">${badge(s.status)}<br><span class="small muted">${s.nextChargeAt ? `${esc(t("subs.next"))}: ${esc(fmtDate(s.nextChargeAt))}` : ""}</span></span></li>`).join("")}</ul>`
    : `<p class="muted">${esc(t("dash.sub.none"))} <a href="/s/1">${esc(t("hero.demo"))}</a></p>`;
  return `<h1 class="page-title">${esc(t("tab.dashboard"))}</h1><div class="stack">
    <div class="card"><h3>${esc(t("dash.sub.title"))}</h3>${subs}</div>
    ${d.merchant.plans.length ? `<div><h2 class="page-title" style="font-size:1.1rem">${esc(t("dash.merchant.title"))}</h2>${merchantBlock(d.merchant)}</div>` : ""}
    ${lookupForm}</div>`;
}
function bindDashboard() {
  bindWalletPrompt();
  $("#lk-go")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const a = $<HTMLInputElement>("#lk").value.trim();
      if (!isAddress(a)) return;
      lookup = await api<WalletView>(`/api/wallet/${a}`);
      await render();
    }),
  );
}

// ---------- plans ----------
async function renderPlans(): Promise<string> {
  const d = await load();
  if (!d) return `<h1 class="page-title">${esc(t("tab.plans"))}</h1>${walletPrompt()}`;
  const me = d.wallet.toLowerCase();
  const plans = d.merchant.plans;
  // Canonical domain, not location.origin: the app also runs on the old *.vercel.app host.
  const link = (p: ApiPlan) => `${cfg.publicUrl}/s/${p.id}`;
  const cards = plans.length
    ? plans.map((p) => {
        const editable = p.owner.toLowerCase() === me;
        return `<div class="card" data-plan="${p.id}">
          <div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(p.name)}</h3><span class="badge ${p.active ? "ok" : "bad"}">${esc(t(p.active ? "plans.active" : "plans.paused"))}</span></div>
          <p class="small">${planPrice(p)} · ${esc(t("plans.payout"))}: <a class="mono" href="${scanAddr(p.payout)}" target="_blank" rel="noopener">${esc(short(p.payout))}</a></p>
          <label>${esc(t("plans.link"))}</label>
          <div class="row"><input readonly value="${esc(link(p))}" style="flex:1;min-width:200px"><button class="btn ghost sm" data-copy="${esc(link(p))}">${esc(t("wallet.copy"))}</button><a class="btn ghost sm" href="/s/${p.id}">↗</a></div>
          ${editable ? `
          <label>${esc(t("plans.name"))}</label><input class="e-name" maxlength="64" value="${esc(p.name)}">
          <label>${esc(t("plans.desc"))}</label><textarea class="e-desc" maxlength="280">${esc(p.description)}</textarea>
          <div class="row" style="margin-top:12px"><button class="btn sm e-save">${esc(t("plans.edit"))}</button><button class="btn ghost sm e-toggle">${esc(t(p.active ? "plans.pause" : "plans.resume"))}</button></div>
          <div class="status hidden e-status"></div>` : ""}
        </div>`;
      }).join("")
    : `<p class="muted">${esc(t("plans.none"))}</p>`;
  return `<h1 class="page-title">${esc(t("plans.mine"))}</h1><div class="stack">${cards}
    <div class="card"><h3>${esc(t("plans.create"))}</h3>
      <label for="p-name">${esc(t("plans.name"))}</label><input id="p-name" maxlength="64" placeholder="My Alpha">
      <label for="p-desc">${esc(t("plans.desc"))}</label><textarea id="p-desc" maxlength="280"></textarea>
      <div class="grid g2"><div><label for="p-price">${esc(t("plans.price"))}</label><input id="p-price" type="number" min="0.01" step="0.01" value="1" inputmode="decimal"></div>
      <div><label for="p-period">${esc(t("plans.period"))}</label><select id="p-period"><option value="1">${esc(t("plans.month"))}</option><option value="0">${esc(t("plans.week"))}</option></select></div></div>
      <label for="p-payout">${esc(t("plans.payout"))}</label><input id="p-payout" class="mono" value="${esc(d.wallet)}">
      <p class="small muted">${esc(t("plans.payout.hint"))}</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="p-create">${esc(t("plans.submit"))}</button></div>
      <div id="p-status" class="status hidden"></div>
    </div></div>`;
}
function bindPlans() {
  bindWalletPrompt();
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => b.addEventListener("click", () => copy(b, b.dataset.copy!)));
  const after = async () => {
    await api("/api/plans/refresh", { method: "POST", body: "{}" });
    data = null;
    await render();
  };
  document.querySelectorAll<HTMLElement>("[data-plan]").forEach((card) => {
    const id = Number(card.dataset.plan);
    const plan = data?.merchant.plans.find((p) => p.id === id);
    const st = card.querySelector<HTMLElement>(".e-status");
    const run = (btn: HTMLButtonElement, active: boolean) =>
      busy(btn, async () => {
        status(st!, t("plans.signing"));
        try {
          const name = card.querySelector<HTMLInputElement>(".e-name")!.value.trim();
          const desc = card.querySelector<HTMLTextAreaElement>(".e-desc")!.value.trim();
          const tx = await updatePlan(id, name, desc, active);
          status(st!, `✅ tx ${short(tx)}`, "ok");
          await after();
        } catch (e) {
          status(st!, explain(e), "err");
        }
      });
    card.querySelector<HTMLButtonElement>(".e-save")?.addEventListener("click", (ev) => run(ev.currentTarget as HTMLButtonElement, !!plan?.active));
    card.querySelector<HTMLButtonElement>(".e-toggle")?.addEventListener("click", (ev) => run(ev.currentTarget as HTMLButtonElement, !plan?.active));
  });
  $("#p-create")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const st = $("#p-status");
      const name = $<HTMLInputElement>("#p-name").value.trim();
      const description = $<HTMLTextAreaElement>("#p-desc").value.trim();
      const priceText = $<HTMLInputElement>("#p-price").value.trim();
      const payout = $<HTMLInputElement>("#p-payout").value.trim();
      if (!name || name.length > 64 || !/^\d+(\.\d{1,6})?$/.test(priceText) || Number(priceText) <= 0 || !isAddress(payout))
        return status(st, "Check name, price and payout address.", "err");
      status(st, t("plans.signing"));
      try {
        const tx = await createPlan({ payout: payout as Address, priceBase: parseUnits(priceText, 6), period: Number($<HTMLSelectElement>("#p-period").value) as 0 | 1, name, description });
        status(st, `✅ tx ${short(tx)}`, "ok");
        await after();
      } catch (e) {
        status(st, explain(e), "err");
      }
    }),
  );
}

// ---------- subscriptions ----------
async function renderSubs(): Promise<string> {
  const d = await load();
  if (!d) return `<h1 class="page-title">${esc(t("tab.subs"))}</h1>${walletPrompt()}`;
  if (!d.subscriptions.length) return `<h1 class="page-title">${esc(t("tab.subs"))}</h1><p class="muted">${esc(t("subs.none"))} <a href="/s/1">${esc(t("hero.demo"))}</a></p>`;
  const cards = d.subscriptions
    .sort((a, b) => b.id - a.id)
    .map((s) => {
      const cap = s.permissions.spend?.find((x) => x.token?.toLowerCase() === cfg.usdt.toLowerCase());
      const capText = cap ? `${usdt(cap.limit)} USDT / ${cap.period}` : "—";
      const live = s.status === "active" || s.status === "grace" || s.status === "paused";
      const history = s.charges.length
        ? s.charges.map((c) => `<li><span>${esc(fmtDate(c.at / 1000))}</span><span class="r">${esc(usdt(c.amount))} USDT · <a href="${scanTx(c.txHash)}" target="_blank" rel="noopener">tx</a></span></li>`).join("")
        : `<li class="muted">${esc(t("dash.nothing"))}</li>`;
      return `<div class="card" data-sub="${s.id}">
        <div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(s.plan.name)}</h3>${badge(s.status)}</div>
        <p class="small">${planPrice(s.plan)} · #${s.id}</p>
        <dl class="kv">
          <dt>${esc(t("subs.next"))}</dt><dd>${s.nextChargeAt ? esc(fmtDate(s.nextChargeAt)) : "—"}</dd>
          <dt>${esc(t("subs.ends"))}</dt><dd>${esc(fmtDate(s.endsAt - 1))}</dd>
          <dt>${esc(t("subs.cap"))}</dt><dd>${esc(capText)}</dd>
          <dt>${esc(t("subs.allow"))}</dt><dd><code>RecurraBilling.pay</code> · <a class="mono" href="${scanAddr(cfg.billing)}" target="_blank" rel="noopener">${esc(short(cfg.billing))}</a></dd>
          <dt>${esc(t("subs.expiry"))}</dt><dd>${esc(fmtDateTime(s.sessionExpiry))}</dd>
          <dt>${esc(t("plans.payout"))}</dt><dd><a class="mono" href="${scanAddr(s.plan.payout)}" target="_blank" rel="noopener">${esc(short(s.plan.payout))}</a></dd>
        </dl>
        ${s.lastError ? `<p class="small" style="color:var(--red)">${esc(s.lastError)}</p>` : ""}
        <details><summary>${esc(t("subs.history"))} (${s.charges.length})</summary><ul class="list">${history}</ul></details>
        ${live ? `<div class="row" style="margin-top:12px">${s.status !== "active" ? `<button class="btn sm s-resume">${esc(t("subs.resume"))}</button>` : ""}<button class="btn danger sm s-cancel">${esc(t("subs.cancel"))}</button></div>` : ""}
        <div class="status hidden s-status"></div>
      </div>`;
    })
    .join("");
  return `<h1 class="page-title">${esc(t("tab.subs"))}</h1><div class="stack">${cards}</div>`;
}
function bindSubs() {
  bindWalletPrompt();
  document.querySelectorAll<HTMLElement>("[data-sub]").forEach((card) => {
    const id = Number(card.dataset.sub);
    const s = data?.subscriptions.find((x) => x.id === id);
    const st = card.querySelector<HTMLElement>(".s-status")!;
    card.querySelector<HTMLButtonElement>(".s-cancel")?.addEventListener("click", (ev) =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        if (!s || !confirm(t("subs.cancel.confirm"))) return;
        status(st, t("plans.signing"));
        try {
          const tx = await cancel(s.sessionPublicKey);
          await api(`/api/subscriptions/${id}/sync`, { method: "POST", body: "{}" });
          status(st, `✅ ${tx ? `tx ${short(tx)}` : ""}`, "ok");
          data = null;
          await render();
        } catch (e) {
          status(st, explain(e), "err");
        }
      }),
    );
    card.querySelector<HTMLButtonElement>(".s-resume")?.addEventListener("click", (ev) =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        await api(`/api/subscriptions/${id}/resume`, { method: "POST", body: "{}" });
        data = null;
        await render();
      }),
    );
  });
}

// ---------- profile ----------
async function renderProfile(): Promise<string> {
  const addr = walletAddress();
  const langSel = `<label for="lang-sel">${esc(t("profile.lang"))}</label><select id="lang-sel"><option value="en"${getLang() === "en" ? " selected" : ""}>English</option><option value="vi"${getLang() === "vi" ? " selected" : ""}>Tiếng Việt</option></select>`;
  if (!addr) return `<h1 class="page-title">${esc(t("tab.profile"))}</h1><div class="stack">${walletPrompt()}<div class="card">${langSel}</div></div>`;
  return `<h1 class="page-title">${esc(t("tab.profile"))}</h1><div class="stack">
    <div class="card"><h3>${esc(t("wallet.address"))}</h3>
      <div class="row"><code style="flex:1">${esc(addr)}</code><button class="btn ghost sm" id="pf-copy">${esc(t("wallet.copy"))}</button></div>
      <p class="small"><a href="${scanAddr(addr)}" target="_blank" rel="noopener">celoscan</a></p>
      <p>${esc(t("wallet.balance"))}: <span id="pf-bal">…</span> <button class="btn ghost sm" id="pf-ref">↻</button></p>
    </div>
    <div class="card"><h3>${esc(t("profile.telegram"))}</h3><p>${esc(t("profile.telegram.d"))}</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="pf-tg">${esc(t("profile.telegram.btn"))}</button></div><div id="pf-tg-status" class="status hidden"></div></div>
    <div class="card">${langSel}</div>
    <div class="card"><button class="btn danger sm" id="pf-forget">${esc(t("wallet.forget"))}</button></div>
  </div>`;
}
function bindProfile() {
  bindWalletPrompt();
  $("#lang-sel")?.addEventListener("change", (ev) => setLang((ev.target as HTMLSelectElement).value as "en" | "vi"));
  const addr = walletAddress();
  if (!addr) return;
  const bal = async () => {
    try {
      const b = await balances(addr);
      $("#pf-bal").textContent = `${b.usdtText} USDT · ${b.celoText} CELO`;
    } catch {
      $("#pf-bal").textContent = "—";
    }
  };
  void bal();
  $("#pf-ref").addEventListener("click", () => void bal());
  $("#pf-copy").addEventListener("click", (ev) => copy(ev.currentTarget as HTMLElement, addr));
  $("#pf-tg").addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      try {
        const { link } = await api<{ link: string }>("/api/telegram/link", { method: "POST", body: JSON.stringify({ wallet: addr }) });
        window.open(link, "_blank", "noopener");
      } catch (e) {
        status($("#pf-tg-status"), explain(e), "err");
      }
    }),
  );
  $("#pf-forget").addEventListener("click", () => {
    forgetWallet();
    data = null;
    void render();
  });
}

// ---------- help ----------
function renderHelp(): string {
  const qa = [1, 2, 3, 4, 5].map((n) => `<details><summary>${esc(t(`help.q${n}` as any))}</summary><p>${esc(t(`help.a${n}` as any))}</p></details>`).join("");
  return `<h1 class="page-title">${esc(t("help.faq"))}</h1><div class="stack">${qa}
    <div class="card"><h3>${esc(t("help.contact"))}</h3>
      <p>X: <a href="https://x.com/itsjusttu_" target="_blank" rel="noopener">@itsjusttu_</a> · Telegram: <a href="https://t.me/itsjusttu" target="_blank" rel="noopener">@itsjusttu</a></p></div></div>`;
}

// ---------- router ----------
const current = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : "dashboard";
};

async function render() {
  const tab = current();
  document.querySelectorAll<HTMLAnchorElement>("[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
  try {
    const html =
      tab === "dashboard" ? await renderDashboard()
      : tab === "plans" ? await renderPlans()
      : tab === "subscriptions" ? await renderSubs()
      : tab === "profile" ? await renderProfile()
      : renderHelp();
    if (tab !== current()) return; // navigated away while loading
    view().innerHTML = html;
    ({ dashboard: bindDashboard, plans: bindPlans, subscriptions: bindSubs, profile: bindProfile, help: () => {} })[tab]();
  } catch (e) {
    view().innerHTML = `<p class="status err">${esc(explain(e))}</p><button class="btn ghost" id="retry">${esc(t("common.refresh"))}</button>`;
    $("#retry").addEventListener("click", () => {
      data = null;
      void render();
    });
  }
}

export function startApp() {
  window.addEventListener("hashchange", () => void render());
  onLang(() => void render());
  void render();
}
