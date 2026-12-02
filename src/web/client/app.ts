// /app: Dashboard, Plans (merchant), Subscriptions (subscriber), Profile, Help.
import { parseUnits, formatUnits, isAddress, type Address, type Hex } from "viem";
import { ICON, skeleton } from "../parts.js";
import { $, esc, keep, prose, short, scanAddr, scanTx, addrLink, fmtDate, periodWord, busy, api, cfg, type ApiPlan } from "./core.js";
import { walletAddress, forgetWallet, balances, cancel, createPlan, updatePlan } from "./wallet.js";
import {
  usdt, fmtTimeUTC, friendly, say, problem, ext, txLink, addrText, fullAddr, chip, badge, copyButton, copyIcon, renderMe, showBalances,
  walletPrompt, bindWalletButtons, rail, paymentsChart,
} from "./ui.js";

type Charge = { at: number; subId: number; planId: number; wallet: string; period: number; amount: string; txHash: string; planName?: string };
type SubView = {
  id: number; status: string; lastError?: string; plan: ApiPlan; keyHash: string; grantTx?: string | null;
  revokeTx?: string | null; refusals?: { at: number; source: "revoke" | "cron"; period?: number; code: string; message: string }[]; lastPaid: number; lastPeriod: number;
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
const TITLES: Record<Tab, string> = { dashboard: "Dashboard", plans: "Plans", subscriptions: "Subscriptions", profile: "Profile", help: "Help" };
const title = (tab: Tab) => `<h1>${TITLES[tab]}</h1>`;
const view = () => $("#view");
const planPrice = (p: ApiPlan) => `${keep(`${p.priceUsdt} USDT / `)}${periodWord(p.period)}`;
const bigPrice = (p: ApiPlan) => `<p class="price"><span translate="no">${esc(p.priceUsdt)}</span><span><span translate="no">USDT / </span>${periodWord(p.period)}</span></p>`;
const isLive = (s: SubView) => s.status === "active" || s.status === "grace" || s.status === "paused";

let data: WalletView | null = null;
let lookup: WalletView | null = null;
/** Shown once, above the next page drawn: what just succeeded (drawing the page again drops status lines). */
let notice = "";
/** An error message that still says what already went through. */
const afterTx = (sent: string, e: unknown) => [sent, friendly(e)].filter(Boolean).join("\n");
const done = (text: string, tx?: string) =>
  (notice = `<div class="ticket leafy note" role="status"><div class="row between"><b>${text}</b>${tx ? txLink(tx) : ""}</div></div>`);

async function load(force = false) {
  const addr = walletAddress();
  if (!addr) return (data = null);
  if (!data || force) data = await api<WalletView>(`/api/wallet/${addr}`);
  return data;
}

const bindWalletPrompt = () =>
  bindWalletButtons(async () => {
    data = null;
    await render();
  });

/** The first rows, and the rest behind "Show more". */
function rows(items: string[], shown = 5): string {
  const list = (part: string[]) => `<ul class="list">${part.join("")}</ul>`;
  return list(items.slice(0, shown)) + (items.length > shown ? `<details class="more"><summary>Show more</summary>${list(items.slice(shown))}</details>` : "");
}
const payRow = (head: string, under: string, amount: string, right: string) =>
  `<li><div><b>${head}</b><div class="l2">${under}</div></div><div class="amt"><b translate="no">${esc(amount)}</b>${right}</div></li>`;

// ---------- dashboard ----------
function merchantBlock(m: WalletView["merchant"]): string {
  const last = m.recent[0], next = m.upcoming[0];
  const from = (wallet: string) => `<span class="mono" translate="no">${esc(short(wallet))}</span>`;
  const recent = m.recent.map((c) => payRow(esc(fmtDate(c.at / 1000)), `${keep(c.planName ?? "")}<br>${from(c.wallet)}`, `+${usdt(c.amount)} USDT`, txLink(c.txHash)));
  const upcoming = m.upcoming.map((u) => payRow(esc(fmtDate(u.at)), `${keep(u.planName)}<br>${from(u.wallet)}`, `${usdt(u.amount)} USDT`, badge(u.status)));
  const n = Math.max(4, m.revenueThisMonth.length, Math.ceil(String(m.activeSubscribers).length * 1.5));
  return `<div class="sales">
      <div class="ticket gold"><dl class="figures" style="--n:${n}">
        <div><dt>${prose("Revenue this month (USDT)")}</dt><dd translate="no">${esc(m.revenueThisMonth)}</dd></div>
        <div><dt>Active subscribers</dt><dd translate="no">${m.activeSubscribers}</dd></div>
      </dl></div>
      <div class="box">${paymentsChart(m.recent)}</div>
    </div>
    <div class="chips">
      ${chip("Latest payment", last ? esc(fmtDate(last.at / 1000)) : "No payment yet", last ? `<span class="soft small" translate="no">${esc(`${usdt(last.amount)} USDT · ${last.planName ?? ""}`)}</span>` : "")}
      ${chip("Next payment", next ? esc(fmtDate(next.at)) : "No payment scheduled", next ? `<span class="soft small" translate="no">${esc(`${usdt(next.amount)} USDT · ${next.planName}`)}</span>` : "")}
    </div>
    <div class="two">
      <div class="sect"><h3>Recent payments</h3>${recent.length ? rows(recent) : `<p class="none">No payments yet.</p>`}</div>
      <div class="sect"><h3>Upcoming payments</h3>${upcoming.length ? rows(upcoming) : `<p class="none">No payments scheduled. They appear here when someone subscribes.</p>`}</div>
    </div>`;
}

function subscriberBlock(subs: SubView[]): string {
  const live = subs.filter((s) => s.status !== "cancelled" && s.status !== "ended");
  const cards = live.map(
    (s) => `<article class="box" data-sub="${s.id}"><div class="head"><div><h3>${keep(s.plan.name)}</h3><p class="soft">${planPrice(s.plan)}</p></div>${badge(s.status)}</div>
      <div class="chips trio">
        ${chip("Spending cap", capText(s))}
        ${chip("Next payment", s.nextChargeAt ? esc(fmtDate(s.nextChargeAt)) : "No payment scheduled")}
        ${chip("Key expires", esc(fmtDate(s.sessionExpiry)))}
      </div>
      ${rail(s)}
      ${cancelUi(s)}
      <a class="text" href="#subscriptions">Show all permissions and history</a></article>`,
  );
  const history = subs.flatMap((s) => s.charges.map((c) => ({ ...c, planName: s.plan.name }))).sort((a, b) => b.at - a.at);
  return `${cards.length ? `<div class="stack">${cards.join("")}</div>` : `<div class="box empty"><p>You have no subscriptions right now.</p><a class="b solid" href="/s/1">Try the demo plan</a></div>`}
    ${subs.length ? `<div class="sect"><h3>Payment history</h3>${history.length ? rows(history.map((c) => payRow(esc(fmtDate(c.at / 1000)), keep(c.planName), `${usdt(c.amount)} USDT`, txLink(c.txHash)))) : `<p class="none">No payments yet.</p>`}</div>` : ""}`;
}

async function renderDashboard(): Promise<string> {
  const d = await load();
  const found = lookup
    ? lookup.merchant.plans.length ? merchantBlock(lookup.merchant) : `<p class="none">This address has no plans.</p>`
    : "";
  const lookupForm = `<details class="fold"${lookup ? " open" : ""}><summary>Look up a merchant</summary><div class="in sect">
      <div class="field"><label for="lk">Merchant address</label>
      <div class="row"><input id="lk" class="mono grow" translate="no" placeholder="0x…" autocomplete="off" spellcheck="false" value="${esc(lookup?.wallet ?? "")}"><button class="b line" id="lk-go">View</button></div></div>
      <div id="lk-status" class="status hidden" role="status"></div>${found}</div></details>`;
  if (!d) return `${title("dashboard")}${walletPrompt()}${lookupForm}`;
  const merchant = d.merchant.plans.length
    ? `<section class="sect"><h2>As a merchant</h2>${merchantBlock(d.merchant)}</section>`
    : "";
  return `${title("dashboard")}${merchant}
    <section class="sect"><h2>Your subscriptions</h2>${subscriberBlock(d.subscriptions)}</section>
    ${merchant ? "" : `<div class="box empty"><h3>Collect your own payments</h3><p class="soft">Create a subscription plan, then share its checkout link.</p><a class="b line" href="#plans">Create a subscription plan</a></div>`}
    ${lookupForm}`;
}
function bindDashboard() {
  bindWalletPrompt();
  bindSubs();
  $("#lk-go")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const a = $<HTMLInputElement>("#lk").value.trim();
      const st = $("#lk-status");
      if (!isAddress(a)) return say(st, "This is not a valid address. It starts with 0x and has 42 characters.", "err");
      say(st, "Loading…");
      try {
        lookup = await api<WalletView>(`/api/wallet/${a}`);
        await render();
      } catch (e) {
        say(st, friendly(e), "err");
      }
    }),
  );
}

