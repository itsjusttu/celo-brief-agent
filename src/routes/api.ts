// JSON API for the app and checkout pages.
//   GET  /api/plans                      all plans (from chain, cached briefly)
//   GET  /api/plans/:id                  one plan
//   GET  /api/stats                      public totals counted from the contract's events
//   POST /api/subscriptions              register a subscription the wallet just created on chain
//   GET  /api/wallet/:addr               subscriber + merchant view of a wallet
//   POST /api/subscriptions/:id/resume   retry a paused subscription
//   POST /api/subscriptions/:id/sync     re-read chain state; after a revoke the agent tries to collect by
//                                        simulation (nothing is sent) and records the refusal
//   POST /api/telegram/link              one-time Telegram deep link for a wallet
//   GET  /api/telegram/status/:addr      whether a Telegram chat gets this wallet's messages (yes or no)
//
// Nothing here moves money. Registering a subscription only stores a session key the chain says
// the wallet granted, for a subscription the chain says it created with that key.
import { Hono } from "hono";
import { isAddress, isAddressEqual, type Address, type Hex } from "viem";
import { deserializeSession, signerFromPrivateKey, keyHashForSessionOrKey, type SerializedSession } from "@altananetwork/sdk";
import { cfg } from "../lib/config.js";
import { chain } from "../lib/chain.js";
import { periodIndex, periodStart, formatUsdt, Period, type Plan } from "../lib/billing.js";
import {
  encrypt, createSub, getSub, getSubs, subIdsOfWallet, subIdsOfPlan, chargesOfPlan, chargesOfSub, logCharge,
  createLinkCode, saveSub, grantTxOf, chatOfWallet, type SubRecord,
} from "../lib/store.js";
import { billingStats } from "../lib/stats.js";
import { resume, proveBlocked, notifyBlocked } from "../agent/charger.js";

// ---------- plans (chain), cached per instance ----------
let cache: { at: number; plans: Plan[] } | null = null;
export async function allPlans(fresh = false): Promise<Plan[]> {
  if (!fresh && cache && Date.now() - cache.at < 20_000) return cache.plans;
  const n = await chain().planCount();
  const plans = await Promise.all(Array.from({ length: n }, (_, i) => chain().getPlan(i)));
  cache = { at: Date.now(), plans };
  return plans;
}
export const invalidatePlans = () => void (cache = null);

/** Pause between tries of the blocked check after a revoke. */
const RETRY_MS = Number(process.env.BLOCKED_RETRY_MS ?? 3000);

const planJson = (p: Plan) => ({ ...p, price: p.price.toString(), priceUsdt: formatUsdt(p.price) });

function nextChargeAt(p: Plan, lastPaid: number, lastPeriod: number, nowSec: number): number | null {
  const cur = periodIndex(p.period, nowSec);
  const next = lastPaid >= cur ? lastPaid + 1 : cur;
  return next > lastPeriod ? null : Math.max(periodStart(p.period, next), nowSec);
}

