// Interface pieces shared by the app and the checkout. Nothing here signs or sends anything.
import { periodIndex, periodStart } from "../../lib/billing.js";
import { ICON } from "../parts.js";
import { $, esc, keep, prose, short, scanAddr, scanTx, fmtDate, status, busy, type ApiPlan } from "./core.js";
import { walletAddress, createWallet, recoverWallet, balances, explain } from "./wallet.js";

/** Base units (6 decimals) as text: 250000 -> "0.25". */
export const usdt = (base: bigint | string) => {
  const n = BigInt(base);
  const whole = n / 1_000_000n, frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};
export const nowSec = () => Math.floor(Date.now() / 1000);
/** A moment, in UTC like the billing periods: "30 Nov 2026, 08:12 UTC". */
export const fmtTimeUTC = (ms: number) =>
  `${new Date(ms).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} UTC`;

// ---------- messages ----------
/** explain(), plus plain words for errors of the browser, the passkey prompt and the server. */
export function friendly(e: unknown): string {
  const msg = explain(e);
  if (/failed to fetch|load failed|networkerror/i.test(msg)) return "We can't reach the server. Check your internet connection, then try again.";
  if (/timed out or was not allowed/i.test(msg)) return "The passkey prompt was closed or timed out. Try again.";
  if (/no keys registered in KeyStore/i.test(msg)) return "This wallet has never made a transaction, so it can't be opened in another browser, or after it was removed.";
  if (/^HTTP \d+$/.test(msg)) return "The server had a problem. Wait a moment, then try again.";
  return msg;
}
/** status() for an action the visitor just started: also scrolls the message into view. */
export function say(el: HTMLElement, text: string, kind: "info" | "ok" | "err" = "info") {
  status(el, text, kind);
  el.scrollIntoView({ block: "nearest" });
}
export const problem = (title: string, text: string, button = "") =>
  `<div class="ticket alert" role="alert"><h2>${title}</h2><p>${prose(text)}</p>${button ? `<div class="row">${button}</div>` : ""}</div>`;

// ---------- links, chips, badges ----------
export const ext = (href: string, label: string) => `<a class="ext" href="${esc(href)}" target="_blank" rel="noopener">${label}${ICON.out}</a>`;
export const txLink = (hash: string) => ext(scanTx(hash), "Transaction");
/** A whole address as text. If it must wrap, it wraps in the middle. */
export const addrText = (a: string) => `${esc(a.slice(0, 22))}<wbr>${esc(a.slice(22))}`;
/** A whole address that links to celoscan. */
export const fullAddr = (a: string) => `<a class="mono adr" translate="no" href="${scanAddr(a)}" target="_blank" rel="noopener">${addrText(a)}</a>`;
export const chip = (label: string, value: string, more = "") => `<div class="chip"><span class="lbl">${label}</span><b>${value}</b>${more}</div>`;

const BADGES: Record<string, [label: string, cls: string, mark: string]> = {
  active: ["Active", "ok", "<i></i>"],
  grace: ["Grace period", "warn", "<i></i>"],
  paused: ["Paused", "off", "<i></i>"],
  cancelled: ["Cancelled", "off", ICON.cross],
  ended: ["Ended", "off", ICON.check],
};
export const badge = (s: string) => {
  const [label, cls, mark] = BADGES[s] ?? [esc(s), "off", "<i></i>"];
  // "Active" alone is translated as "positive"
  return `<span class="badge ${cls}"${s === "active" ? ' translate="no"' : ""}>${mark}${label}</span>`;
};

// ---------- copy buttons (one listener for the whole page) ----------
const states = (idle: string, ok: string, no: string) => `<span class="s0">${idle}</span><span class="s1">${ok}</span><span class="s2">${no}</span>`;
export const copyButton = (text: string, label: string) =>
  `<button type="button" class="b line sm copy" data-copy="${esc(text)}">${states(`${ICON.copy}<span>${label}</span>`, `${ICON.check}<span>Copied</span>`, `${ICON.cross}<span>Not copied</span>`)}</button>`;
export const copyIcon = (text: string, label: string) =>
  `<button type="button" class="icb copy" data-copy="${esc(text)}" aria-label="${label}" title="${label}">${states(ICON.copy, ICON.check, ICON.cross)}</button>`;

async function toClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Not allowed, or not an https page: the older way.
    const t = document.createElement("textarea");
    t.value = text;
    t.style.cssText = "position:fixed;top:0;opacity:0";
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}
document.addEventListener("click", async (ev) => {
  const b = (ev.target as Element).closest<HTMLElement>("[data-copy]");
  if (!b) return;
  b.dataset.state = (await toClipboard(b.dataset.copy!)) ? "ok" : "no";
  setTimeout(() => delete b.dataset.state, 1600);
});

// ---------- header: the wallet and its balances ----------
type Balances = Awaited<ReturnType<typeof balances>>;
export function showBalances(b: Balances | null) {
  const el = document.querySelector("#me .bal");
  if (el) el.innerHTML = b ? `<span><b>${esc(b.usdtText)}</b> USDT</span><span><b>${esc(b.celoText)}</b> CELO</span>` : `<span>Balance unavailable</span>`;
}
/** Draws the header, and reads the balances again. */
export async function renderMe(): Promise<void> {
  const el = $("#me");
  const addr = walletAddress();
  if (!addr) {
    el.innerHTML = `<span class="lbl">No wallet yet</span>`;
    delete el.dataset.addr;
    return;
  }
  if (el.dataset.addr !== addr) {
    el.dataset.addr = addr;
    el.innerHTML = `<div class="who" translate="no"><a class="mono" href="${scanAddr(addr)}" target="_blank" rel="noopener">${esc(short(addr))}</a><span class="mono bal"><span>… USDT</span><span>… CELO</span></span></div>${copyIcon(addr, "Copy wallet address")}`;
  }
  showBalances(await balances(addr).catch(() => null));
}