// ---------- plans ----------
// Plan fields are translate="no": a machine-translated description must never be saved on-chain.
async function renderPlans(): Promise<string> {
  const d = await load();
  if (!d) return `${title("plans")}${walletPrompt()}`;
  const me = d.wallet.toLowerCase();
  const plans = d.merchant.plans;
  // The app host, not location.origin: the app also runs on the original *.vercel.app host.
  const link = (p: ApiPlan) => `${cfg.appUrl}/s/${p.id}`;
  const cards = plans.map((p) => {
    const editable = p.owner.toLowerCase() === me;
    return `<article class="box" data-plan="${p.id}">
      <div class="head"><div><h3>${keep(p.name)}</h3>${p.description ? `<p class="soft">${prose(p.description)}</p>` : ""}</div><span class="badge ${p.active ? "ok" : "off"}"><i></i>${p.active ? "Open" : "Paused"}</span></div>
      ${bigPrice(p)}
      <div class="field"><span class="cap">Payments go to this address</span><div class="addr">${fullAddr(p.payout)}${copyIcon(p.payout, "Copy address")}</div></div>
      <div class="field"><span class="cap">Checkout link</span><span class="mono" translate="no">${esc(link(p))}</span></div>
      <div class="row">${copyButton(link(p), "Copy checkout link")}<a class="b line sm" href="/s/${p.id}">Open</a></div>
      ${editable ? `<details class="fold"><summary>Edit this plan</summary><div class="in">
        <div class="field"><label for="e-name-${p.id}">Plan name</label><input id="e-name-${p.id}" class="e-name" translate="no" maxlength="64" value="${esc(p.name)}"></div>
        <div class="field"><label for="e-desc-${p.id}">Plan description</label><textarea id="e-desc-${p.id}" class="e-desc" translate="no" maxlength="280">${esc(p.description)}</textarea></div>
        <div class="row"><button class="b solid sm e-save">Save changes</button><button class="b line sm e-toggle">${p.active ? "Pause sign-ups and payments" : "Re-open this plan"}</button></div>
        <div class="status hidden e-status" role="status"></div></div></details>` : ""}
    </article>`;
  });
  return `${title("plans")}<div class="two">
    <section class="stack">${cards.length ? cards.join("") : `<div class="box empty"><h3>You have no plans yet</h3><p class="soft">Create your first plan here. You will get a checkout link to share.</p></div>`}</section>
    <section class="box"><h2>Create a subscription plan</h2>
      <div class="field"><label for="p-name">Plan name</label><input id="p-name" maxlength="64" translate="no" placeholder="My Alpha" autocomplete="off"></div>
      <div class="duo"><div class="field"><label for="p-price">${prose("Price (USDT)")}</label><input id="p-price" type="number" min="0.01" step="0.01" value="1" inputmode="decimal"></div>
      <div class="field"><label for="p-period">Billing period</label><select id="p-period"><option value="1">Monthly</option><option value="0">Weekly</option></select></div></div>
      <div class="chip"><span class="lbl">Payments go to this address</span><b class="adr" translate="no" id="p-to">${addrText(d.wallet)}</b><span class="soft small" id="p-mine">This is your wallet.</span></div>
      <details class="fold"><summary>Description and payment address</summary><div class="in">
        <div class="field"><label for="p-desc">Plan description (optional)</label><textarea id="p-desc" translate="no" maxlength="280"></textarea></div>
        <div class="field"><label for="p-payout">Address that gets the payments</label><input id="p-payout" class="mono" translate="no" autocomplete="off" spellcheck="false" value="${esc(d.wallet)}"></div></div></details>
      <p class="soft small">The price and this address can't change later. A new price needs a new plan.</p>
      <div id="p-status" class="status hidden" role="status"></div>
      <button class="b solid wide" id="p-create">Create subscription plan</button>
    </section></div>`;
}
function bindPlans() {
  bindWalletPrompt();
  const after = async () => {
    await api("/api/plans/refresh", { method: "POST", body: "{}" });
    data = null;
    void renderMe();
    await render();
  };
  document.querySelectorAll<HTMLElement>("[data-plan]").forEach((card) => {
    const id = Number(card.dataset.plan);
    const plan = data?.merchant.plans.find((p) => p.id === id);
    const st = card.querySelector<HTMLElement>(".e-status");
    const run = (btn: HTMLButtonElement, active: boolean) =>
      busy(btn, async () => {
        let sent = "";
        say(st!, "Confirm with your passkey…");
        try {
          const name = card.querySelector<HTMLInputElement>(".e-name")!.value.trim();
          const desc = card.querySelector<HTMLTextAreaElement>(".e-desc")!.value.trim();
          const tx = await updatePlan(id, name, desc, active);
          done("Your plan was updated.", tx);
          say(st!, (sent = `Saved. Transaction: ${short(tx)}`), "ok");
          await after();
        } catch (e) {
          say(st!, afterTx(sent, e), "err");
        }
      });
    card.querySelector<HTMLButtonElement>(".e-save")?.addEventListener("click", (ev) => run(ev.currentTarget as HTMLButtonElement, !!plan?.active));
    card.querySelector<HTMLButtonElement>(".e-toggle")?.addEventListener("click", (ev) => run(ev.currentTarget as HTMLButtonElement, !plan?.active));
  });
  $<HTMLInputElement>("#p-payout")?.addEventListener("input", (ev) => {
    const to = (ev.target as HTMLInputElement).value.trim();
    $("#p-to").innerHTML = isAddress(to) ? addrText(to) : "Not a valid address yet";
    $("#p-mine").hidden = to.toLowerCase() !== data?.wallet.toLowerCase();
  });
  $("#p-create")?.addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      const st = $("#p-status");
      const name = $<HTMLInputElement>("#p-name").value.trim();
      const description = $<HTMLTextAreaElement>("#p-desc").value.trim();
      const priceText = $<HTMLInputElement>("#p-price").value.trim();
      const payout = $<HTMLInputElement>("#p-payout").value.trim();
      if (!name || name.length > 64) return say(st, "Give your plan a name, up to 64 characters.", "err");
      if (!/^\d+(\.\d{1,6})?$/.test(priceText) || Number(priceText) <= 0) return say(st, "Enter a price above zero, with up to 6 decimals.", "err");
      if (!isAddress(payout)) {
        $("#p-payout").closest("details")!.open = true;
        return say(st, "The address that gets the payments is not valid.", "err");
      }
      let sent = "";
      say(st, "Confirm with your passkey…");
      try {
        const tx = await createPlan({ payout: payout as Address, priceBase: parseUnits(priceText, 6), period: Number($<HTMLSelectElement>("#p-period").value) as 0 | 1, name, description });
        done("Your plan was created. Copy its checkout link and share it.", tx);
        say(st, (sent = `Created. Transaction: ${short(tx)}`), "ok");
        await after();
      } catch (e) {
        say(st, afterTx(sent, e), "err");
      }
    }),
  );
}

