// /app: Dashboard, Plans (merchant), Subscriptions (subscriber), Profile, Help.
import { parseUnits, isAddress, type Address, type Hex } from "viem";
import {
  $, esc, keep, prose, short, scanTx, scanAddr, addrLink, fmtDate, fmtDateTime, periodWord, status, busy, copy, api, cfg,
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
const STATUS: Record<string, string> = { active: "running", grace: "payment failing", paused: "paused", cancelled: "cancelled", ended: "ended" };
const badge = (s: string) => {
  const cls = s === "active" ? "ok" : s === "grace" ? "warn" : s === "paused" || s === "cancelled" ? "bad" : "";
  return `<span class="badge ${cls}">${esc(STATUS[s] ?? s)}</span>`;
};
const planPrice = (p: ApiPlan) => `${keep(`${p.priceUsdt} USDT / `)}${periodWord(p.period)}`;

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
    <h3>Connect a wallet</h3><p>${prose("A smart wallet, secured on this device by your passkey. Nobody else holds a key. Built with: Altana, Celo.")}</p>
    <div class="row" style="margin-top:14px">
      <button class="btn" id="w-create">Create wallet</button>
      <button class="btn ghost" id="w-recover">I already have a wallet</button>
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
  $("#w-create")?.addEventListener("click", go(createWallet, "Creating your wallet — confirm the passkey…"));
  $("#w-recover")?.addEventListener("click", go(recoverWallet, "Pick your wallet's passkey…"));
}

// ---------- dashboard ----------
function merchantBlock(m: WalletView["merchant"]): string {
  const recent = m.recent.length
    ? m.recent.map((c) => `<li><span>${esc(fmtDate(c.at / 1000))} ${keep(` · ${c.planName ?? ""}`)}<br><span class="muted small mono" translate="no">${esc(short(c.wallet))}</span></span><span class="r">${keep(`+${usdt(c.amount)} USDT`)}<br><a class="small" href="${scanTx(c.txHash)}" target="_blank" rel="noopener" translate="no">tx</a></span></li>`).join("")
    : `<li class="muted">Nothing yet.</li>`;
  const upcoming = m.upcoming.length
    ? m.upcoming.map((u) => `<li><span>${esc(fmtDate(u.at))} ${keep(` · ${u.planName}`)}<br><span class="muted small mono" translate="no">${esc(short(u.wallet))}</span></span><span class="r">${keep(`${usdt(u.amount)} USDT`)}<br>${badge(u.status)}</span></li>`).join("")
    : `<li class="muted">Nothing yet.</li>`;
  return `<div class="kpis">
      <div class="card kpi"><div class="v" translate="no">${esc(m.revenueThisMonth)}</div><div class="l">${prose("Revenue this month (USDT)")}</div></div>
      <div class="card kpi"><div class="v">${m.activeSubscribers}</div><div class="l">Active subscribers</div></div>
    </div>
    <div class="grid g2" style="margin-top:12px">
      <div class="card"><h3>Recent payments</h3><ul class="list">${recent}</ul></div>
      <div class="card"><h3>Upcoming payments</h3><ul class="list">${upcoming}</ul></div>
    </div>`;
}