// ---------- no wallet yet ----------
export function walletButtons(): string {
  return `<div class="row"><button class="b solid" id="w-create">Create wallet</button><button class="b line" id="w-recover">I already have a wallet</button></div>
    <div id="w-status" class="status hidden" role="status"></div>`;
}
export function walletPrompt(): string {
  return `<section class="connect"><div class="say"><h2>Connect a wallet</h2>
    <p class="soft">${prose("A smart wallet, secured on this device with a passkey. Nobody else holds a key. Built with: Altana, Celo.")}</p>${walletButtons()}</div>
    <div class="art" aria-hidden="true">${document.querySelector("#art")?.innerHTML ?? ""}</div></section>`;
}
export function bindWalletButtons(then: () => unknown) {
  const go = (fn: () => Promise<void>, msg: string) => (ev: Event) =>
    busy(ev.currentTarget as HTMLButtonElement, async () => {
      say($("#w-status"), msg);
      try {
        await fn();
        void renderMe();
        await then();
      } catch (e) {
        // `then` may already have replaced the prompt
        const st = document.querySelector<HTMLElement>("#w-status");
        if (st) say(st, friendly(e), "err");
      }
    });
  document.querySelector("#w-create")?.addEventListener("click", go(createWallet, "Creating your wallet. Confirm the passkey…"));
  document.querySelector("#w-recover")?.addEventListener("click", go(recoverWallet, "Pick your wallet's passkey…"));
}

// ---------- billing periods ----------
const SHOWN = 8;
/**
 * Up to 8 billing periods around today, each with its first day (UTC). It starts at the first
 * payment we know of, or at the next period to pay: the API does not return the first period.
 */
export function rail(s: { status: string; plan: ApiPlan; lastPaid: number; lastPeriod: number; charges: { period: number }[] }): string {
  const { period } = s.plan;
  const cur = periodIndex(period, nowSec());
  const paid = new Set(s.charges.map((c) => c.period));
  if (paid.size) paid.add(s.lastPaid);
  const first = paid.size ? Math.min(...paid) : s.lastPaid + 1;
  const live = s.status === "active" || s.status === "grace";
  const next = live ? (s.lastPaid >= cur ? s.lastPaid + 1 : cur) : -1;
  const from = Math.max(first, Math.min((next < 0 ? cur : next) - 1, s.lastPeriod - SHOWN + 1));
  const to = Math.min(s.lastPeriod, from + SHOWN - 1);
  if (to < from) return "";

  const KINDS = { paid: ["Already paid", ICON.check], next: ["Next payment", ""], missed: ["Payment missed", ICON.cross], later: ["", ""] } as const;
  const label = (i: number) =>
    new Date(periodStart(period, i) * 1000).toLocaleDateString("en-GB", period === 0 ? { day: "2-digit", month: "short", timeZone: "UTC" } : { month: "short", year: "numeric", timeZone: "UTC" });
  const used = new Set<keyof typeof KINDS>();
  const cells = Array.from({ length: to - from + 1 }, (_, n) => {
    const i = from + n;
    const kind = paid.has(i) ? "paid" : i === next ? "next" : i < cur ? "missed" : "later";
    used.add(kind);
    const [text, mark] = KINDS[kind];
    return `<li class="${kind}"><span>${label(i)}</span><span>${mark}${text ? `<span class="vh">${text}</span>` : ""}</span></li>`;
  });
  const keys = (["paid", "next", "missed"] as const).filter((k) => used.has(k)).map((k) => `<li><i class="${k}">${KINDS[k][1]}</i><span>${KINDS[k][0]}</span></li>`);
  return `<div class="rail"><ol style="--n:${SHOWN}">${cells.join("")}</ol><ul class="keys" aria-hidden="true">${keys.join("")}</ul></div>`;
}

// ---------- payments chart ----------
/** One bar per payment, oldest first. Each bar opens its transaction; the list beside it has the same data. */
export function paymentsChart(recent: { at: number; amount: string; txHash: string; planName?: string }[]): string {
  if (!recent.length) return `<p class="none">No payments yet. Each payment will be one bar here.</p>`;
  const list = [...recent].sort((a, b) => a.at - b.at);
  const max = Math.max(...list.map((c) => Number(c.amount)));
  const day = (c: { at: number }) => fmtDate(c.at / 1000);
  const bars = list.map((c) => {
    const amount = `${usdt(c.amount)} USDT`;
    return `<a href="${scanTx(c.txHash)}" target="_blank" rel="noopener" aria-label="${esc(`${day(c)}: ${amount}`)}"><i style="height:${((Number(c.amount) / max) * 100).toFixed(1)}%"></i><span class="tip"><b translate="no">${esc(amount)}</b><small>${esc(day(c))}</small>${c.planName ? `<small translate="no">${esc(c.planName)}</small>` : ""}</span></a>`;
  });
  return `<figure class="chart"><figcaption><h3>Payments collected</h3><span class="soft small">Highest:${keep(` ${usdt(String(max))} USDT`)}</span></figcaption>
    <div class="plot">${bars.join("")}</div>
    <div class="axis lbl"><span>${esc(day(list[0]))}</span>${list.length > 1 ? `<span>${esc(day(list[list.length - 1]))}</span>` : ""}</div></figure>`;
}
