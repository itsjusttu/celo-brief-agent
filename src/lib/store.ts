// Upstash Redis store (Vercel Marketplace). Session keys are encrypted at rest (AES-256-GCM).
// Never JSON.stringify an Altana Session: use serializeSession().
//
// The chain is the source of truth for plans, subscriptions and what was paid (RecurraBilling).
// Redis holds what the chain cannot: the encrypted session key the agent charges with, the
// billing status (grace / paused), Telegram bindings and a log of charges for dashboards.
//
// Keys (prefix rc:):
//   subs                     SET of subscription ids the agent charges
//   sub:{id}                 SubRecord (JSON)
//   wsubs:{wallet}           SET of subscription ids paid by a wallet
//   psubs:{planId}           SET of subscription ids of a plan
//   charges:{planId}         LIST of ChargeLog, newest first (merchant dashboard)
//   scharges:{subId}         LIST of ChargeLog, newest first (subscriber history)
//   claim:{subId}:{period}   charge claim for one period, the anti double-charge guard (see claimPeriod)
//   chat:{chatId}            -> wallet          (Telegram -> wallet)
//   wchat:{wallet}           -> chatId          (wallet -> Telegram)
//   link:{code}              -> wallet          (one-time Telegram deep-link code, 24 h)
import { Redis } from "@upstash/redis";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { cfg } from "./config.js";
import type { SerializedSession } from "@altananetwork/sdk";
import type { Address, Hex } from "viem";

export type SubStatus = "active" | "grace" | "paused" | "cancelled" | "ended";

export type SubRecord = {
  id: number; // RecurraBilling subId
  planId: number;
  wallet: Address;
  keyHash: Hex;
  serializedSession: SerializedSession; // output of serializeSession(), contains NO secret
  encSessionKey: string; // encrypted session private key
  /** The transaction that authorized the key, checked on chain at sign-up. For display only. */
  grantTx?: Hex;
  status: SubStatus;
  createdAt: number;
  /** First failed attempt of the current period (ms), while in grace. */
  failingSince?: number;
  failingPeriod?: number;
  lastError?: string;
  lastReminderAt?: number;
  /** The transaction that revoked the key, checked on chain when the app reports it. */
  revokeTx?: Hex;
  /** Charges the agent tried after the revoke, by simulation only, and that were refused: the proof it is blocked. */
  refusals?: Refusal[];
};

export type Refusal = {
  at: number; // ms
  /** "revoke": right after the subscriber revoked. "cron": a daily run on a due date. */
  source: "revoke" | "cron";
  period?: number;
  code: string;
  message: string;
};

export type ChargeLog = {
  at: number; // ms
  subId: number;
  planId: number;
  wallet: Address;
  period: number;
  amount: string; // USDT base units
  txHash: Hex;
};

const P = "rc:";
let _redis: Redis | undefined;
// Reads UPSTASH_REDIS_REST_URL/TOKEN or KV_REST_API_URL/TOKEN (both names the Vercel integration may set).
export const redis = () => (_redis ??= Redis.fromEnv());
const lc = (a: string) => a.toLowerCase();

