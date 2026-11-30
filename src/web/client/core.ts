// Browser helpers shared by every page: config, DOM, API.
import { esc, keep, prose } from "../text.js";
import type { PageCfg } from "../pages.js";

export { esc, keep, prose };

export const cfg = JSON.parse(document.getElementById("cfg")!.textContent!) as PageCfg;

// ---------- DOM ----------
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const short = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
export const scanTx = (h: string) => `https://celoscan.io/tx/${h}`;
export const scanAddr = (a: string) => `https://celoscan.io/address/${a}`;
/** A link to an address on celoscan. Its leading space is part of the protected text (see text.ts). */
export const addrLink = (a: string) =>
  `<span translate="no"> <a class="mono" style="white-space:nowrap" href="${scanAddr(a)}" target="_blank" rel="noopener">${esc(short(a))}</a></span>`;
/** A billing date. Periods follow the UTC calendar, so the date must too, wherever the reader is. */
export const fmtDate = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString("en-GB", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
export const fmtDateTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString("en-GB", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const periodWord = (p: number) => (p === 0 ? "week" : "month");

/** Shows plain text (escaped here), with its amounts, addresses and names kept out of translation. */
export function status(el: HTMLElement, text: string, kind: "info" | "ok" | "err" = "info") {
  el.innerHTML = prose(text);
  el.className = `status ${kind}`;
  el.classList.toggle("hidden", !text);
}
export async function busy(btn: HTMLButtonElement, work: () => Promise<void>) {
  btn.disabled = true;
  try {
    await work();
  } finally {
    btn.disabled = false;
  }
}
/** Copies `text` from a button labelled "Copy". */
export async function copy(btn: HTMLElement, text: string) {
  await navigator.clipboard.writeText(text).catch(() => {});
  btn.textContent = "Copied";
  setTimeout(() => (btn.textContent = "Copy"), 1200);
}

// ---------- API ----------
export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init?.body ? { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } } : init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

/** A plan as the API returns it. */
export type ApiPlan = { id: number; owner: string; payout: string; price: string; priceUsdt: string; period: number; active: boolean; name: string; description: string };