async function renderDashboard(): Promise<string> {
  const d = await load();
  const lookupForm = `<div class="card"><label for="lk">Look up a merchant address</label>
    <div class="row"><input id="lk" translate="no" placeholder="0x…" style="flex:1;min-width:220px" value="${esc(lookup?.wallet ?? "")}"><button class="btn ghost" id="lk-go">View</button></div>
    ${lookup ? `<div style="margin-top:14px">${lookup.merchant.plans.length ? merchantBlock(lookup.merchant) : `<p class="muted">Nothing yet.</p>`}</div>` : ""}</div>`;
  if (!d) return `<h1 class="page-title">Dashboard</h1><div class="stack">${walletPrompt()}${lookupForm}</div>`;
  const live = d.subscriptions.filter((s) => s.status !== "cancelled" && s.status !== "ended");
  const subs = live.length
    ? `<ul class="list">${live.map((s) => `<li><span><b>${keep(s.plan.name)}</b><br><span class="muted small">${planPrice(s.plan)}</span></span><span class="r">${badge(s.status)}<br><span class="small muted">${s.nextChargeAt ? `Next payment: ${esc(fmtDate(s.nextChargeAt))}` : ""}</span></span></li>`).join("")}</ul>`
    : `<p class="muted">No subscriptions yet. <a href="/s/1">Try the demo plan</a></p>`;
  return `<h1 class="page-title">Dashboard</h1><div class="stack">
    <div class="card"><h3>Your subscriptions</h3>${subs}</div>
    ${d.merchant.plans.length ? `<div><h2 class="page-title" style="font-size:1.1rem">As a merchant</h2>${merchantBlock(d.merchant)}</div>` : ""}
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
// Plan fields are translate="no": a machine-translated description must never be saved on-chain.
async function renderPlans(): Promise<string> {
  const d = await load();
  if (!d) return `<h1 class="page-title">Plans</h1>${walletPrompt()}`;
  const me = d.wallet.toLowerCase();
  const plans = d.merchant.plans;
  // The app host, not location.origin: the app also runs on the original *.vercel.app host.
  const link = (p: ApiPlan) => `${cfg.appUrl}/s/${p.id}`;
  const cards = plans.length
    ? plans.map((p) => {
        const editable = p.owner.toLowerCase() === me;
        return `<div class="card" data-plan="${p.id}">
          <div class="row" style="justify-content:space-between"><h3 style="margin:0">${keep(p.name)}</h3><span class="badge ${p.active ? "ok" : "bad"}">${p.active ? "open" : "paused"}</span></div>
          <p class="small">${planPrice(p)} · Payout address:${addrLink(p.payout)}</p>
          <label>Checkout link</label>
          <div class="row"><input readonly value="${esc(link(p))}" style="flex:1;min-width:200px"><button class="btn ghost sm" data-copy="${esc(link(p))}">Copy</button><a class="btn ghost sm" href="/s/${p.id}">↗</a></div>
          ${editable ? `
          <label>Name</label><input class="e-name" translate="no" maxlength="64" value="${esc(p.name)}">
          <label>Description</label><textarea class="e-desc" translate="no" maxlength="280">${esc(p.description)}</textarea>
          <div class="row" style="margin-top:12px"><button class="btn sm e-save">Save changes</button><button class="btn ghost sm e-toggle">${p.active ? "Pause sign-ups and payments" : "Re-open"}</button></div>
          <div class="status hidden e-status"></div>` : ""}
        </div>`;
      }).join("")
    : `<p class="muted">You have no plans yet.</p>`;
  return `<h1 class="page-title">Your subscription plans</h1><div class="stack">${cards}
    <div class="card"><h3>Create a subscription plan</h3>
      <label for="p-name">Name</label><input id="p-name" maxlength="64" translate="no" placeholder="My Alpha">
      <label for="p-desc">Description</label><textarea id="p-desc" translate="no" maxlength="280"></textarea>
      <div class="grid g2"><div><label for="p-price">${prose("Price (USDT)")}</label><input id="p-price" type="number" min="0.01" step="0.01" value="1" inputmode="decimal"></div>
      <div><label for="p-period">Billing period</label><select id="p-period"><option value="1">Monthly</option><option value="0">Weekly</option></select></div></div>
      <label for="p-payout">Payout address</label><input id="p-payout" class="mono" value="${esc(d.wallet)}">
      <p class="small muted">Payments go here. The price and the payout address can't change later — a new price is a new plan.</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="p-create">Create subscription plan</button></div>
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
        status(st!, "Confirm with your passkey…");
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
      status(st, "Confirm with your passkey…");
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
  if (!d) return `<h1 class="page-title">Subscriptions</h1>${walletPrompt()}`;
  if (!d.subscriptions.length) return `<h1 class="page-title">Subscriptions</h1><p class="muted">You're not subscribed to anything yet. <a href="/s/1">Try the demo plan</a></p>`;
  const cards = d.subscriptions
    .sort((a, b) => b.id - a.id)
    .map((s) => {
      const cap = s.permissions.spend?.find((x) => x.token?.toLowerCase() === cfg.usdt.toLowerCase());
      const capText = cap ? `${keep(`${usdt(cap.limit)} USDT / `)}${esc(cap.period)}` : "—";
      const live = s.status === "active" || s.status === "grace" || s.status === "paused";
      const history = s.charges.length
        ? s.charges.map((c) => `<li><span>${esc(fmtDate(c.at / 1000))}</span><span class="r" translate="no">${esc(usdt(c.amount))} USDT · <a href="${scanTx(c.txHash)}" target="_blank" rel="noopener">tx</a></span></li>`).join("")
        : `<li class="muted">Nothing yet.</li>`;
      return `<div class="card" data-sub="${s.id}">
        <div class="row" style="justify-content:space-between"><h3 style="margin:0">${keep(s.plan.name)}</h3>${badge(s.status)}</div>
        <p class="small">${planPrice(s.plan)}${keep(` · #${s.id}`)}</p>
        <dl class="kv">
          <dt>Next payment</dt><dd>${s.nextChargeAt ? esc(fmtDate(s.nextChargeAt)) : "—"}</dd>
          <dt>Last period ends</dt><dd>${esc(fmtDate(s.endsAt - 1))}</dd>
          <dt>Spending cap</dt><dd>${capText}</dd>
          <dt>Allowed function</dt><dd translate="no"><code>RecurraBilling.pay</code> ·${addrLink(cfg.billing)}</dd>
          <dt>Key expires</dt><dd>${esc(fmtDateTime(s.sessionExpiry))}</dd>
          <dt>Payout address</dt><dd>${addrLink(s.plan.payout)}</dd>
        </dl>
        ${s.lastError ? `<p class="small" style="color:var(--red)">${prose(s.lastError)}</p>` : ""}
        <details><summary>Payments (${s.charges.length})</summary><ul class="list">${history}</ul></details>
        ${live ? `<div class="row s-actions" style="margin-top:12px">${s.status !== "active" ? `<button class="btn sm s-resume">Resume</button>` : ""}<button class="btn danger sm s-cancel">Cancel (revoke key)</button></div>
        <div class="s-confirm hidden" style="margin-top:14px"><p>Cancel this subscription? One transaction revokes the key granted to the${keep(" agent.")}</p>
          <div class="row" style="margin-top:12px"><button class="btn danger sm s-yes">Yes, revoke the key</button><button class="btn ghost sm s-no">Keep the subscription</button></div></div>` : ""}
        <div class="status hidden s-status"></div>
      </div>`;
    })
    .join("");
  return `<h1 class="page-title">Subscriptions</h1><div class="stack">${cards}</div>`;
}
function bindSubs() {
  bindWalletPrompt();
  document.querySelectorAll<HTMLElement>("[data-sub]").forEach((card) => {
    const id = Number(card.dataset.sub);
    const s = data?.subscriptions.find((x) => x.id === id);
    const st = card.querySelector<HTMLElement>(".s-status")!;
    // Asked in the page, not with confirm(): browsers don't translate their own dialogs.
    const ask = (on: boolean) => {
      card.querySelector(".s-actions")!.classList.toggle("hidden", on);
      card.querySelector(".s-confirm")!.classList.toggle("hidden", !on);
      card.querySelector<HTMLButtonElement>(on ? ".s-no" : ".s-cancel")!.focus();
    };
    card.querySelector(".s-cancel")?.addEventListener("click", () => ask(true));
    card.querySelector(".s-no")?.addEventListener("click", () => ask(false));
    card.querySelector<HTMLButtonElement>(".s-yes")?.addEventListener("click", (ev) =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        if (!s) return;
        status(st, "Confirm with your passkey…");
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
  if (!addr) return `<h1 class="page-title">Profile</h1><div class="stack">${walletPrompt()}</div>`;
  return `<h1 class="page-title">Profile</h1><div class="stack">
    <div class="card"><h3>Wallet</h3>
      <div class="row"><code translate="no" style="flex:1;min-width:0">${esc(addr)}</code><button class="btn ghost sm" id="pf-copy">Copy</button></div>
      <p class="small"><a href="${scanAddr(addr)}" target="_blank" rel="noopener" translate="no">celoscan</a></p>
      <p>Wallet balance:<span id="pf-bal" translate="no"> …</span> <button class="btn ghost sm" id="pf-ref">↻</button></p>
    </div>
    <div class="card"><h3>${prose("Notifications: Telegram")}</h3><p>Get a message for every charge, failed payment and new subscriber.</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="pf-tg">${prose("Connect Telegram")}</button></div><div id="pf-tg-status" class="status hidden"></div></div>
    <div class="card"><button class="btn danger sm" id="pf-forget">Forget this wallet on this device</button></div>
  </div>`;
}
function bindProfile() {
  bindWalletPrompt();
  const addr = walletAddress();
  if (!addr) return;
  const bal = async () => {
    try {
      const b = await balances(addr);
      $("#pf-bal").textContent = ` ${b.usdtText} USDT · ${b.celoText} CELO`;
    } catch {
      $("#pf-bal").textContent = " —";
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
const FAQ = [
  ["What does it cost to start?", "Each new key has a one-time registration fee: $0.50. A new wallet registers two keys: ~20 CELO. Each further subscription registers one key: ~9.5 CELO. Every payment also has a small relay fee. All fees are paid in CELO. The registration fee is charged by Altana KeyStore."],
  ["What do I need in my wallet?", "For the plan price: USDT. For the fees above: CELO. Send both from your own exchange account or wallet. Network: Celo."],
  ["How do I cancel a subscription?", "Subscriptions → Cancel. One transaction revokes the key granted to the agent. After that, nobody can charge that subscription."],
  ["Can the merchant raise the price?", "No. A plan's price and payout address are fixed on-chain. A new price is a new plan you'd have to subscribe to yourself."],
  ["What if a payment fails?", "The payment is tried again every day for 3 days and you get reminders, then the subscription is paused. A missed week or month is never charged later."],
];
function renderHelp(): string {
  const qa = FAQ.map(([q, a]) => `<details><summary>${prose(q)}</summary><p>${prose(a)}</p></details>`).join("");
  return `<h1 class="page-title">FAQ</h1><div class="stack">${qa}
    <div class="card"><h3>Contact</h3>
      <p translate="no">X: <a href="https://x.com/itsjusttu_" target="_blank" rel="noopener" translate="no">@itsjusttu_</a> · ${keep("Telegram: ")}<a href="https://t.me/itsjusttu" target="_blank" rel="noopener" translate="no">@itsjusttu</a></p></div></div>`;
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
    view().innerHTML = `<p class="status err">${prose(explain(e))}</p><button class="btn ghost" id="retry">Refresh</button>`;
    $("#retry").addEventListener("click", () => {
      data = null;
      void render();
    });
  }
}

export function startApp() {
  window.addEventListener("hashchange", () => void render());
  void render();
}
