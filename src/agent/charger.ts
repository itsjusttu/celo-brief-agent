// AGENT: charges the subscriptions that are due, from each subscriber's own Altana wallet,
// under the capped session key the subscriber granted for that subscription.
// Entry points: /api/cron/daily (Vercel Cron) and src/scripts/chargeOnce.ts (local CLI).
//
// What protects the subscriber, outermost first:
//   1. RecurraBilling: one charge per calendar period, the plan's fixed price, to the plan's payout,
//      only under the session key recorded at subscribe time, never a missed period later.
//   2. The Altana account: the session can only call pay(), and at most `price` per period leaves it.
//   3. This file: a Redis claim per (subscription, period) before sending, so overlapping runs
//      (Vercel may deliver a cron twice) never even send twice.
import { deserializeSession, signerFromPrivateKey } from "@altananetwork/sdk";
import type { Hex } from "viem";
import { cfg } from "../lib/config.js";
import { chain, ChainError, type ChargedEvent } from "../lib/chain.js";
import { periodIndex, formatUsdt, periodName, type Plan } from "../lib/billing.js";
import {
  listSubIds, getSub, saveSub, decrypt, claimPeriod, settleClaim, releaseClaim, getClaim, logCharge, chatOfWallet,
  firstTime, type SubRecord, type Refusal,
} from "../lib/store.js";
import { sendTelegram } from "../lib/telegram.js";

const STALE_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
/** Contract answers that mean "nothing to do for this period" rather than a failure. */
const SETTLED = new Set(["AlreadyPaid"]);
/** Errors that say nothing about whether the charge landed: the chain decides before we call it a failure. */
const AMBIGUOUS = new Set(["network", "relay_failed", "unknown"]);

export type SubOutcome =
  | { kind: "charged"; txHash: Hex }
  | { kind: "skipped"; why: string }
  | { kind: "failed"; code: string; note: string };

async function notify(wallet: string, text: string) {
  const chat = await chatOfWallet(wallet);
  if (chat) await sendTelegram(chat, text).catch((e) => console.error("telegram", e?.message));
}

export const BLOCKED_TEXT = "Revoked: the agent tried to collect and was refused on-chain. No further charges.";

/**
 * After a revoke the agent tries to collect once more, by simulation only (the relay prepares the
 * charge; nothing is signed or sent). When the wallet no longer holds the key and the attempt is
 * refused, the refusal is recorded as proof the agent is blocked.
 */
export async function proveBlocked(rec: SubRecord, source: Refusal["source"], period?: number): Promise<{ rec: SubRecord; refusal: Refusal | null }> {
  const c = chain();
  if (await c.hasKey(rec.wallet, rec.keyHash)) return { rec, refusal: null }; // not revoked (yet): nothing to prove
  const session = deserializeSession(rec.serializedSession, signerFromPrivateKey(decrypt(rec.encSessionKey) as Hex));
  const r = await c.tryPay(session, rec.id);
  if (!r.refused) return { rec, refusal: null };
  const refusal: Refusal = { at: Date.now(), source, ...(period !== undefined ? { period } : {}), code: r.code, message: r.message };
  const latest = (await getSub(rec.id)) ?? rec;
  const next = { ...latest, refusals: [...(latest.refusals ?? []), refusal].slice(-20) };
  await saveSub(next);
  return { rec: next, refusal };
}

/** Tells the subscriber once, whichever path saw the revoke first. */
export async function notifyBlocked(rec: SubRecord, planName: string) {
  if (!(await firstTime(`revoked:${rec.id}`))) return;
  const tx = rec.revokeTx ? `\nRevoke transaction: https://celoscan.io/tx/${rec.revokeTx}` : "";
  await notify(rec.wallet, `${BLOCKED_TEXT}\n${planName}${tx}`);
}

