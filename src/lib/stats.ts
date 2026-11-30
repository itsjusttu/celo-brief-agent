// Public totals for the landing page, counted from RecurraBilling's own events on Celo.
//
// The contract keeps no totals, so they are added up from its Subscribed and Charged logs. The RPC
// returns at most 5,000 blocks of logs per call: blocks that are old enough to be final for us are
// counted once and kept in Redis (rc:stats:{contract}); only the newest ones are read every time.
// Two instances may scan at once: each saves a whole, self-consistent result, so nothing is
// ever counted twice.
import { cfg } from "./config.js";
import { chain, type BillingLog } from "./chain.js";
import { redis } from "./store.js";

/** Counted up to and including block `to`. */
type Tally = { to: number; subscribers: string[]; subscriptions: number; charges: number; collected: string };
export type Stats = { block: number; subscribers: number; subscriptions: number; charges: number; collected: string };

const CHUNK = 5_000;
const PARALLEL = 6;
const MAX_CHUNKS = 60; // per refresh (about 3.5 days of blocks); a longer gap is caught up over several
/** RPC nodes are load-balanced and may lag: the newest blocks are re-read, never saved. */
const UNSETTLED = 600;
const HEAD_MARGIN = 10;
const TTL = 60_000;

const key = () => `rc:stats:${cfg.billing.toLowerCase()}`;

function add(t: Tally, to: number, logs: BillingLog[]): Tally {
  const subscribers = new Set(t.subscribers);
  let { subscriptions, charges } = t, collected = BigInt(t.collected);
  for (const l of logs) {
    if (l.kind === "subscribed") subscriptions++, subscribers.add(l.subscriber.toLowerCase());
    else charges++, (collected += l.amount);
  }
  return { to, subscribers: [...subscribers], subscriptions, charges, collected: collected.toString() };
}

async function scan(): Promise<Stats | null> {
  const start: Tally = { to: cfg.billingFromBlock - 1, subscribers: [], subscriptions: 0, charges: 0, collected: "0" };
  const saved = (await redis().get<Tally>(key())) ?? start;
  const head = (await chain().blockNumber()) - HEAD_MARGIN;
  const settled = head - UNSETTLED;

  const ranges: [number, number][] = [];
  for (let from = saved.to + 1; from <= settled && ranges.length < MAX_CHUNKS; from += CHUNK)
    ranges.push([from, Math.min(from + CHUNK - 1, settled)]);
  let tally = saved;
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = ranges.slice(i, i + PARALLEL);
    const logs = await Promise.all(batch.map(([from, to]) => chain().billingLogs(from, to)));
    tally = add(tally, batch[batch.length - 1][1], logs.flat());
    await redis().set(key(), tally);
  }
  if (tally.to < settled) return null; // still catching up: no half-counted numbers

  const now = head > tally.to ? add(tally, head, await chain().billingLogs(tally.to + 1, head)) : tally;
  return { block: now.to, subscribers: now.subscribers.length, subscriptions: now.subscriptions, charges: now.charges, collected: now.collected };
}

let cache: { at: number; stats: Stats } | null = null;
let running: Promise<Stats | null> | null = null;

/** Totals up to a recent block, or null while older blocks are still being counted. */
export async function billingStats(): Promise<Stats | null> {
  if (cache && Date.now() - cache.at < TTL) return cache.stats;
  running ??= scan().finally(() => (running = null));
  const stats = await running;
  if (stats) cache = { at: Date.now(), stats };
  return stats;
}
/** Tests only. */
export const resetStatsCache = () => void (cache = null);