// ---------- subscriptions ----------
/** The per-period USDT cap the session key was granted with. */
function capText(s: SubView): string {
  const cap = (s.permissions.spend ?? []).find((x) => x.token?.toLowerCase() === cfg.usdt.toLowerCase());
  return cap ? `${keep(`${usdt(cap.limit)} USDT / `)}${esc(cap.period)}` : "Not set";
}

/** Cancel (and, when payments stopped, resume) with the question asked in the page. Used on the dashboard and on Subscriptions. */
function cancelUi(s: SubView, withResume = false): string {
  if (!isLive(s)) return "";
  return `<div class="row s-actions">${withResume && s.status !== "active" ? `<button class="b solid s-resume">Resume payments</button>` : ""}<button class="b danger s-cancel">Cancel subscription</button></div>
        <div class="s-confirm ticket alert hidden"><div class="ask"><h3>Cancel this subscription?</h3>
          <p>One transaction revokes the key granted to the${keep(" agent.")}</p><p>This can't be undone. To come back, you would subscribe again and pay a new key registration fee.</p>
          <div class="row"><button class="b danger s-yes">Yes, revoke the key</button><button class="b line s-no">Keep the subscription</button></div></div></div>
        <div class="status hidden s-status" role="status"></div>`;
}

/** Revoked, and the agent's attempt with the key was refused: the proof it is blocked. */
const blocked = (s: SubView) => s.status === "cancelled" && !!s.refusals?.length;
const statusBadge = (s: SubView) => (blocked(s) ? `<span class="badge stop" translate="no">${ICON.cross}Agent blocked</span>` : badge(s.status));
const refusalReason = (code: string) => (code === "KEY_NOT_AUTHORIZED" ? "The wallet no longer accepts this key." : "The charge was refused.");