/** A revoked subscription on its due date: the agent tries again (simulation only) and records the refusal. */
async function recheckBlocked(rec: SubRecord, nowMs: number): Promise<SubOutcome> {
  const c = chain();
  const on = await c.getSubscription(rec.id);
  const plan = await c.getPlan(on.planId);
  const current = periodIndex(plan.period, Math.floor(nowMs / 1000));
  if (current > on.lastPeriod || on.lastPaid >= current) return { kind: "skipped", why: "cancelled" };
  if (rec.refusals?.some((r) => r.source === "cron" && r.period === current)) return { kind: "skipped", why: "cancelled, refusal already recorded" };
  const { rec: next, refusal } = await proveBlocked(rec, "cron", current);
  if (refusal) await notifyBlocked(next, plan.name); // only when the revoke-time check never ran
  return { kind: "skipped", why: refusal ? `blocked: ${refusal.code}` : "cancelled" };
}

const planLine = (p: Plan) => `${p.name}, ${formatUsdt(p.price)} USDT/${periodName(p.period)}`;

/** One subscription, one attempt. Never throws. */
export async function chargeOne(rec: SubRecord, nowMs = Date.now()): Promise<SubOutcome> {
  const c = chain();
  try {
    if (rec.status === "cancelled" && (rec.revokeTx || rec.refusals?.length)) return await recheckBlocked(rec, nowMs);
    if (rec.status === "cancelled" || rec.status === "ended" || rec.status === "paused") return { kind: "skipped", why: rec.status };
    const on = await c.getSubscription(rec.id);
    const plan = await c.getPlan(on.planId);
    const now = Math.floor(nowMs / 1000);
    const current = periodIndex(plan.period, now);

    if (on.cancelled) {
      await saveSub({ ...rec, status: "cancelled" });
      return { kind: "skipped", why: "cancelled on chain" };
    }
    if (current > on.lastPeriod) {
      await saveSub({ ...rec, status: "ended" });
      await notify(rec.wallet, `✅ Your subscription to ${plan.name} has ended (all agreed periods paid).`);
      return { kind: "skipped", why: "ended" };
    }
    if (on.lastPaid >= current) {
      // A run sent this charge but could not confirm it: the chain now says it landed.
      const cl = await getClaim(rec.id, current);
      if (cl?.state === "pending" && cl.txHash) {
        await recordPaid(rec, plan, current, cl.txHash as Hex, null, nowMs);
        return { kind: "skipped", why: "paid this period (confirmed late)" };
      }
      if (rec.status === "grace") await saveSub({ ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined });
      return { kind: "skipped", why: "paid this period" };
    }
    if (!plan.active) return { kind: "skipped", why: "plan paused by merchant" };
    if (!(await c.hasKey(rec.wallet, rec.keyHash))) {
      // Revoked outside the app: cancel, then try the charge by simulation and keep the refusal.
      const cancelled: SubRecord = { ...rec, status: "cancelled" };
      await saveSub(cancelled);
      const { rec: next, refusal } = await proveBlocked(cancelled, "cron", current).catch(() => ({ rec: cancelled, refusal: null }));
      if (refusal) await notifyBlocked(next, plan.name);
      else if (await firstTime(`revoked:${rec.id}`)) await notify(rec.wallet, `${plan.name}: the key was revoked, so the subscription is cancelled. No further charges.`);
      return { kind: "skipped", why: refusal ? `session revoked, blocked: ${refusal.code}` : "session revoked" };
    }

    // Claim this period. A stale pending claim is safe to retry here: the chain just said this
    // period is unpaid, and the contract refuses a second charge for it anyway.
    if (!(await claimPeriod(rec.id, current))) {
      const cl = await getClaim(rec.id, current);
      // Claim times are wall-clock (Date.now), whatever `nowMs` the run was given.
      if (!(cl?.state === "pending" && Date.now() - cl.at > STALE_MS)) return { kind: "skipped", why: "claimed by another run" };
      await releaseClaim(rec.id, current);
      if (!(await claimPeriod(rec.id, current))) return { kind: "skipped", why: "claimed by another run" };
    }

    let txHash: Hex;
    try {
      const { balance, allowance } = await c.usdtState(rec.wallet);
      if (allowance < plan.price) throw new ChainError("allowance_exhausted", "the approved amount is used up");
      if (balance < plan.price) throw new ChainError("insufficient_funds", `balance ${formatUsdt(balance)} < ${formatUsdt(plan.price)} USDT`);
      const session = deserializeSession(rec.serializedSession, signerFromPrivateKey(decrypt(rec.encSessionKey) as Hex));
      txHash = await c.pay(session, rec.id);
    } catch (e) {
      const code = e instanceof ChainError ? e.code : "unknown";
      const note = String((e as Error)?.message ?? e).slice(0, 300);
      if (SETTLED.has(code)) {
        await settleClaim(rec.id, current, { state: "ok", at: nowMs, code });
        return { kind: "skipped", why: code };
      }
      // The relay may have sent it before its answer was lost: ask the chain before reporting a failure.
      if (AMBIGUOUS.has(code) && (await paidOnChain(rec.id, current))) {
        await settleClaim(rec.id, current, { state: "ok", at: nowMs, code });
        await saveSub({ ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined });
        console.log(`[charge] sub ${rec.id} period ${current} paid on chain despite ${code}`);
        return { kind: "skipped", why: `paid on chain despite ${code}` };
      }
      return await onFailure(rec, plan, current, code, note, nowMs);
    }

    // Read the outcome back from the chain before calling it paid.
    const out = await confirmCharge(rec.id, current, txHash);
    if (out.kind === "not_charged") return await onFailure(rec, plan, current, "tx_failed", `tx ${txHash} charged nothing`, nowMs);
    if (out.kind === "unconfirmed") {
      // Keep the period claimed, with the hash: a later run reads the chain and settles it either way.
      await settleClaim(rec.id, current, { state: "pending", at: Date.now(), txHash });
      console.log(`[charge] sub ${rec.id} period ${current} sent ${txHash}, not confirmed yet`);
      return { kind: "failed", code: "unconfirmed", note: `tx ${txHash} not confirmed yet` };
    }
    await recordPaid(rec, plan, current, txHash, out.ev, nowMs);
    return { kind: "charged", txHash };
  } catch (e) {
    // A chain/Redis read failed. If it happened after the claim, the claim stays "pending" and a
    // later run retries it once stale. That is safe, because that run re-reads lastPaid from the chain first.
    return { kind: "failed", code: "read_failed", note: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

/** The chain's own answer: has this period been charged? null when it can't be read. */
async function paidOnChain(subId: number, period: number): Promise<boolean | null> {
  const on = await chain().getSubscription(subId).catch(() => null);
  return on ? on.lastPaid >= period : null;
}

/**
 * What a sent charge did. "charged": its Charged event, or the chain shows the period paid.
 * "not_charged": the transaction was mined and charged nothing (reverted, or no Charged event),
 * and the period is still unpaid. "unconfirmed": nothing could be read yet.
 */
async function confirmCharge(
  subId: number,
  period: number,
  txHash: Hex,
): Promise<{ kind: "charged"; ev: ChargedEvent | null } | { kind: "not_charged" } | { kind: "unconfirmed" }> {
  let mined = false;
  try {
    const evs = await chain().billingEvents(txHash);
    const ev = evs.charged.find((x) => x.subId === subId);
    if (ev) return { kind: "charged", ev };
    mined = true;
  } catch (e) {
    mined = e instanceof ChainError && e.code === "tx_failed";
  }
  const paid = await paidOnChain(subId, period);
  if (paid) return { kind: "charged", ev: null };
  return mined && paid === false ? { kind: "not_charged" } : { kind: "unconfirmed" };
}

/** A confirmed charge: settle the claim, log it for the dashboards, tell both sides. */
async function recordPaid(rec: SubRecord, plan: Plan, period: number, txHash: Hex, ev: ChargedEvent | null, nowMs: number) {
  await settleClaim(rec.id, period, { state: "ok", at: nowMs, txHash });
  await logCharge({ at: nowMs, subId: rec.id, planId: plan.id, wallet: rec.wallet, period: ev?.period ?? period, amount: (ev?.amount ?? plan.price).toString(), txHash });
  await saveSub({ ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined });
  const link = `https://celoscan.io/tx/${txHash}`;
  await notify(rec.wallet, `💳 Paid ${formatUsdt(plan.price)} USDT for ${plan.name} from your Altana wallet.\n${link}`);
  if (plan.payout.toLowerCase() !== rec.wallet.toLowerCase())
    await notify(plan.payout, `💰 ${plan.name}: received ${formatUsdt(plan.price)} USDT from ${rec.wallet.slice(0, 8)}…\n${link}`);
  console.log(`[charge] sub ${rec.id} period ${period} ok ${txHash}`);
}

/** Grace period: retry daily with one reminder a day, then pause the subscription. */
async function onFailure(rec: SubRecord, plan: Plan, period: number, code: string, note: string, nowMs: number): Promise<SubOutcome> {
  const since = rec.failingPeriod === period && rec.failingSince ? rec.failingSince : nowMs;
  const overdue = nowMs - since >= cfg.graceDays * DAY_MS;
  if (overdue) {
    await settleClaim(rec.id, period, { state: "failed", at: nowMs, code });
    await saveSub({ ...rec, status: "paused", failingSince: since, failingPeriod: period, lastError: code });
    await notify(rec.wallet, `⏸ ${plan.name} is paused: the charge kept failing for ${cfg.graceDays} days (${code}). Top up your wallet and press Resume in the app: ${cfg.appUrl()}/#subscriptions`);
    console.log(`[charge] sub ${rec.id} period ${period} paused (${code})`);
    return { kind: "failed", code, note };
  }
  // Retry on a later run.
  await releaseClaim(rec.id, period);
  const remind = !rec.lastReminderAt || nowMs - rec.lastReminderAt > DAY_MS - 3_600_000;
  await saveSub({ ...rec, status: "grace", failingSince: since, failingPeriod: period, lastError: code, lastReminderAt: remind ? nowMs : rec.lastReminderAt });
  if (remind) {
    const left = Math.max(0, Math.ceil((since + cfg.graceDays * DAY_MS - nowMs) / DAY_MS));
    await notify(rec.wallet, `⚠️ Couldn't charge ${planLine(plan)} (${hint(code)}). We'll retry daily for ${left} more day(s), then pause it.`);
  }
  console.log(`[charge] sub ${rec.id} period ${period} failed ${code}: ${note}`);
  return { kind: "failed", code, note };
}

function hint(code: string): string {
  switch (code) {
    case "insufficient_funds": return "not enough USDT in your wallet";
    case "allowance_exhausted": return "the amount you approved is used up";
    case "ExceededSpendLimit": case "spend_limit_exceeded": return "the session's spend cap is reached";
    default: return code;
  }
}

/**
 * One pass over every subscription, bounded by `budgetMs`. Returns how many were not looked at,
 * so the caller can continue in a new invocation.
 */
export async function runChargeBatch(opts: { budgetMs: number; perSubReserveMs?: number; startAfter?: number; nowMs?: number }) {
  const started = Date.now();
  const reserve = opts.perSubReserveMs ?? 45_000;
  const ids = (await listSubIds()).filter((id) => opts.startAfter === undefined || id > opts.startAfter);
  let processed = 0, charged = 0, lastId: number | undefined;
  for (const id of ids) {
    if (Date.now() - started > opts.budgetMs - reserve) break;
    const rec = await getSub(id);
    if (rec) {
      const r = await chargeOne(rec, opts.nowMs);
      if (r.kind === "charged") charged++;
      else if (r.kind === "failed") console.log(`[charge] sub ${id} failed ${r.code}: ${r.note}`);
    }
    processed++;
    lastId = id;
  }
  return { processed, charged, remaining: ids.length - processed, lastId, ms: Date.now() - started };
}

/** Subscriber pressed Resume: clear the pause so the next run tries again. */
export async function resume(rec: SubRecord) {
  if (rec.status !== "paused" && rec.status !== "grace") return rec;
  const next: SubRecord = { ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined };
  if (rec.failingPeriod !== undefined) await releaseClaim(rec.id, rec.failingPeriod);
  await saveSub(next);
  return next;
}