export function createApiApp() {
  const app = new Hono();

  app.get("/api/plans", async (c) => {
    const plans = await allPlans();
    return c.json({ plans: plans.map(planJson) });
  });

  app.get("/api/plans/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 0) return c.json({ error: "bad plan id" }, 400);
    const plans = await allPlans();
    const p = plans[id] ?? (id < (await chain().planCount()) ? await chain().getPlan(id) : null);
    if (!p) return c.json({ error: "no such plan" }, 404);
    return c.json({ plan: planJson(p) });
  });

  app.get("/api/stats", async (c) => {
    try {
      const s = await billingStats();
      if (!s) return c.json({ error: "still counting, try again" }, 503);
      // Vercel's CDN answers most visitors, so a busy page does not mean more RPC calls.
      c.header("cache-control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
      return c.json({ ...s, collectedUsdt: formatUsdt(BigInt(s.collected)), contract: cfg.billing });
    } catch (e) {
      console.error("stats", e);
      return c.json({ error: "could not read Celo, try again" }, 503);
    }
  });

  app.post("/api/subscriptions", async (c) => {
    const b = await c.req
      .json<{ txHash: string; serializedSession: SerializedSession; sessionPrivateKey: string; grantTxHash?: unknown }>()
      .catch(() => null);
    if (!b?.txHash || !b.serializedSession || !b.sessionPrivateKey) return c.json({ error: "missing fields" }, 400);
    if (!/^0x[0-9a-fA-F]{64}$/.test(b.txHash)) return c.json({ error: "bad tx hash" }, 400);
    if (!/^0x[0-9a-fA-F]{64}$/.test(b.sessionPrivateKey)) return c.json({ error: "bad session key" }, 400);
    const wallet = b.serializedSession.walletAddress;
    if (!isAddress(wallet)) return c.json({ error: "bad wallet" }, 400);

    let keyHash: Hex;
    try {
      // throws if the key does not match the session's public key
      keyHash = keyHashForSessionOrKey(deserializeSession(b.serializedSession, signerFromPrivateKey(b.sessionPrivateKey as Hex)));
    } catch {
      return c.json({ error: "session key does not match session" }, 400);
    }

    let evs;
    try {
      evs = await chain().billingEvents(b.txHash as Hex);
    } catch {
      return c.json({ error: "subscribe transaction not found or failed" }, 400);
    }
    const sub = evs.subscribed[0];
    if (!sub) return c.json({ error: "not a RecurraBilling subscribe transaction" }, 400);
    if (!isAddressEqual(sub.subscriber, wallet)) return c.json({ error: "wallet does not match the subscription" }, 400);
    if (sub.keyHash.toLowerCase() !== keyHash.toLowerCase()) return c.json({ error: "session key is not the one recorded on chain" }, 400);
    try {
      if (!(await chain().hasKey(wallet, keyHash))) return c.json({ error: "session key is not granted on chain" }, 400);
    } catch {
      return c.json({ error: "could not reach Celo RPC, try again" }, 503);
    }

    // Only shown in the app, and kept only if the chain confirms it. Whatever happens here, the
    // subscription is registered: by now the subscriber has signed and may have paid.
    let grantTx: Hex | undefined;
    if (typeof b.grantTxHash === "string" && /^0x[0-9a-fA-F]{64}$/.test(b.grantTxHash)) {
      try {
        if (await chain().isGrant(b.grantTxHash as Hex, wallet, keyHash)) grantTx = b.grantTxHash as Hex;
        else console.warn(`[subscribe] sub ${sub.subId}: ${b.grantTxHash} did not grant its key`);
      } catch (e) {
        console.warn(`[subscribe] sub ${sub.subId}: could not check the grant`, (e as Error)?.message);
      }
    }

    const rec: SubRecord = {
      id: sub.subId, planId: sub.planId, wallet, keyHash,
      serializedSession: b.serializedSession, encSessionKey: encrypt(b.sessionPrivateKey),
      ...(grantTx ? { grantTx } : {}),
      status: "active", createdAt: Date.now(),
    };
    const created = await createSub(rec);
    if (created) {
      for (const ch of evs.charged)
        await logCharge({ at: Date.now(), subId: ch.subId, planId: ch.planId, wallet: ch.subscriber, period: ch.period, amount: ch.amount.toString(), txHash: b.txHash as Hex });
    }
    const code = await createLinkCode(wallet);
    const telegramLink = cfg.telegram.botUsername ? `https://t.me/${cfg.telegram.botUsername}?start=${code}` : null;
    return c.json({ ok: true, subId: sub.subId, created, telegramLink });
  });

  app.get("/api/wallet/:addr", async (c) => {
    const addr = c.req.param("addr");
    if (!isAddress(addr)) return c.json({ error: "bad address" }, 400);
    const now = Math.floor(Date.now() / 1000);
    const plans = await allPlans();

    // Subscriber view
    const subs = await getSubs(await subIdsOfWallet(addr));
    const subscriptions = await Promise.all(
      subs.map(async (s) => {
        const p = plans[s.planId] ?? (await chain().getPlan(s.planId));
        const on = await chain().getSubscription(s.id);
        const charges = await chargesOfSub(s.id, 24);
        return {
          id: s.id, status: s.status, lastError: s.lastError, plan: planJson(p), keyHash: s.keyHash, grantTx: grantTxOf(s),
          revokeTx: s.revokeTx ?? null, refusals: s.refusals ?? [],
          lastPaid: on.lastPaid, lastPeriod: on.lastPeriod, cancelledOnChain: on.cancelled,
          nextChargeAt: s.status === "active" || s.status === "grace" ? nextChargeAt(p, on.lastPaid, on.lastPeriod, now) : null,
          endsAt: periodStart(p.period, on.lastPeriod + 1),
          sessionExpiry: s.serializedSession.expiry,
          sessionPublicKey: s.serializedSession.publicKey,
          permissions: s.serializedSession.permissions,
          charges,
        };
      }),
    );

    // Merchant view: plans this wallet owns or is paid by.
    const mine = plans.filter((p) => isAddressEqual(p.owner, addr as Address) || isAddressEqual(p.payout, addr as Address));
    const monthStart = periodStart(Period.Month, periodIndex(Period.Month, now)) * 1000;
    let revenue = 0n, activeSubscribers = 0;
    const recent: unknown[] = [], upcoming: unknown[] = [];
    for (const p of mine) {
      const charges = await chargesOfPlan(p.id, 200);
      for (const ch of charges) if (ch.at >= monthStart) revenue += BigInt(ch.amount);
      recent.push(...charges.slice(0, 20).map((ch) => ({ ...ch, planName: p.name })));
      const psubs = await getSubs(await subIdsOfPlan(p.id));
      for (const s of psubs) {
        if (s.status !== "active" && s.status !== "grace") continue;
        activeSubscribers++;
        const on = await chain().getSubscription(s.id);
        const at = nextChargeAt(p, on.lastPaid, on.lastPeriod, now);
        if (at) upcoming.push({ subId: s.id, planName: p.name, wallet: s.wallet, at, amount: p.price.toString(), status: s.status });
      }
    }
    recent.sort((a: any, b: any) => b.at - a.at);
    upcoming.sort((a: any, b: any) => a.at - b.at);

    return c.json({
      wallet: addr,
      subscriptions,
      merchant: { plans: mine.map(planJson), revenueThisMonth: formatUsdt(revenue), activeSubscribers, recent: recent.slice(0, 30), upcoming: upcoming.slice(0, 30) },
    });
  });

  app.post("/api/subscriptions/:id/resume", async (c) => {
    const rec = await getSub(Number(c.req.param("id")));
    if (!rec) return c.json({ error: "no such subscription" }, 404);
    const next = await resume(rec);
    return c.json({ ok: true, status: next.status });
  });

  app.post("/api/subscriptions/:id/sync", async (c) => {
    const rec = await getSub(Number(c.req.param("id")));
    if (!rec) return c.json({ error: "no such subscription" }, 404);
    const b = await c.req.json<{ revokeTxHash?: unknown }>().catch(() => ({}) as { revokeTxHash?: unknown });
    const [on, has] = await Promise.all([chain().getSubscription(rec.id), chain().hasKey(rec.wallet, rec.keyHash)]);

    // The revoke tx the app reports is kept only if the chain shows this wallet revoking this key.
    let revokeTx = rec.revokeTx;
    if (!revokeTx && typeof b.revokeTxHash === "string" && /^0x[0-9a-fA-F]{64}$/.test(b.revokeTxHash)) {
      try {
        if (await chain().isRevoke(b.revokeTxHash as Hex, rec.wallet, rec.keyHash)) revokeTx = b.revokeTxHash as Hex;
      } catch (e) {
        console.warn(`[sync] sub ${rec.id}: could not check the revoke`, (e as Error)?.message);
      }
    }
    const revoked = !has || !!revokeTx;
    let next = rec;
    if ((on.cancelled || revoked) && (rec.status !== "cancelled" || revokeTx !== rec.revokeTx)) {
      next = { ...rec, status: "cancelled", ...(revokeTx ? { revokeTx } : {}) };
      await saveSub(next);
    }

    // Right after a revoke, the agent tries to collect (simulation only) and must be refused.
    // A key read can lag the revoke by a few seconds, so it tries up to 4 times.
    let blocked = next.refusals?.find((r) => r.source === "revoke") ?? null;
    if (revoked && !blocked) {
      for (let i = 0; i < 4 && !blocked; i++) {
        if (i) await new Promise((r) => setTimeout(r, RETRY_MS));
        try {
          ({ rec: next, refusal: blocked } = await proveBlocked(next, "revoke"));
        } catch (e) {
          console.warn(`[sync] sub ${rec.id}: blocked check failed`, (e as Error)?.message);
        }
      }
      if (blocked) await notifyBlocked(next, (await allPlans())[next.planId]?.name ?? (await chain().getPlan(next.planId)).name);
    }
    return c.json({ ok: true, status: next.status, blocked });
  });

  app.post("/api/telegram/link", async (c) => {
    const b = await c.req.json<{ wallet: string }>().catch(() => null);
    if (!b?.wallet || !isAddress(b.wallet)) return c.json({ error: "bad wallet" }, 400);
    if (!cfg.telegram.botUsername) return c.json({ error: "bot not configured" }, 503);
    const code = await createLinkCode(b.wallet);
    return c.json({ link: `https://t.me/${cfg.telegram.botUsername}?start=${code}` });
  });

  // Public, like everything here that is looked up by address: so only yes or no, never the chat.
  app.get("/api/telegram/status/:addr", async (c) => {
    const addr = c.req.param("addr");
    if (!isAddress(addr)) return c.json({ error: "bad wallet" }, 400);
    c.header("cache-control", "no-store");
    return c.json({ connected: (await chatOfWallet(addr)) !== null });
  });

  app.post("/api/plans/refresh", (c) => {
    invalidatePlans();
    return c.json({ ok: true });
  });

  return app;
}