function blockedProof(s: SubView): string {
  const tries = s.refusals ?? [];
  const first = tries[0], later = tries.filter((r) => r.source === "cron");
  const rows = [
    s.revokeTx ? `<div><dt>Revoke transaction</dt><dd>${txLink(s.revokeTx)}</dd></div>` : "",
    `<div><dt>Refused at</dt><dd>${esc(fmtTimeUTC(first.at))}</dd></div>`,
    `<div><dt>Reason</dt><dd>${refusalReason(first.code)}<br><span class="mono" translate="no">${esc(first.code)}</span></dd></div>`,
    ...later.map((r) => `<div><dt>Tried again on the due date</dt><dd>${esc(fmtTimeUTC(r.at))}: refused</dd></div>`),
  ];
  return `<div class="ticket mossy note"><h3 translate="no">Agent blocked</h3>
    <p>You revoked the key. Then a charge was tried with it, and it was refused. It was a test only: nothing was sent.</p>
    <dl class="kv">${rows.join("")}</dl></div>`;
}

/** Why the last payment failed, from the charger's error code. */
function failure(s: SubView): string {
  const price = `${s.plan.priceUsdt} USDT`;
  switch (s.lastError) {
    case undefined: return "";
    case "insufficient_funds": return `Your wallet balance was too low. Top up at least ${price}.`;
    case "allowance_exhausted": return "The approved amount is used up. Cancel this subscription, then subscribe again.";
    case "ExceededSpendLimit": return "The spending cap for this period was already used.";
    case "network": case "relay_failed": return "The payment could not be sent to the network.";
    default: return "The payment did not go through.";
  }
}
function explainStatus(s: SubView): string {
  const alert = (text: string) => {
    const why = failure(s);
    return `<div class="ticket alert note"><p>${prose(text)}</p>${why ? `<p>${prose(why)}</p>` : ""}${s.lastError ? `<p class="mono" translate="no">${esc(s.lastError)}</p>` : ""}</div>`;
  };
  if (s.status === "grace") return alert("The last payment failed. It is tried again every day for 3 days, then this subscription is paused.");
  // Resume cannot help once the approved amount is used up.
  if (s.status === "paused") return alert(s.lastError === "allowance_exhausted" ? "Payments have stopped." : "Payments have stopped. When the problem is fixed, select Resume payments.");
  if (blocked(s)) return blockedProof(s);
  if (s.status === "cancelled")
    return `<p class="soft">The session key is revoked. Nobody can charge this subscription.</p>${s.revokeTx ? `<div>${txLink(s.revokeTx)}</div>` : ""}`;
  if (s.status === "ended") return `<p class="soft">All the agreed periods are over. Nothing more will be charged.</p>`;
  return s.plan.active ? "" : `<p class="soft">The merchant has paused this plan. Nothing is charged while it is paused.</p>`;
}