// ---------- encryption ----------
function key(): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(cfg.web.encKey)) throw new Error("SESSION_ENC_KEY must be 32-byte hex");
  return Buffer.from(cfg.web.encKey, "hex");
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("hex")).join(".");
}
export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((h) => Buffer.from(h, "hex"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

// ---------- subscriptions ----------
/**
 * Grant transactions of subscriptions made before sign-up kept them, by key hash (so one can never
 * show up on another subscription). Checked on chain: the wallet emits Authorized(keyHash) in them.
 */
const EARLIER_GRANTS: Record<string, Hex> = {
  // subscription #0, 2026-11-29
  "0xfbdbe8892bb23ba7e54b6931b5573c4185949e6d92ea50f8f54eb16f4755fb26": "0xe0ca33faa53f611e26061c780104f6a65ceea8c2d8723350903b320f1fb0e375",
};
/** The transaction that granted this subscription's key, when we know it. */
export const grantTxOf = (s: Pick<SubRecord, "keyHash" | "grantTx">): Hex | null => s.grantTx ?? EARLIER_GRANTS[lc(s.keyHash)] ?? null;

export async function listSubIds(): Promise<number[]> {
  return (await redis().smembers(`${P}subs`)).map(Number).sort((a, b) => a - b);
}
export async function getSub(id: number): Promise<SubRecord | null> {
  return redis().get<SubRecord>(`${P}sub:${id}`);
}
export async function getSubs(ids: number[]): Promise<SubRecord[]> {
  if (ids.length === 0) return [];
  const rows = await redis().mget<(SubRecord | null)[]>(...ids.map((id) => `${P}sub:${id}`));
  return rows.filter((r): r is SubRecord => !!r);
}
export async function saveSub(s: SubRecord) {
  const tx = redis().multi();
  tx.set(`${P}sub:${s.id}`, s);
  tx.sadd(`${P}subs`, String(s.id));
  tx.sadd(`${P}wsubs:${lc(s.wallet)}`, String(s.id));
  tx.sadd(`${P}psubs:${s.planId}`, String(s.id));
  await tx.exec();
}
/** Create only: false when the subscription is already registered (the first POST wins). */
export async function createSub(s: SubRecord): Promise<boolean> {
  const ok = (await redis().set(`${P}sub:${s.id}`, s, { nx: true })) === "OK";
  if (ok) await saveSub(s);
  return ok;
}
export async function subIdsOfWallet(wallet: string): Promise<number[]> {
  return (await redis().smembers(`${P}wsubs:${lc(wallet)}`)).map(Number);
}
export async function subIdsOfPlan(planId: number): Promise<number[]> {
  return (await redis().smembers(`${P}psubs:${planId}`)).map(Number);
}

// ---------- charge log ----------
export async function logCharge(c: ChargeLog) {
  const tx = redis().multi();
  tx.lpush(`${P}charges:${c.planId}`, c);
  tx.ltrim(`${P}charges:${c.planId}`, 0, 999);
  tx.lpush(`${P}scharges:${c.subId}`, c);
  tx.ltrim(`${P}scharges:${c.subId}`, 0, 199);
  await tx.exec();
}
export async function chargesOfPlan(planId: number, n = 200): Promise<ChargeLog[]> {
  return redis().lrange<ChargeLog>(`${P}charges:${planId}`, 0, n - 1);
}
export async function chargesOfSub(subId: number, n = 50): Promise<ChargeLog[]> {
  return redis().lrange<ChargeLog>(`${P}scharges:${subId}`, 0, n - 1);
}

// ---------- anti double-charge ----------
//
// One claim per subscription per billing period, taken with SET NX BEFORE sending:
//   pending -> a charge is (or was) being sent. If the function died mid-send we cannot know
//              whether it landed, so a stale "pending" is NEVER retried automatically; it shows up
//              in /api/cron/status. (The contract refuses a second charge for the same period
//              anyway. This guard keeps us from even asking.)
//   ok      -> charged this period.
//   failed  -> failed this period for a reason a retry today won't fix; the next run may retry
//              (released at the start of each run while the subscription is in grace).
export type ClaimState = { state: "pending" | "ok" | "failed"; at: number; txHash?: string; code?: string };
const CLAIM_TTL = 40 * 86_400;

export async function claimPeriod(subId: number, period: number): Promise<boolean> {
  const r = await redis().set(`${P}claim:${subId}:${period}`, { state: "pending", at: Date.now() } satisfies ClaimState, {
    nx: true,
    ex: CLAIM_TTL,
  });
  return r === "OK";
}
export async function settleClaim(subId: number, period: number, s: ClaimState) {
  await redis().set(`${P}claim:${subId}:${period}`, s, { ex: CLAIM_TTL });
}
export async function releaseClaim(subId: number, period: number) {
  await redis().del(`${P}claim:${subId}:${period}`);
}
export async function getClaim(subId: number, period: number): Promise<ClaimState | null> {
  return redis().get<ClaimState>(`${P}claim:${subId}:${period}`);
}

/** True the first time it is asked for this name, false after: for things that must happen once. */
export async function firstTime(name: string): Promise<boolean> {
  return (await redis().set(`${P}once:${name}`, Date.now(), { nx: true })) === "OK";
}

// ---------- Telegram ----------
export async function createLinkCode(wallet: string): Promise<string> {
  const code = randomBytes(12).toString("base64url"); // [A-Za-z0-9_-], valid for /start payloads
  await redis().set(`${P}link:${code}`, lc(wallet), { ex: 86_400 });
  return code;
}
/** One-time: returns the wallet and deletes the code. */
export async function consumeLinkCode(code: string): Promise<string | null> {
  return redis().getdel<string>(`${P}link:${code}`);
}
export async function bindChat(wallet: string, chatId: string) {
  const tx = redis().multi();
  tx.set(`${P}chat:${chatId}`, lc(wallet));
  tx.set(`${P}wchat:${lc(wallet)}`, chatId);
  await tx.exec();
}
export async function walletOfChat(chatId: string): Promise<string | null> {
  return redis().get<string>(`${P}chat:${chatId}`);
}
export async function chatOfWallet(wallet: string): Promise<string | null> {
  const v = await redis().get<string | number>(`${P}wchat:${lc(wallet)}`);
  return v == null ? null : String(v);
}
