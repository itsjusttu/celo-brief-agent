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
import { chain, ChainError } from "../lib/chain.js";
import { periodIndex, formatUsdt, periodName, type Plan } from "../lib/billing.js";
import {
  listSubIds, getSub, saveSub, decrypt, claimPeriod, settleClaim, releaseClaim, getClaim, logCharge, chatOfWallet,
  type SubRecord,
} from "../lib/store.js";
import { sendTelegram } from "../lib/telegram.js";

const STALE_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
/** Contract answers that mean "nothing to do for this period" rather than a failure. */
const SETTLED = new Set(["AlreadyPaid"]);

export type SubOutcome =
  | { kind: "charged"; txHash: Hex }
  | { kind: "skipped"; why: string }
  | { kind: "failed"; code: string; note: string };

async function notify(wallet: string, text: string) {
  const chat = await chatOfWallet(wallet);
  if (chat) await sendTelegram(chat, text).catch((e) => console.error("telegram", e?.message));
}

const planLine = (p: Plan) => `${p.name}, ${formatUsdt(p.price)} USDT/${periodName(p.period)}`;

/** One subscription, one attempt. Never throws. */
export async function chargeOne(rec: SubRecord, nowMs = Date.now()): Promise<SubOutcome> {
  const c = chain();
  try {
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
      if (rec.status === "grace") await saveSub({ ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined });
      return { kind: "skipped", why: "paid this period" };
    }
    if (!plan.active) return { kind: "skipped", why: "plan paused by merchant" };
    if (!(await c.hasKey(rec.wallet, rec.keyHash))) {
      await saveSub({ ...rec, status: "cancelled" });
      await notify(rec.wallet, `🛑 ${plan.name}: the agent's key was revoked, so the subscription is cancelled. No further charges.`);
      return { kind: "skipped", why: "session revoked" };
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
      return await onFailure(rec, plan, current, code, note, nowMs);
    }

    // Read the outcome back from the chain before calling it paid.
    const evs = await c.billingEvents(txHash).catch(() => null);
    const ev = evs?.charged.find((x) => x.subId === rec.id);
    await settleClaim(rec.id, current, { state: "ok", at: nowMs, txHash });
    if (ev) await logCharge({ at: nowMs, subId: rec.id, planId: plan.id, wallet: rec.wallet, period: ev.period, amount: ev.amount.toString(), txHash });
    await saveSub({ ...rec, status: "active", failingSince: undefined, failingPeriod: undefined, lastError: undefined });
    const link = `https://celoscan.io/tx/${txHash}`;
    await notify(rec.wallet, `💳 Paid ${formatUsdt(plan.price)} USDT for ${plan.name} from your Altana wallet.\n${link}`);
    if (plan.payout.toLowerCase() !== rec.wallet.toLowerCase())
      await notify(plan.payout, `💰 ${plan.name}: received ${formatUsdt(plan.price)} USDT from ${rec.wallet.slice(0, 8)}…\n${link}`);
    console.log(`[charge] sub ${rec.id} period ${current} ok ${txHash}`);
    return { kind: "charged", txHash };
  } catch (e) {
    // A chain/Redis read failed. If it happened after the claim, the claim stays "pending" and a
    // later run retries it once stale. That is safe, because that run re-reads lastPaid from the chain first.
    return { kind: "failed", code: "read_failed", note: String((e as Error)?.message ?? e).slice(0, 300) };
  }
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