/** What the session key may do, read from the permissions it was granted with. */
function permissions(s: SubView): string {
  const spend = s.permissions.spend ?? [];
  const fees = spend.find((x) => !x.token || /^0x0+$/.test(x.token));
  const calls = (s.permissions.calls ?? []).map((c) =>
    c.to?.toLowerCase() === cfg.billing.toLowerCase() && c.signature?.startsWith("pay(") ? "RecurraBilling.pay" : `${short(c.to ?? "?")} ${c.signature ?? ""}`,
  );
  return `<section class="sect"><h3 translate="no">Agent permissions</h3><div class="chips six">
    ${chip("Spending cap", capText(s))}
    ${chip("Allowlist", calls.length ? keep(calls.join(", ")) : "Not set", ext(scanAddr(cfg.billing), "View contract"))}
    ${chip("Key expires", esc(fmtDate(s.sessionExpiry)))}
    ${fees ? chip("Network fee limit", `${keep(`${formatUnits(BigInt(fees.limit), 18)} CELO / `)}${esc(fees.period)}`) : ""}
    ${chip("Session key", keep(short(s.keyHash)), s.grantTx ? ext(scanTx(s.grantTx), "View grant transaction") : "")}
    ${chip("Granted by", keep(short(data!.wallet)), ext(scanAddr(data!.wallet), "View wallet"))}
  </div></section>`;
}

