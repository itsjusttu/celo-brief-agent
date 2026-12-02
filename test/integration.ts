// Integration test. Runs offline, with no secrets and no open ports: Redis (Upstash REST) and
// Telegram are faked inside this process, any other network call fails the run, and the chain is a
// fake that applies RecurraBilling's rules. No transaction, no money. Run: npm test
// Covers: subscription registration guards, the charger (due/paid/ended/revoked, grace -> paused,
// resume, stale claims, parallel runs never pay twice), cron + webhook auth, Telegram linking,
// dashboard data, pages and the agent card.
import { generatePrivateKey } from "viem/accounts";
import type { Address, Hex } from "viem";

// ---------- fake Upstash REST ----------
const kv = new Map<string, string>(), sets = new Map<string, Set<string>>(), lists = new Map<string, string[]>();
const exp = new Map<string, number>();
const alive = (k: string) => { const e = exp.get(k); if (e && e < Date.now()) { kv.delete(k); exp.delete(k); } return kv.has(k); };
function run(cmd: string[]): unknown {
  const [c, ...a] = cmd.map(String); const C = c.toUpperCase();
  switch (C) {
    case "SET": {
      const [k, v, ...o] = a; const up = o.map((x) => x.toUpperCase());
      if (up.includes("NX") && alive(k)) return null;
      kv.set(k, v); exp.delete(k);
      const i = up.indexOf("EX"); if (i >= 0) exp.set(k, Date.now() + Number(o[i + 1]) * 1000);
      return "OK";
    }
    case "GET": return alive(a[0]) ? kv.get(a[0]) : null;
    case "GETDEL": { const v = alive(a[0]) ? kv.get(a[0])! : null; kv.delete(a[0]); return v; }
    case "DEL": { let n = 0; for (const k of a) if (kv.delete(k)) n++; return n; }
    case "MGET": return a.map((k) => (alive(k) ? kv.get(k) : null));
    case "SADD": { const s = sets.get(a[0]) ?? new Set(); sets.set(a[0], s); let n = 0; for (const m of a.slice(1)) if (!s.has(m)) { s.add(m); n++; } return n; }
    case "SMEMBERS": return [...(sets.get(a[0]) ?? [])];
    case "LPUSH": { const l = lists.get(a[0]) ?? []; lists.set(a[0], l); l.unshift(...a.slice(1).reverse()); return l.length; }
    case "LTRIM": { const l = lists.get(a[0]) ?? []; lists.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return "OK"; }
    case "LRANGE": { const l = lists.get(a[0]) ?? []; const e = Number(a[2]); return l.slice(Number(a[1]), e < 0 ? undefined : e + 1); }
    default: throw new Error("fake upstash: unsupported " + C);
  }
}

// ---------- no network: every fetch() is answered here ----------
const telegramSent: { chat_id: string; text: string }[] = [];
const networkCalls: string[] = []; // anything that is neither the fake Redis nor the fake Telegram
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const body = () => JSON.parse(String(init?.body));
  if (url.origin === "https://redis.test") {
    const j = body();
    return Response.json(/^\/(multi-exec|pipeline)/.test(url.pathname) ? j.map((c: string[]) => ({ result: run(c) })) : { result: run(j) });
  }
  if (url.href === "https://api.telegram.org/bottest-token/sendMessage") {
    telegramSent.push(body());
    return Response.json({ ok: true });
  }
  networkCalls.push(url.href);
  throw new TypeError(`network call in an offline test: ${url.href}`);
}) as typeof fetch;

Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "t",
  PUBLIC_URL: "http://localhost:8078", APP_URL: "http://app.localhost:8078", CRON_SECRET: "test-cron-secret-1234567890",
  TELEGRAM_WEBHOOK_SECRET: "tg-secret-abcdefghijkl", TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_BOT_USERNAME: "recurra_bot",
  SESSION_ENC_KEY: "11".repeat(32), BLOCKED_RETRY_MS: "10", CELO_ASSIGNED_CODE: "celo_9eb672380885", AGENT_ID: "10173", GRACE_DAYS: "3",
});

const { signerFromPrivateKey, deserializeSession, keyHashForSessionOrKey } = await import("@altananetwork/sdk");
const store = await import("../src/lib/store.js");
const { setChain, ChainError } = await import("../src/lib/chain.js");
const { periodIndex, periodStart, Period } = await import("../src/lib/billing.js");
const { chargeOne, runChargeBatch, resume } = await import("../src/agent/charger.js");
const { createApp } = await import("../src/service.js");
type Plan = import("../src/lib/billing.js").Plan;

