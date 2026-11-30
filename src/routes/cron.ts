// Vercel Cron: GET /api/cron/daily at 01:00 UTC (on Hobby it fires at any time between 01:00 and 01:59).
//
// Time limit: a Hobby function lives at most 300 s (maxDuration in vercel.json). So each invocation:
//   1. answers 202 right away and does the work in waitUntil (the cron caller never times out),
//   2. charges subscriptions one by one and stops starting new ones before ~240 s,
//   3. if some are left, calls itself again (hop+1, after=<last id>) for a fresh 300 s budget.
// Each subscription is claimed per billing period in Redis before sending, and the contract
// refuses a second charge for a period, so hops, duplicate cron deliveries and manual re-runs
// (same URL + secret) never charge anyone twice. Re-running is always safe.
import { Hono, type Context } from "hono";
import { timingSafeEqual } from "node:crypto";
import { cfg } from "../lib/config.js";
import { background } from "../lib/background.js";
import { runChargeBatch } from "../agent/charger.js";
import { listSubIds, getSubs, getClaim } from "../lib/store.js";
import { chain } from "../lib/chain.js";
import { periodIndex } from "../lib/billing.js";

const BUDGET_MS = 240_000; // headroom under the 300 s Hobby limit
const PER_SUB_RESERVE = 45_000;
const MAX_HOPS = 20;

function authorized(c: Context): boolean {
  const want = `Bearer ${cfg.cronSecret}`;
  const got = c.req.header("authorization") ?? "";
  if (!cfg.cronSecret || cfg.cronSecret.length < 16) return false; // refuse when unset/weak
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createCronApp() {
  const app = new Hono();

  app.get("/api/cron/daily", (c) => {
    if (!authorized(c)) return c.json({ error: "unauthorized" }, 401);
    const hop = Number(c.req.query("hop") ?? "0");
    const afterQ = c.req.query("after");
    const after = afterQ === undefined ? undefined : Number(afterQ);
    if (!(Number.isInteger(hop) && hop >= 0 && hop <= MAX_HOPS) || (after !== undefined && !(Number.isInteger(after) && after >= 0)))
      return c.json({ error: "bad params" }, 400);

    background(`cron hop ${hop}`, async () => {
      const r = await runChargeBatch({ budgetMs: BUDGET_MS, perSubReserveMs: PER_SUB_RESERVE, startAfter: after });
      console.log(`[cron] hop=${hop} processed=${r.processed} charged=${r.charged} remaining=${r.remaining} ${r.ms}ms`);
      if (r.remaining > 0 && r.lastId !== undefined && hop < MAX_HOPS) {
        // Wait only for the 202 of the next hop; it does its own work in its own invocation.
        const next = await fetch(`${cfg.publicUrl()}/api/cron/daily?hop=${hop + 1}&after=${r.lastId}`, {
          headers: { authorization: `Bearer ${cfg.cronSecret}` },
        });
        console.log(`[cron] continued -> hop ${hop + 1}: ${next.status}`);
      }
    });
    return c.json({ accepted: true, hop, after: after ?? null }, 202);
  });

  // Per-subscription state: billing status and this period's claim. A "pending" claim older than
  // 15 min is retried by the next run after it re-reads lastPaid from the chain.
  app.get("/api/cron/status", async (c) => {
    if (!authorized(c)) return c.json({ error: "unauthorized" }, 401);
    const subs = await getSubs(await listSubIds());
    const now = Math.floor(Date.now() / 1000);
    const rows = await Promise.all(
      subs.map(async (s) => {
        const p = await chain().getPlan(s.planId);
        const period = periodIndex(p.period, now);
        const claim = await getClaim(s.id, period);
        return { id: s.id, planId: s.planId, wallet: s.wallet, status: s.status, period, claim: claim?.state ?? null, txHash: claim?.txHash, lastError: s.lastError,
          ...(s.revokeTx ? { revokeTx: s.revokeTx } : {}), ...(s.refusals?.length ? { refusals: s.refusals } : {}) };
      }),
    );
    const count = (k: string) => rows.filter((r) => r.status === k).length;
    return c.json({
      total: rows.length,
      active: count("active"), grace: count("grace"), paused: count("paused"), cancelled: count("cancelled"), ended: count("ended"),
      subscriptions: rows,
    });
  });

  return app;
}
