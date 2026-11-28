// Browser helpers shared by every page: config, language, DOM, API.
import { t as tr, type Key, type Lang } from "../i18n.js";
import type { PageCfg } from "../pages.js";

export const cfg = JSON.parse(document.getElementById("cfg")!.textContent!) as PageCfg;

let lang: Lang = localStorage.getItem("rc:lang") === "vi" ? "vi" : "en";
const listeners: (() => void)[] = [];
export const getLang = () => lang;
export const t = (key: Key, vars?: Record<string, string | number>) => tr(lang, key, vars);

export function applyI18n(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  document.documentElement.lang = lang;
  const b = document.getElementById("lang");
  if (b) b.textContent = lang === "en" ? "VI" : "EN";
}
export function setLang(l: Lang) {
  lang = l;
  localStorage.setItem("rc:lang", l);
  applyI18n();
  for (const f of listeners) f();
}
export const onLang = (f: () => void) => void listeners.push(f);

export function initLangToggle() {
  document.getElementById("lang")?.addEventListener("click", () => setLang(lang === "en" ? "vi" : "en"));
  applyI18n();
}

// ---------- DOM ----------
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
export const short = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
export const scanTx = (h: string) => `https://celoscan.io/tx/${h}`;
export const scanAddr = (a: string) => `https://celoscan.io/address/${a}`;
export const fmtDate = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString(lang === "vi" ? "vi-VN" : "en-GB", { year: "numeric", month: "short", day: "numeric" });
export const fmtDateTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString(lang === "vi" ? "vi-VN" : "en-GB", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const periodWord = (p: number) => t(p === 0 ? "common.week" : "common.month");

export function status(el: HTMLElement, text: string, kind: "info" | "ok" | "err" = "info") {
  el.textContent = text;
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
export async function copy(btn: HTMLElement, text: string) {
  await navigator.clipboard.writeText(text).catch(() => {});
  const was = btn.textContent;
  btn.textContent = t("wallet.copied");
  setTimeout(() => (btn.textContent = was), 1200);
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