// ---------- fake chain: RecurraBilling's rules ----------
const MERCHANT = "0x000000000000000000000000000000000000beef" as Address;
const plans: Plan[] = [
  { id: 0, owner: MERCHANT, payout: MERCHANT, price: 1_000_000n, period: Period.Month, active: true, name: "Alpha", description: "" },
  { id: 1, owner: MERCHANT, payout: MERCHANT, price: 250_000n, period: Period.Week, active: true, name: "Alpha Weekly", description: "" },
];
type FSub = { subscriber: Address; planId: number; lastPaid: number; lastPeriod: number; cancelled: boolean; keyHash: Hex };
const subs: FSub[] = [];
const granted = new Set<string>(); // wallet|keyHash
const funds = new Map<string, { balance: bigint; allowance: bigint }>();
const grants = new Map<string, string>(); // grant tx -> wallet|keyHash it authorized
const revokes = new Map<string, string>(); // revoke tx -> wallet|keyHash it revoked
let tryPayCalls = 0;
let grantReadFails = false;
const receipts = new Map<string, { subscribed: any[]; charged: any[] }>();
let clock = Date.now(); // ms, the fake chain's "now"
let payCalls = 0;
let payError: string | null = null;
/** How a sent charge behaves: "reverts" (mined, charges nothing), "lost" (lands, then the relay answer is lost), "late" (not mined yet). */
let payMode: "ok" | "reverts" | "lost" | "late" = "ok";
let receiptReadFails = false;
const lateCharges: (() => void)[] = [];
const tx = () => ("0x" + [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")) as Hex;

const chainLogs: ({ block: number } & import("../src/lib/chain.js").BillingLog)[] = [];
let headBlock = 0, logCalls = 0, widest = 0;

setChain({
  async blockNumber() { return headBlock; },
  async billingLogs(from, to) { logCalls++; widest = Math.max(widest, to - from + 1); return chainLogs.filter((l) => l.block >= from && l.block <= to); },
  async planCount() { return plans.length; },
  async getPlan(id) { return plans[id]; },
  async getSubscription(id) { return { ...subs[id] }; },
  async usdtState(w) { return funds.get(w.toLowerCase()) ?? { balance: 0n, allowance: 0n }; },
  async hasKey(w, k) { return granted.has(`${w.toLowerCase()}|${k.toLowerCase()}`); },
  async isRevoke(h, w, k) {
    return revokes.get(h) === `${w.toLowerCase()}|${k.toLowerCase()}`;
  },
  // Like the relay: a key the wallet does not hold is refused; any other attempt would go through. Never pays.
  async tryPay(_session, id) {
    tryPayCalls++;
    const s = subs[id];
    return granted.has(`${s.subscriber.toLowerCase()}|${s.keyHash.toLowerCase()}`)
      ? { refused: false }
      : { refused: true, code: "KEY_NOT_AUTHORIZED", message: `Key hash ${s.keyHash} is unknown` };
  },
  async isGrant(h, w, k) {
    if (grantReadFails) throw new Error("RPC down");
    return grants.get(h) === `${w.toLowerCase()}|${k.toLowerCase()}`;
  },
  async billingEvents(h) {
    if (receiptReadFails) throw new Error("timed out waiting for the receipt");
    const r = receipts.get(h);
    if (!r) throw new ChainError("tx_failed", "no receipt");
    return r;
  },
  async pay(_session, id) {
    payCalls++;
    await new Promise((r) => setTimeout(r, 30)); // let parallel runs overlap
    if (payError) throw new ChainError(payError, payError);
    const s = subs[id], p = plans[s.planId];
    const cur = periodIndex(p.period, Math.floor(clock / 1000));
    if (s.cancelled) throw new ChainError("SubscriptionCancelled", "cancelled");
    if (!granted.has(`${s.subscriber.toLowerCase()}|${s.keyHash.toLowerCase()}`)) throw new ChainError("call_not_permitted", "revoked");
    if (cur <= s.lastPaid) throw new ChainError("AlreadyPaid", "AlreadyPaid");
    if (cur > s.lastPeriod) throw new ChainError("SubscriptionEnded", "SubscriptionEnded");
    const h = tx();
    if (payMode === "reverts") return h; // mined, reverted: no receipt events, nothing paid
    const land = () => {
      const f = funds.get(s.subscriber.toLowerCase())!;
      f.balance -= p.price; f.allowance -= p.price; s.lastPaid = cur;
      receipts.set(h, { subscribed: [], charged: [{ subId: id, planId: p.id, subscriber: s.subscriber, period: cur, amount: p.price }] });
    };
    if (payMode === "late") { lateCharges.push(land); return h; }
    land();
    if (payMode === "lost") throw new ChainError("network", "fetch failed");
    return h;
  },
});

/** What the checkout does on chain: a session key, then subscribe() charging the current period. */
function onchainSubscribe(planId: number, periods: number, opts: { grant?: boolean } = {}) {
  const sessionKey = generatePrivateKey();
  const signer = signerFromPrivateKey(sessionKey);
  const wallet = ("0x" + (subs.length + 1).toString(16).padStart(40, "a")) as Address;
  const p = plans[planId];
  const cur = periodIndex(p.period, Math.floor(clock / 1000));
  const serializedSession = {
    walletAddress: wallet, publicKey: signer.publicKey,
    permissions: { calls: [{ to: "0x0000000000000000000000000000000000000b11", signature: "pay(uint256)" }], spend: [{ token: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", limit: String(p.price), period: p.period === 0 ? "week" : "month" }] },
    expiry: periodStart(p.period, cur + periods) + 86400,
  } as any;
  const keyHash = keyHashForSessionOrKey(deserializeSession(serializedSession, signer));
  if (opts.grant !== false) granted.add(`${wallet.toLowerCase()}|${keyHash.toLowerCase()}`);
  const grantTx = tx();
  grants.set(grantTx, `${wallet.toLowerCase()}|${keyHash.toLowerCase()}`);
  const subId = subs.length;
  subs.push({ subscriber: wallet, planId, lastPaid: cur, lastPeriod: cur + periods - 1, cancelled: false, keyHash });
  funds.set(wallet.toLowerCase(), { balance: 10_000_000n - p.price, allowance: p.price * BigInt(periods - 1) });
  const h = tx();
  receipts.set(h, {
    subscribed: [{ subId, planId, subscriber: wallet, keyHash, firstPeriod: cur, lastPeriod: cur + periods - 1 }],
    charged: [{ subId, planId, subscriber: wallet, period: cur, amount: p.price }],
  });
  return { subId, wallet, sessionKey, serializedSession, keyHash, txHash: h, grantTx };
}

const app = createApp();
let pass = 0, fail = 0;
const check = (name: string, cond: boolean, extra: unknown = "") => { cond ? pass++ : fail++; console.log(`${cond ? "✅" : "❌"} ${name}`, cond ? "" : extra); };
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const register = (s: ReturnType<typeof onchainSubscribe>, override: Record<string, unknown> = {}) =>
  post("/api/subscriptions", { txHash: s.txHash, serializedSession: s.serializedSession, sessionPrivateKey: s.sessionKey, ...override });
const nextPeriodMs = (p: Plan, ms: number) => (periodStart(p.period, periodIndex(p.period, Math.floor(ms / 1000)) + 1) + 3600) * 1000;

// ---------- registration guards ----------
const a = onchainSubscribe(1, 4);
check("register: empty body -> 400", (await post("/api/subscriptions", {})).status === 400);
check("register: key does not match session -> 400", (await register(a, { sessionPrivateKey: generatePrivateKey() })).status === 400);
check("register: unknown tx -> 400", (await register(a, { txHash: tx() })).status === 400);
const notGranted = onchainSubscribe(1, 4, { grant: false });
check("register: key not granted on chain -> 400", (await register(notGranted)).status === 400);
const other = onchainSubscribe(1, 4);
check("register: someone else's subscribe tx -> 400", (await register(a, { txHash: other.txHash })).status === 400);
const r1 = await register(a);
const j1 = (await r1.json()) as any;
check("register: valid -> 200 + created + telegram link", r1.status === 200 && j1.created === true && j1.subId === a.subId && /t\.me\/recurra_bot\?start=/.test(j1.telegramLink), j1);
const r2 = (await (await register(a)).json()) as any;
check("register: second POST is idempotent", r2.created === false);
check("register: first charge logged once", (await store.chargesOfSub(a.subId)).length === 1);

// ---------- charger ----------
const plan1 = plans[1];
const recA = (await store.getSub(a.subId))!;
check("charge: already paid this period -> skipped, no pay call", (await chargeOne(recA, clock)).kind === "skipped" && payCalls === 0);

clock = nextPeriodMs(plan1, clock);
const out = await chargeOne((await store.getSub(a.subId))!, clock);
check("charge: next week -> charged", out.kind === "charged" && payCalls === 1, out);
check("charge: logged for subscriber + merchant", (await store.chargesOfSub(a.subId)).length === 2 && (await store.chargesOfPlan(1)).length === 2);
const again = await chargeOne((await store.getSub(a.subId))!, clock);
check("charge: same week again -> skipped, no pay call", again.kind === "skipped" && payCalls === 1, again);

// parallel runs in a new period: exactly one pay
clock = nextPeriodMs(plan1, clock);
const before = payCalls;
await Promise.all([runChargeBatch({ budgetMs: 60_000, perSubReserveMs: 0, nowMs: clock }), runChargeBatch({ budgetMs: 60_000, perSubReserveMs: 0, nowMs: clock })]);
check("charge: two overlapping runs pay once", payCalls - before === 1 && subs[a.subId].lastPaid === periodIndex(Period.Week, Math.floor(clock / 1000)), payCalls - before);

// stale pending claim (function died mid-send) on an unpaid period is retried
clock = nextPeriodMs(plan1, clock);
const curA = periodIndex(Period.Week, Math.floor(clock / 1000));
await store.redis().set(`rc:claim:${a.subId}:${curA}`, { state: "pending", at: Date.now() - 20 * 60_000 });
const st = await chargeOne((await store.getSub(a.subId))!, clock);
check("charge: stale pending + unpaid on chain -> retried and charged", st.kind === "charged", st);
const fresh = onchainSubscribe(1, 4);
await register(fresh);
clock = nextPeriodMs(plan1, clock);
await store.redis().set(`rc:claim:${fresh.subId}:${periodIndex(Period.Week, Math.floor(clock / 1000))}`, { state: "pending", at: Date.now() });
check("charge: fresh pending claim -> not touched", (await chargeOne((await store.getSub(fresh.subId))!, clock)).kind === "skipped");

// ended after the agreed periods (a: 4 periods, all paid now)
clock = nextPeriodMs(plan1, clock);
const ended = await chargeOne((await store.getSub(a.subId))!, clock);
check("charge: after last period -> ended", ended.kind === "skipped" && (await store.getSub(a.subId))!.status === "ended", ended);

// revoked key -> cancelled without sending
const b = onchainSubscribe(0, 12);
await register(b);
granted.delete(`${b.wallet.toLowerCase()}|${b.keyHash.toLowerCase()}`);
const pc = payCalls;
const rv = await chargeOne((await store.getSub(b.subId))!, nextPeriodMs(plans[0], clock));
check("charge: revoked key -> cancelled, no pay call", rv.kind === "skipped" && (await store.getSub(b.subId))!.status === "cancelled" && payCalls === pc, rv);

// insufficient funds -> grace (daily retry) -> paused after GRACE_DAYS -> resume
const c = onchainSubscribe(0, 12);
await register(c);
funds.get(c.wallet.toLowerCase())!.balance = 0n;
let t0 = nextPeriodMs(plans[0], clock);
const f1 = await chargeOne((await store.getSub(c.subId))!, t0);
const s1 = (await store.getSub(c.subId))!;
check("dunning: no USDT -> grace, claim released", f1.kind === "failed" && f1.code === "insufficient_funds" && s1.status === "grace" && !(await store.getClaim(c.subId, s1.failingPeriod!)), f1);
await chargeOne(s1, t0 + 86_400_000);
check("dunning: day 2 still grace", (await store.getSub(c.subId))!.status === "grace");
await chargeOne((await store.getSub(c.subId))!, t0 + 3 * 86_400_000 + 1);
const s3 = (await store.getSub(c.subId))!;
check("dunning: after 3 days -> paused", s3.status === "paused");
const pc2 = payCalls;
await chargeOne(s3, t0 + 4 * 86_400_000);
check("dunning: paused -> not retried", payCalls === pc2);
funds.get(c.wallet.toLowerCase())!.balance = 5_000_000n;
await resume(s3);
clock = t0 + 4 * 86_400_000; // the fake chain's time follows the run's time
const rs = await chargeOne((await store.getSub(c.subId))!, clock);
check("dunning: resume after top-up -> charged", rs.kind === "charged", rs);

// contract says AlreadyPaid (e.g. a charge from an earlier run landed late) -> settled, not a failure
const d = onchainSubscribe(1, 4);
await register(d);
const td = nextPeriodMs(plan1, clock);
subs[d.subId].lastPaid = periodIndex(Period.Week, Math.floor(td / 1000)) - 1; // chain read says unpaid...
payError = "AlreadyPaid"; // ...but the send finds it paid
const ap = await chargeOne((await store.getSub(d.subId))!, td);
payError = null;
check("charge: AlreadyPaid from contract -> skipped, status stays active", ap.kind === "skipped" && (await store.getSub(d.subId))!.status === "active", ap);

// a sent charge is only "paid" once the chain says so
{
  const paidMsgs = (w: string) => telegramSent.filter((m) => m.text.startsWith("💳 Paid") && m.text.includes("Alpha Weekly")).length;
  const e = onchainSubscribe(1, 6);
  await register(e);
  await store.bindChat(e.wallet, "9090");
  let t = nextPeriodMs(plan1, clock);
  clock = t;
  const cur = () => periodIndex(Period.Week, Math.floor(clock / 1000));

  // reverted on chain: not paid, grace, no "Paid" message, the period is free to retry
  payMode = "reverts";
  let before = paidMsgs(e.wallet), logs = (await store.chargesOfSub(e.subId)).length;
  const rv = await chargeOne((await store.getSub(e.subId))!, t);
  payMode = "ok";
  const sv = (await store.getSub(e.subId))!;
  check("confirm: a reverted charge is a failure, not a payment",
    rv.kind === "failed" && rv.code === "tx_failed" && sv.status === "grace" && paidMsgs(e.wallet) === before &&
    (await store.chargesOfSub(e.subId)).length === logs && !(await store.getClaim(e.subId, cur())), [rv, sv.status]);
  const retry = await chargeOne(sv, t + 86_400_000);
  check("confirm: the next day's run charges it", retry.kind === "charged" && (await store.getSub(e.subId))!.status === "active", retry);

  // receipt can't be read, but the chain shows the period paid: paid, logged once, one message
  t = nextPeriodMs(plan1, t); clock = t;
  receiptReadFails = true;
  before = paidMsgs(e.wallet); logs = (await store.chargesOfSub(e.subId)).length;
  const rr = await chargeOne((await store.getSub(e.subId))!, t);
  receiptReadFails = false;
  check("confirm: receipt unreadable but paid on chain -> charged, logged with the plan price",
    rr.kind === "charged" && (await store.chargesOfSub(e.subId)).length === logs + 1 && (await store.chargesOfSub(e.subId))[0].amount === "250000" &&
    paidMsgs(e.wallet) === before + 1 && (await store.getClaim(e.subId, cur()))?.state === "ok", rr);

  // not mined yet and the receipt can't be read: the claim stays pending with the hash
  t = nextPeriodMs(plan1, t); clock = t;
  payMode = "late"; receiptReadFails = true;
  before = paidMsgs(e.wallet); logs = (await store.chargesOfSub(e.subId)).length;
  const pc0 = payCalls;
  const un = await chargeOne((await store.getSub(e.subId))!, t);
  payMode = "ok"; receiptReadFails = false;
  const cl = await store.getClaim(e.subId, cur());
  check("confirm: unconfirmed -> no message, no log, claim kept pending with the hash",
    un.kind === "failed" && un.code === "unconfirmed" && cl?.state === "pending" && !!cl.txHash && paidMsgs(e.wallet) === before &&
    (await store.chargesOfSub(e.subId)).length === logs && (await store.getSub(e.subId))!.status === "active", [un, cl]);
  const again = await chargeOne((await store.getSub(e.subId))!, t + 60_000);
  check("confirm: a run while it is still unconfirmed sends nothing", again.kind === "skipped" && payCalls === pc0 + 1, again);
  lateCharges.splice(0).forEach((land) => land()); // it lands
  const late = await chargeOne((await store.getSub(e.subId))!, t + 2 * 60_000);
  check("confirm: once it lands, the next run settles it from the hash: logged once, one message",
    late.kind === "skipped" && (await store.getClaim(e.subId, cur()))?.state === "ok" && (await store.getClaim(e.subId, cur()))?.txHash === cl?.txHash &&
    (await store.chargesOfSub(e.subId)).length === logs + 1 && paidMsgs(e.wallet) === before + 1 && payCalls === pc0 + 1, late);

  // the relay's answer is lost after the charge landed: settled, no grace, no warning
  t = nextPeriodMs(plan1, t); clock = t;
  payMode = "lost";
  const warn = telegramSent.filter((m) => m.text.startsWith("⚠️")).length;
  const lo = await chargeOne((await store.getSub(e.subId))!, t);
  payMode = "ok";
  check("confirm: relay answer lost but paid on chain -> settled, status active, no warning",
    lo.kind === "skipped" && (await store.getSub(e.subId))!.status === "active" && (await store.getClaim(e.subId, cur()))?.state === "ok" &&
    telegramSent.filter((m) => m.text.startsWith("⚠️")).length === warn, lo);
}

// ---------- the transaction that granted the key ----------
{
  const shown = async (wallet: string) => ((await (await app.request(`/api/wallet/${wallet}`)).json()) as any).subscriptions[0].grantTx;
  const g = onchainSubscribe(1, 4), h = onchainSubscribe(1, 4), i = onchainSubscribe(1, 4), k = onchainSubscribe(1, 4);

  const r = (await (await register(g, { grantTxHash: g.grantTx })).json()) as any;
  check("grant tx: confirmed on chain -> stored and returned", r.created === true && (await store.getSub(g.subId))!.grantTx === g.grantTx && (await shown(g.wallet)) === g.grantTx, r);
  await register(g, { grantTxHash: h.grantTx });
  check("grant tx: a second POST can't replace it", (await store.getSub(g.subId))!.grantTx === g.grantTx);

  const r2 = await register(h, { grantTxHash: g.grantTx }); // real, but it granted another wallet's key
  check("grant tx: one that granted another key is not stored, and the subscription is still registered",
    r2.status === 200 && ((await r2.json()) as any).created === true && !("grantTx" in (await store.getSub(h.subId))!) && (await shown(h.wallet)) === null);

  grantReadFails = true;
  const r3 = await register(i, { grantTxHash: i.grantTx });
  grantReadFails = false;
  check("grant tx: RPC down -> not stored, still registered, first charge still logged",
    r3.status === 200 && ((await r3.json()) as any).created === true && (await shown(i.wallet)) === null && (await store.chargesOfSub(i.subId)).length === 1);

  let odd = true;
  for (const bad of ["0x1234", "<script>", 42, null, { a: 1 }, ["0x" + "1".repeat(64)]]) {
    const s = onchainSubscribe(1, 4), res = await register(s, { grantTxHash: bad });
    odd &&= res.status === 200 && !("grantTx" in (await store.getSub(s.subId))!);
  }
  check("grant tx: malformed values are ignored, the subscription is registered", odd);

  await register(k); // a page loaded before this release sends no grant hash
  check("grant tx: older checkout pages (no hash) still work", (await store.getSub(k.subId))!.status === "active" && (await shown(k.wallet)) === null);

  // the charger, grace and resume rewrite the record: the hash must survive
  funds.get(g.wallet.toLowerCase())!.balance = 0n;
  const at = nextPeriodMs(plan1, clock);
  await chargeOne((await store.getSub(g.subId))!, at);
  const inGrace = (await store.getSub(g.subId))!;
  await resume(inGrace);
  const back = (await store.getSub(g.subId))!;
  check("grant tx: survives grace and resume", inGrace.status === "grace" && inGrace.grantTx === g.grantTx && back.status === "active" && back.grantTx === g.grantTx, [inGrace.status, back.status]);

  // subscription #0 was made before hashes were kept
  const KEY0 = "0xfbdbe8892bb23ba7e54b6931b5573c4185949e6d92ea50f8f54eb16f4755fb26", GRANT0 = "0xe0ca33faa53f611e26061c780104f6a65ceea8c2d8723350903b320f1fb0e375";
  check("grant tx: subscription #0 gets its known hash by key, in any letter case; other keys get none",
    store.grantTxOf({ keyHash: KEY0 }) === GRANT0 && store.grantTxOf({ keyHash: KEY0.toUpperCase().replace("0X", "0x") as Hex }) === GRANT0 && store.grantTxOf({ keyHash: k.keyHash }) === null);

  // the on-chain check itself, on the first log of that real transaction
  const { authorizesKey } = await import("../src/lib/chain.js");
  const WALLET0 = "0x3F8D590356b424a5AA7E12ec8DF7617F394265a5" as Address;
  const AUTH = "0x3d3a48be5a98628ecf98a6201185102da78bbab8f63a4b2d6b9eef354f5131f5" as Hex;
  const log = { address: WALLET0.toLowerCase() as Address, topics: [AUTH, KEY0] as Hex[] };
  check("grant check: accepts the real Authorized event", authorizesKey([log], WALLET0, KEY0));
  check("grant check: refuses another wallet, another key, another event, or no events",
    !authorizesKey([log], MERCHANT, KEY0) && !authorizesKey([log], WALLET0, k.keyHash) && !authorizesKey([{ ...log, topics: [KEY0, KEY0] }], WALLET0, KEY0) && !authorizesKey([{ ...log, topics: [AUTH] }], WALLET0, KEY0) && !authorizesKey([], WALLET0, KEY0));
}

// time budget
// budget minus the per-subscription reserve is below zero: the run must not start any subscription
const tiny = await runChargeBatch({ budgetMs: 1, perSubReserveMs: 1_000, nowMs: clock });
check("batch: tiny budget -> nothing processed, all remaining", tiny.processed === 0 && tiny.remaining > 0, tiny);

// ---------- API views ----------
const wv = (await (await app.request(`/api/wallet/${c.wallet}`)).json()) as any;
check("wallet view: subscriber sees its subscription", wv.subscriptions.length === 1 && wv.subscriptions[0].plan.name === "Alpha" && wv.subscriptions[0].sessionPublicKey);
const mv = (await (await app.request(`/api/wallet/${MERCHANT}`)).json()) as any;
check("wallet view: merchant sees plans, subscribers, payments", mv.merchant.plans.length === 2 && mv.merchant.activeSubscribers >= 2 && mv.merchant.recent.length > 0, mv.merchant);
check("plans API lists plans", ((await (await app.request("/api/plans")).json()) as any).plans.length === 2);

// ---------- public totals ----------
{
  const { resetStatsCache } = await import("../src/lib/stats.js");
  const { cfg } = await import("../src/lib/config.js");
  const start = cfg.billingFromBlock, wallet = (n: number) => ("0x" + String(n).padStart(40, "0")) as Address;
  const stats = async () => { resetStatsCache(); const r = await app.request("/api/stats"); return { status: r.status, ...((await r.json()) as any) }; };
  chainLogs.push(
    { block: start, kind: "subscribed", subscriber: wallet(1) }, { block: start, kind: "charged", amount: 250_000n },
    { block: start + 4_999, kind: "subscribed", subscriber: wallet(2) }, { block: start + 5_000, kind: "charged", amount: 1_000_000n },
    { block: start + 12_000, kind: "subscribed", subscriber: wallet(1) },
  );
  headBlock = start + 20_000;
  const s1 = await stats();
  check("stats: subscribers (unique), subscriptions, charges and USDT counted from events", s1.subscribers === 2 && s1.subscriptions === 3 && s1.charges === 2 && s1.collectedUsdt === "1.25", s1);
  check("stats: never asks for more than 5,000 blocks of logs", widest <= 5_000, widest);
  chainLogs.push({ block: headBlock - 100, kind: "charged", amount: 250_000n }); // new, seen before it has settled
  const s2 = await stats();
  headBlock += 5_000;
  const calls = logCalls, s3 = await stats();
  check("stats: a new charge is counted once, before and after it settles", s2.charges === 3 && s3.charges === 3 && s3.collectedUsdt === "1.5", [s2, s3]);
  check("stats: settled blocks are not read again", logCalls - calls <= 3, logCalls - calls);
  headBlock += 5_000 * 61;
  check("stats: 503 instead of half-counted totals after a long gap, then right", (await stats()).status === 503 && (await stats()).charges === 3);
}
check("plan API: unknown -> 404", (await app.request("/api/plans/99")).status === 404);

// ---------- cron + webhook auth ----------
const auth = { authorization: "Bearer test-cron-secret-1234567890" };
check("cron without auth -> 401", (await app.request("/api/cron/daily")).status === 401);
check("cron wrong secret -> 401", (await app.request("/api/cron/daily", { headers: { authorization: "Bearer nope-nope-nope-nope" } })).status === 401);
check("cron bad params -> 400", (await app.request("/api/cron/daily?hop=99", { headers: auth })).status === 400);
check("cron right secret -> 202", (await app.request("/api/cron/daily?after=999", { headers: auth })).status === 202);
const cs = (await (await app.request("/api/cron/status", { headers: auth })).json()) as any;
check("cron status lists subscriptions", cs.total >= 5 && cs.paused === 0 && cs.ended === 1, cs);

const tg = (body: unknown, secret = "tg-secret-abcdefghijkl") => post("/api/telegram", body, { "x-telegram-bot-api-secret-token": secret });
check("webhook wrong secret -> 401", (await tg({}, "wrong-secret-zzzzzzzz")).status === 401);
const tgStatus = async (a: string) => { const r = await app.request(`/api/telegram/status/${a}`); return { status: r.status, cache: r.headers.get("cache-control"), text: await r.text() }; };
check("telegram status: not connected before /start, never cached", JSON.stringify(await tgStatus(c.wallet)) === JSON.stringify({ status: 200, cache: "no-store", text: '{"connected":false}' }), await tgStatus(c.wallet));
check("telegram status: bad address -> 400", (await tgStatus("0x123")).status === 400);
const code = await store.createLinkCode(c.wallet);
check("telegram status: asking for a link is not a connection yet", (await tgStatus(c.wallet)).text === '{"connected":false}');
check("webhook /start <code> -> 200", (await tg({ message: { chat: { id: 4242, type: "private" }, text: `/start ${code}` } })).status === 200);
await new Promise((r) => setTimeout(r, 100));
check("chat linked to wallet", (await store.walletOfChat("4242")) === c.wallet.toLowerCase());
check("telegram status: connected after /start, in any letter case, without revealing the chat",
  (await tgStatus(c.wallet)).text === '{"connected":true}' && (await tgStatus(c.wallet.toLowerCase())).text === '{"connected":true}' && !(await tgStatus(c.wallet)).text.includes("4242"));
check("telegram status: other wallets are not affected", (await tgStatus(fresh.wallet)).text === '{"connected":false}');
{
  const settle = () => new Promise((r) => setTimeout(r, 100));
  const say = async (id: number, text: string) => {
    const from = telegramSent.length;
    await tg({ message: { chat: { id, type: "private" }, text } });
    await settle();
    return telegramSent.slice(from).filter((m) => String(m.chat_id) === String(id)).map((m) => m.text).join("\n");
  };
  check("telegram: /start <code> answers that the wallet is connected", telegramSent.some((m) => String(m.chat_id) === "4242" && m.text.includes("Connected to")), telegramSent);
  const linked = await say(4242, "/status");
  check("telegram: /status lists the wallet's subscriptions", linked.includes("Alpha: 1 USDT/month, active") && linked.includes("http://app.localhost:8078/#subscriptions"), linked);
  const hello = await say(777, "/start"), unknown = await say(777, "/status"), reused = await say(777, `/start ${code}`);
  check("telegram: /start without a code explains Recurra, and /status asks to connect a wallet", hello.includes("Recurra") && unknown.includes("No wallet connected yet"), [hello, unknown]);
  check("telegram: a used link is refused and links nothing", reused.includes("expired or was already used") && (await store.walletOfChat("777")) === null, reused);
  const again = await say(4242, "/start"), againCode = await say(4242, `/start ${code}`), want = `You're already connected to ${c.wallet.toLowerCase().slice(0, 6)}…. Send /status to see your subscriptions.`;
  check("telegram: /start when already connected says so, with or without a used code", again === want && againCode === want && !againCode.includes("expired"), [again, againCode]);
  const groups = telegramSent.length;
  await tg({ message: { chat: { id: -5, type: "group" }, text: "/status" } });
  await settle();
  check("telegram: messages in groups are ignored", telegramSent.length === groups);
}
check("link code is one-time", (await store.consumeLinkCode(code)) === null);

// ---------- revoke: the agent tries to collect, is refused, and says so ----------
{
  const say = (chat: string) => telegramSent.filter((m) => String(m.chat_id) === chat).map((m) => m.text);
  const revoked = onchainSubscribe(1, 4), active = onchainSubscribe(1, 4), other = onchainSubscribe(1, 4);
  for (const s of [revoked, active, other]) await register(s);
  await store.bindChat(revoked.wallet, "8800");
  const pay0 = payCalls, try0 = tryPayCalls;
  const key = `${revoked.wallet.toLowerCase()}|${revoked.keyHash.toLowerCase()}`;
  granted.delete(key);
  const revokeTx = tx();
  revokes.set(revokeTx, key);
  const sync = async (id: number, body: unknown) => (await post(`/api/subscriptions/${id}/sync`, body)).json() as Promise<any>;

  // 1. right after the revoke
  const r1 = await sync(revoked.subId, { revokeTxHash: revokeTx });
  await new Promise((r) => setTimeout(r, 50));
  const rec1 = (await store.getSub(revoked.subId))!;
  check("revoke: the agent tries to collect at once, by simulation only, and is refused",
    r1.status === "cancelled" && r1.blocked?.code === "KEY_NOT_AUTHORIZED" && rec1.refusals?.length === 1 && rec1.refusals[0].source === "revoke" && tryPayCalls === try0 + 1 && payCalls === pay0, [r1, rec1.refusals]);
  check("revoke: the revoke tx is checked on chain and kept", rec1.revokeTx === revokeTx);
  const m1 = say("8800");
  check("revoke: one Telegram message, with the revoke tx",
    m1.length === 1 && m1[0].startsWith("Revoked: the agent tried to collect and was refused on-chain. No further charges.") && m1[0].includes(`https://celoscan.io/tx/${revokeTx}`), m1);
  await sync(revoked.subId, { revokeTxHash: revokeTx });
  check("revoke: syncing again tries nothing and sends nothing more", tryPayCalls === try0 + 1 && say("8800").length === 1 && (await store.getSub(revoked.subId))!.refusals?.length === 1);
  const r2 = await sync(other.subId, { revokeTxHash: revokeTx }); // a real revoke, but of another key
  const otherRec = (await store.getSub(other.subId))!;
  check("revoke: a tx that revoked another key is ignored, and a key the wallet still holds is never tried",
    r2.status === "active" && otherRec.status === "active" && !("revokeTx" in otherRec) && r2.blocked === null && tryPayCalls === try0 + 1, r2);

  // 2. the due date
  const due = nextPeriodMs(plan1, clock);
  clock = due;
  const period = periodIndex(Period.Week, Math.floor(due / 1000));
  const lastPaidBefore = subs[revoked.subId].lastPaid;
  await runChargeBatch({ budgetMs: 60_000, perSubReserveMs: 0, nowMs: due });
  const rec2 = (await store.getSub(revoked.subId))!;
  check("due date: the revoked subscription is tried again by simulation, refused, and nothing is sent for it",
    rec2.refusals?.length === 2 && rec2.refusals[1].source === "cron" && rec2.refusals[1].period === period && subs[revoked.subId].lastPaid === lastPaidBefore && lastPaidBefore < period, rec2.refusals);
  check("due date: active subscriptions are charged as before", subs[active.subId].lastPaid === period && subs[other.subId].lastPaid === period);
  check("due date: no second Telegram message", say("8800").length === 1);
  const tries = tryPayCalls;
  await runChargeBatch({ budgetMs: 60_000, perSubReserveMs: 0, nowMs: due + 3_600_000 });
  check("due date: a second run in the same period records nothing new", (await store.getSub(revoked.subId))!.refusals?.length === 2 && tryPayCalls === tries);

  // 3. what the app shows
  const view = ((await (await app.request(`/api/wallet/${revoked.wallet}`)).json()) as any).subscriptions[0];
  check("wallet view: status, revoke tx and both refusals for the Subscriptions page",
    view.status === "cancelled" && view.revokeTx === revokeTx && view.refusals.length === 2 && view.refusals[0].code === "KEY_NOT_AUTHORIZED");

  // revoked outside the app (no sync call): the daily run finds it, proves it, and tells the subscriber once
  const outside = onchainSubscribe(1, 4);
  await register(outside);
  await store.bindChat(outside.wallet, "8801");
  granted.delete(`${outside.wallet.toLowerCase()}|${outside.keyHash.toLowerCase()}`);
  const next = nextPeriodMs(plan1, clock);
  clock = next;
  const pay1 = payCalls;
  const out = await chargeOne((await store.getSub(outside.subId))!, next);
  const outRec = (await store.getSub(outside.subId))!;
  check("revoked outside the app: cancelled, refusal recorded, one message, nothing sent",
    out.kind === "skipped" && outRec.status === "cancelled" && outRec.refusals?.length === 1 && say("8801").length === 1 && say("8801")[0].startsWith("Revoked: the agent tried") && payCalls === pay1, [out, outRec.refusals, say("8801")]);
}
{
  const { classifyRefusal } = await import("../src/lib/chain.js");
  const real = new Error("Key hash 0x37b4baacb3344e15984bc21a320d44bf7061fd40f440a1daa3f25df3c8e5735d is unknown. Try again; the debug log has the whole failure.");
  const r = classifyRefusal(real);
  let network = false;
  try { classifyRefusal(new TypeError("fetch failed")); } catch (e: any) { network = e.code === "network"; }
  check("refusal: the relay's real answer for a revoked key is read as KEY_NOT_AUTHORIZED; a network error proves nothing",
    r.refused && r.code === "KEY_NOT_AUTHORIZED" && !r.message.includes("Try again") && network, r);
}

// ---------- pages + agent card ----------
const home = await (await app.request("/")).text();
const appHtml = await (await app.request("/app")).text();
check("landing renders", home.includes("Recurra") && home.includes('data-page="landing"') && home.includes("10173"));
check("app: one menu with every tab, a place for the wallet, and a loading state",
  ["dashboard", "plans", "subscriptions", "profile", "help"].every((id) => appHtml.includes(`href="#${id}" data-tab="${id}"`)) && (appHtml.match(/<nav/g) ?? []).length === 1 && appHtml.includes('id="me"') && appHtml.includes('class="bone"'));
{
  const { readFileSync } = await import("node:fs");
  const read = (f: string) => readFileSync(new URL(`../src/web/client/${f}`, import.meta.url), "utf8");
  check("checkout: the network fee limit shown is the one granted (FEE_CAP)",
    read("wallet.ts").includes('FEE_CAP = parseEther("1")') && read("checkout.ts").includes('chip("Network fee limit", `${keep("1 CELO / ")}day`)'));
}
check("app shell renders", (await (await app.request("/app")).text()).includes('data-page="app"'));
check("canonical: landing on PUBLIC_URL, checkout on APP_URL", home.includes('rel="canonical" href="http://localhost:8078/"') && (await (await app.request("/s/1")).text()).includes('rel="canonical" href="http://app.localhost:8078/s/1"'));
check("page config carries both origins", appHtml.includes('"publicUrl":"http://localhost:8078"') && appHtml.includes('"appUrl":"http://app.localhost:8078"'));
check("landing links Launch app + demo plans to the app host", home.includes('href="http://app.localhost:8078/"') && home.includes('href="http://app.localhost:8078/s/1"'));
// English only, safe for browser translators (src/web/text.ts)
const { prose } = await import("../src/web/text.js");
const kept = (s: string) => [...prose(s).matchAll(/<span translate="no">(.*?)<\/span>/g)].map((m) => m[1]);
check("translation: amounts, names, ids, addresses and function names are protected, with their spaces",
  JSON.stringify(kept("Top up: ~9.53 CELO. Then call RecurraBilling.pay for #0 from 0x3F8D…65a5 with your passkey…")) ===
    JSON.stringify([" ~9.53 CELO. ", " RecurraBilling.pay ", " #0 ", " 0x3F8D…65a5 ", " passkey…"]), kept("Top up: ~9.53 CELO. Then call RecurraBilling.pay for #0 from 0x3F8D…65a5 with your passkey…"));
check("translation: prose() still escapes HTML, and an apostrophe is not an id",
  prose("<img src=x onerror=alert(1)> it's 1 USDT") === '&lt;img src=x onerror=alert(1)&gt; it&#39;s<span translate="no"> 1 USDT</span>', prose("<img src=x onerror=alert(1)> it's 1 USDT"));
check("translation: the agent is protected",
  JSON.stringify(kept("Step 1/2: grant a key to the agent. Confirm the passkey…")) === JSON.stringify([" agent. ", " passkey…"]), kept("Step 1/2: grant a key to the agent. Confirm the passkey…"));
const everyPage = [home, await (await app.request("/app")).text(), await (await app.request("/s/1")).text()];
{
  // House style: no em or en dashes in anything a visitor reads (pages, browser code, bot messages, docs)
  const { readFileSync, readdirSync } = await import("node:fs");
  const DASH = /[\u2013\u2014]|&[mn]dash;/;
  const root = new URL("../", import.meta.url);
  const files = [
    ...["src/web", "src/web/client", "src/web/landing"].flatMap((d) => readdirSync(new URL(d, root)).filter((f) => f.endsWith(".ts")).map((f) => `${d}/${f}`)),
    "src/routes/telegram.ts", "src/agent/charger.ts", "src/routes/agentCard.ts", "README.md", "docs/CONTRACT.md", "HUONG_DAN_NGUOI_DUNG.md",
  ];
  const found = files.filter((f) => DASH.test(readFileSync(new URL(f, root), "utf8")));
  check("no em or en dashes in pages, bot messages or docs", everyPage.every((h) => !DASH.test(h)) && found.length === 0, found);
}
check('every page: lang="en", a protected brand, no language switch, no Vietnamese text',
  everyPage.every((h) => h.includes('<html lang="en">') && /class="brand" translate="no"/.test(h) && !h.includes('id="lang"') && !/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệịỉọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(h)));
// the landing page, as served
const lp = home;
check("landing: menu targets exist, and buttons go to the app host",
  ["how", "safety", "proof"].every((id) => lp.includes(`href="#${id}"`) && lp.includes(`id="${id}"`)) && lp.includes('href="http://app.localhost:8078/"') && lp.includes('href="http://app.localhost:8078/s/1"'));
check("landing: proof links (agent 10173, contract, Sourcify, agent card)",
  lp.includes("#10173") && ["https://celoscan.io/address/", "https://repo.sourcify.dev/42220/"].every((u) => lp.includes(`href="${u}0xb8F00170432a7C268e9f84AFbaC9c48025327822"`)) && lp.includes('href="http://localhost:8078/.well-known/agent-card.json"'));
check("landing: text that fills in on scroll stays whole sentences, and totals are never hard-coded",
  lp.includes('<span class="ink">Crypto still has no real recurring payments.</span>') && [...lp.matchAll(/data-stat="[a-z]+">(.*?)</g)].every((m) => m[1] === "…") && lp.includes('data-stat="collected"'));
const unprotected = lp.slice(lp.indexOf("<body")).replace(/<(\w+)[^>]*\stranslate="no"[^>]*>.*?<\/\1>/gs, "").replace(/<[^>]*>/g, "");
check('landing: every "agent" is protected from translators', /agent/i.test(lp) && !/agent/i.test(unprotected), unprotected.match(/.{0,30}agent.{0,30}/gi));
// host routing
const onHost = (path: string, host: string) => app.request(path, { headers: { host } });
const lHome = await onHost("/", "localhost:8078");
check("landing host: / is the landing page", (await lHome.text()).includes('data-page="landing"'));
const lCo = await onHost("/s/1", "localhost:8078");
check("landing host: /s/1 -> 308 to the app host", lCo.status === 308 && lCo.headers.get("location") === "http://app.localhost:8078/s/1");
const lApp = await onHost("/app", "www.localhost:8078");
check("landing host (www): /app -> 308 to the app host", lApp.status === 308 && lApp.headers.get("location") === "http://app.localhost:8078/");
check("app host: / is the app", (await (await onHost("/", "app.localhost:8078")).text()).includes('data-page="app"'));
check("app host: /s/1 is the checkout", (await (await onHost("/s/1", "app.localhost:8078")).text()).includes('data-plan="1"'));
const legacy = (await (await onHost("/", "legacy-host.vercel.app")).text()).includes('data-page="landing"') && (await onHost("/s/1", "legacy-host.vercel.app")).status === 200 && (await onHost("/app", "legacy-host.vercel.app")).status === 200;
check("other hosts (the legacy domain): every page served, no redirect", legacy);
check("API answers on every host", (await onHost("/api/plans", "localhost:8078")).status === 200 && (await onHost("/api/plans", "app.localhost:8078")).status === 200);
check("passkey rpId: none for localhost (browser default)", appHtml.includes('"passkeyRpId":""'));
check("checkout renders", (await (await app.request("/s/1")).text()).includes('data-plan="1"'));
check("checkout bad id -> 404", (await app.request("/s/x")).status === 404);
const card = (await (await app.request("/.well-known/agent-card.json")).json()) as any;
check("agent card: Recurra + agentId 10173, app endpoint on the app host", card.name === "Recurra" && card.registrations[0]?.agentId === 10173 && card.services.some((x: any) => x.endpoint === "http://app.localhost:8078/"));

await new Promise((r) => setTimeout(r, 200)); // background work that is still running
check("offline: nothing but the fake Redis and the fake Telegram was called", networkCalls.length === 0, networkCalls);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