async function renderSubs(): Promise<string> {
  const d = await load();
  if (!d) return `${title("subscriptions")}${walletPrompt()}`;
  if (!d.subscriptions.length)
    return `${title("subscriptions")}<div class="box empty"><h2>You have no subscriptions yet</h2><p class="soft">Open a merchant's checkout link to subscribe, or start with our demo plan.</p><a class="b solid" href="/s/1">Try the demo plan</a></div>`;
  const cards = d.subscriptions
    .sort((a, b) => b.id - a.id)
    .map((s) => {
      const history = s.charges.map((c) => payRow(esc(fmtDate(c.at / 1000)), "", `${usdt(c.amount)} USDT`, txLink(c.txHash)));
      return `<article class="box" data-sub="${s.id}">
        <div class="head"><div><h2>${keep(s.plan.name)}</h2><p class="soft">${planPrice(s.plan)}${keep(` · #${s.id}`)}</p></div>${statusBadge(s)}</div>
        ${explainStatus(s)}
        ${rail(s)}
        <dl class="kv">
          <div><dt>Next payment</dt><dd>${s.nextChargeAt ? esc(fmtDate(s.nextChargeAt)) : "No payment scheduled"}</dd></div>
          <div><dt>Last period ends</dt><dd>${esc(fmtDate(s.endsAt - 1))}</dd></div>
          <div><dt>Merchant address</dt><dd>${addrLink(s.plan.payout)}</dd></div>
        </dl>
        ${permissions(s)}
        <details class="fold"><summary><span>Payment history${keep(` (${s.charges.length})`)}</span></summary><div class="in">${history.length ? rows(history) : `<p class="none">No payments yet.</p>`}</div></details>
        ${cancelUi(s, true)}
      </article>`;
    });
  return `${title("subscriptions")}<div class="stack">${cards.join("")}</div>`;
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
      if (on) card.querySelector(".s-confirm")!.scrollIntoView({ block: "nearest" });
      card.querySelector<HTMLButtonElement>(on ? ".s-no" : ".s-cancel")!.focus({ preventScroll: true });
    };
    card.querySelector(".s-cancel")?.addEventListener("click", () => ask(true));
    card.querySelector(".s-no")?.addEventListener("click", () => ask(false));
    card.querySelector<HTMLButtonElement>(".s-yes")?.addEventListener("click", (ev) =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        if (!s) return;
        let sent = "";
        say(st, "Confirm with your passkey…");
        try {
          const tx = await cancel(s.sessionPublicKey);
          say(st, (sent = tx ? `Key revoked. Transaction: ${short(tx)}` : "Key revoked."), "ok");
          say(st, `${sent}\nChecking that the key no longer works…`, "ok");
          const r = await api<{ blocked: unknown }>(`/api/subscriptions/${id}/sync`, { method: "POST", body: JSON.stringify(tx ? { revokeTxHash: tx } : {}) });
          done(r.blocked ? "The key is revoked. A test charge with it was refused." : "The key is revoked. This subscription is cancelled.", tx);
          data = null;
          void renderMe();
          await render();
        } catch (e) {
          say(st, afterTx(sent, e), "err");
        }
      }),
    );
    card.querySelector<HTMLButtonElement>(".s-resume")?.addEventListener("click", (ev) =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        try {
          await api(`/api/subscriptions/${id}/resume`, { method: "POST", body: "{}" });
          done("Payments are on again. The next daily run tries the payment.");
          data = null;
          await render();
        } catch (e) {
          say(st, friendly(e), "err");
        }
      }),
    );
  });
}

// ---------- profile ----------
/** The site the saved passkey belongs to (public data that wallet.ts keeps in this browser). */
function passkeySite(): string {
  try {
    return JSON.parse(localStorage.getItem("rc:wallet") ?? "null")?.credential?.rpId || location.hostname;
  } catch {
    return location.hostname;
  }
}
function passkeyCard(linked: boolean): string {
  const supported = typeof PublicKeyCredential !== "undefined";
  return `<section class="box"><h2 translate="no">Passkey</h2>
    <p class="soft">It approves every change to your wallet, and it never leaves your device or password manager.</p>
    <div class="chips">
      ${chip("Status", linked ? "Linked to this browser" : "Not set up in this browser")}
      ${linked ? chip("Made for this site", keep(passkeySite())) : ""}
      ${chip("Browser support", supported ? "Available" : "Not available")}
    </div></section>`;
}
async function renderProfile(): Promise<string> {
  const addr = walletAddress();
  if (!addr) return `${title("profile")}${walletPrompt()}${passkeyCard(false)}`;
  return `${title("profile")}<div class="two">
    <section class="box"><h2>Your wallet</h2>
      <div class="addr">${fullAddr(addr)}${copyIcon(addr, "Copy wallet address")}</div>
      <div class="chips">${chip("Wallet balance", `<span id="pf-usdt" translate="no">… USDT</span>`)}${chip("Wallet balance for fees", `<span id="pf-celo" translate="no">… CELO</span>`)}</div>
      <div id="pf-bal-status" class="status hidden" role="status"></div>
      <div class="row"><button class="b line sm" id="pf-ref">${ICON.refresh}<span>Refresh balances</span></button></div>
    </section>
    ${passkeyCard(true)}
    <section class="box"><h2>${prose("Notifications: Telegram")}</h2>
      <p class="soft">Get a message for every payment, failed payment and new subscriber.</p>
      <div class="chip"><span class="lbl">Connection status</span><b id="pf-tg-state">Checking…</b></div>
      <div class="row"><button class="b solid" id="pf-tg"><span id="pf-tg-first">${prose("Connect Telegram")}</span><span id="pf-tg-again" hidden>Connect a different chat</span></button></div>
      <p class="soft small">This opens our bot. Select Start there, then come back: the status here updates by itself.</p>
      <div id="pf-tg-status" class="status hidden" role="status"></div></section>
    <section class="box"><h2>This browser</h2>
      <p class="soft">You can remove the wallet from this browser. Your subscriptions keep running.</p>
      <div class="row" id="pf-remove"><button class="b danger" id="pf-ask">Remove wallet</button></div>
      <div class="ticket alert hidden" id="pf-sure"><div class="ask"><h3>Remove the wallet from this browser?</h3>
        <p>A wallet that has never made a transaction can't be opened again. Any money in it would be lost.</p>
        <p>After its first transaction, you can open it again: select "I already have a wallet".</p>
        <div class="row"><button class="b danger" id="pf-forget">Yes, remove the wallet</button><button class="b line" id="pf-keep">Keep the wallet</button></div></div></div></section>
  </div>`;
}
/** Whether a Telegram chat gets this wallet's messages. Does nothing on the other pages. */
async function telegramState() {
  const addr = walletAddress();
  if (!addr || !document.querySelector("#pf-tg-state")) return;
  const on = await api<{ connected: boolean }>(`/api/telegram/status/${addr}`).then((r) => r.connected, () => null);
  if (!document.querySelector("#pf-tg-state") || walletAddress() !== addr) return; // left the page, or another wallet
  $("#pf-tg-state").textContent = on === null ? "We can't check this right now" : on ? "Connected" : "Not connected yet";
  $("#pf-tg-first").hidden = !!on;
  $("#pf-tg-again").hidden = !on;
}
function bindProfile() {
  bindWalletPrompt();
  const addr = walletAddress();
  if (!addr) return;
  const bal = async () => {
    const b = await balances(addr).catch(() => null);
    showBalances(b);
    if (!document.querySelector("#pf-usdt")) return; // navigated away
    $("#pf-usdt").textContent = b ? `${b.usdtText} USDT` : "Unavailable";
    $("#pf-celo").textContent = b ? `${b.celoText} CELO` : "Unavailable";
    if (b) $("#pf-bal-status").classList.add("hidden");
    else say($("#pf-bal-status"), "We can't read your balances right now. Wait a moment, then refresh.", "err");
  };
  void bal();
  void telegramState();
  $("#pf-ref").addEventListener("click", (ev) => void busy(ev.currentTarget as HTMLButtonElement, bal));
  $("#pf-tg").addEventListener("click", (ev) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      try {
        const { link } = await api<{ link: string }>("/api/telegram/link", { method: "POST", body: JSON.stringify({ wallet: addr }) });
        window.open(link, "_blank", "noopener");
      } catch (e) {
        say($("#pf-tg-status"), friendly(e), "err");
      }
    }),
  );
  // Asked first: a wallet that never made a transaction is not on chain yet, so recoverWallet() can't find it.
  const ask = (on: boolean) => {
    $("#pf-remove").classList.toggle("hidden", on);
    $("#pf-sure").classList.toggle("hidden", !on);
    if (on) $("#pf-sure").scrollIntoView({ block: "nearest" });
    $(on ? "#pf-keep" : "#pf-ask").focus({ preventScroll: true });
  };
  $("#pf-ask").addEventListener("click", () => ask(true));
  $("#pf-keep").addEventListener("click", () => ask(false));
  $("#pf-forget").addEventListener("click", () => {
    forgetWallet();
    data = null;
    void renderMe();
    void render();
  });
}

// ---------- help ----------
const FAQ = [
  ["What does it cost to start?", "Each new key has a one-time registration fee: $0.50. A new wallet registers two keys: ~20 CELO. Each further subscription registers one key: ~9.5 CELO. Every payment also has a small relay fee. All fees are paid in CELO. The registration fee is charged by Altana KeyStore."],
  ["What do I need in my wallet?", "For the plan price: USDT. For the fees above: CELO. Send both from your own exchange account or wallet. Network: Celo."],
  ["How do I cancel a subscription?", "Subscriptions → Cancel subscription. One transaction revokes the key granted to the agent. After that, nobody can charge that subscription."],
  ["Can the merchant raise the price?", "No. A plan's price and payout address are fixed on-chain. A new price is a new plan you'd have to subscribe to yourself."],
  ["What if a payment fails?", "The payment is tried again every day for 3 days and you get reminders, then the subscription is paused. A missed week or month is never charged later."],
];
function renderHelp(): string {
  const qa = FAQ.map(([q, a], i) => `<details class="fold"${i ? "" : " open"}><summary>${prose(q)}</summary><div class="in"><p>${prose(a)}</p></div></details>`).join("");
  return `${title("help")}<section class="qa">${qa}</section>
    <section class="sect"><h2>Contact us</h2><div class="chips">
      ${chip(keep("X"), `<a href="https://x.com/itsjusttu_" target="_blank" rel="noopener" translate="no">@itsjusttu_</a>`)}
      ${chip(keep("Telegram"), `<a href="https://t.me/itsjusttu" target="_blank" rel="noopener" translate="no">@itsjusttu</a>`)}
    </div></section>`;
}

// ---------- router ----------
const current = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : "dashboard";
};

async function render() {
  const tab = current();
  document.querySelectorAll<HTMLAnchorElement>("[data-tab]").forEach((a) => {
    a.classList.toggle("on", a.dataset.tab === tab);
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  // Only when there is something to wait for: the first load, not every click on the menu.
  if (walletAddress() && !data && !notice && tab !== "profile" && tab !== "help") view().innerHTML = skeleton("app", TITLES[tab]);
  try {
    const html =
      tab === "dashboard" ? await renderDashboard()
      : tab === "plans" ? await renderPlans()
      : tab === "subscriptions" ? await renderSubs()
      : tab === "profile" ? await renderProfile()
      : renderHelp();
    if (tab !== current()) return; // navigated away while loading
    const top = notice;
    notice = "";
    view().innerHTML = top + html;
    if (top) view().firstElementChild!.scrollIntoView({ block: "center" });
    ({ dashboard: bindDashboard, plans: bindPlans, subscriptions: bindSubs, profile: bindProfile, help: () => {} })[tab]();
  } catch (e) {
    if (tab !== current()) return;
    const top = notice; // what succeeded before the page failed to load stays visible
    notice = "";
    view().innerHTML = `${top}${title(tab)}${problem("This page did not load", friendly(e), `<button class="b solid" id="retry">Try again</button>`)}`;
    $("#retry").addEventListener("click", () => {
      data = null;
      void render();
    });
  }
}

/** Keeps --tabs equal to the bottom tab bar's height (translated labels can make it taller). */
function tabBar() {
  const bar = $(".side");
  const measure = () => document.documentElement.style.setProperty("--tabs", getComputedStyle(bar).position === "fixed" ? `${bar.offsetHeight}px` : "0px");
  new ResizeObserver(measure).observe(bar);
  window.addEventListener("resize", measure);
  measure();
}

export function startApp() {
  tabBar();
  void renderMe();
  // Back from the Telegram bot: show whether it worked.
  document.addEventListener("visibilitychange", () => void (document.visibilityState === "visible" && telegramState()));
  window.addEventListener("hashchange", () => {
    notice = "";
    window.scrollTo(0, 0);
    void render();
  });
  void render();
}
