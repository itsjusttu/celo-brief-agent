// RecurraBilling on Celo: ABI, types and the calendar math mirrored from the contract.
// Shared by the server (charger, API) and the browser bundle, so keep it free of Node imports.
import type { Address, Hex } from "viem";

export const BILLING_ABI = [
  { type: "function", name: "token", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "planCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "subscriptionCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function", name: "getPlan", stateMutability: "view", inputs: [{ name: "planId", type: "uint256" }],
    outputs: [{ type: "tuple", components: [
      { name: "owner", type: "address" }, { name: "payout", type: "address" }, { name: "price", type: "uint96" },
      { name: "period", type: "uint8" }, { name: "active", type: "bool" }, { name: "name", type: "string" },
      { name: "description", type: "string" },
    ] }],
  },
  {
    type: "function", name: "getSubscription", stateMutability: "view", inputs: [{ name: "subId", type: "uint256" }],
    outputs: [{ type: "tuple", components: [
      { name: "subscriber", type: "address" }, { name: "planId", type: "uint64" }, { name: "lastPaid", type: "uint32" },
      { name: "lastPeriod", type: "uint32" }, { name: "cancelled", type: "bool" }, { name: "keyHash", type: "bytes32" },
    ] }],
  },
  { type: "function", name: "isDue", stateMutability: "view", inputs: [{ name: "subId", type: "uint256" }], outputs: [{ type: "bool" }] },
  {
    type: "function", name: "createPlan", stateMutability: "nonpayable",
    inputs: [{ name: "payout", type: "address" }, { name: "price", type: "uint96" }, { name: "period", type: "uint8" },
      { name: "name", type: "string" }, { name: "description", type: "string" }],
    outputs: [{ name: "planId", type: "uint256" }],
  },
  {
    type: "function", name: "updatePlan", stateMutability: "nonpayable",
    inputs: [{ name: "planId", type: "uint256" }, { name: "name", type: "string" }, { name: "description", type: "string" }, { name: "active", type: "bool" }],
    outputs: [],
  },
  {
    type: "function", name: "subscribe", stateMutability: "nonpayable",
    inputs: [{ name: "planId", type: "uint256" }, { name: "periods", type: "uint32" }, { name: "keyHash", type: "bytes32" }, { name: "startNow", type: "bool" }],
    outputs: [{ name: "subId", type: "uint256" }],
  },
  { type: "function", name: "pay", stateMutability: "nonpayable", inputs: [{ name: "subId", type: "uint256" }], outputs: [] },
  { type: "function", name: "cancel", stateMutability: "nonpayable", inputs: [{ name: "subId", type: "uint256" }], outputs: [] },
  {
    type: "event", name: "Subscribed", inputs: [
      { name: "subId", type: "uint256", indexed: true }, { name: "planId", type: "uint256", indexed: true },
      { name: "subscriber", type: "address", indexed: true }, { name: "keyHash", type: "bytes32", indexed: false },
      { name: "firstPeriod", type: "uint32", indexed: false }, { name: "lastPeriod", type: "uint32", indexed: false },
    ],
  },
  {
    type: "event", name: "Charged", inputs: [
      { name: "subId", type: "uint256", indexed: true }, { name: "planId", type: "uint256", indexed: true },
      { name: "subscriber", type: "address", indexed: true }, { name: "payout", type: "address", indexed: false },
      { name: "period", type: "uint32", indexed: false }, { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event", name: "PlanCreated", inputs: [
      { name: "planId", type: "uint256", indexed: true }, { name: "owner", type: "address", indexed: true },
      { name: "payout", type: "address", indexed: true }, { name: "price", type: "uint256", indexed: false },
      { name: "period", type: "uint8", indexed: false }, { name: "name", type: "string", indexed: false },
    ],
  },
] as const;

export const ERC20_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

/** RecurraBilling.Period */
export enum Period {
  Week = 0,
  Month = 1,
}
export const periodName = (p: Period) => (p === Period.Week ? "week" : "month");
/** The Altana spend-cap period matching a billing period (same UTC calendar). */
export const spendPeriod = (p: Period) => (p === Period.Week ? ("week" as const) : ("month" as const));

export type Plan = {
  id: number;
  owner: Address;
  payout: Address;
  price: bigint; // USDT base units (6 decimals)
  period: Period;
  active: boolean;
  name: string;
  description: string;
};

export type OnchainSub = {
  subscriber: Address;
  planId: number;
  lastPaid: number;
  lastPeriod: number;
  cancelled: boolean;
  keyHash: Hex;
};

// ---------- calendar math (mirrors RecurraBilling.periodIndex / periodStart) ----------

/** Calendar period index in UTC. Week: Monday-based weeks. Month: year * 12 + (month - 1). */
export function periodIndex(p: Period, unixSeconds: number): number {
  const day = Math.floor(unixSeconds / 86400);
  if (p === Period.Week) return Math.floor((day + 3) / 7);
  const d = new Date(day * 86400 * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/** First second (UTC) of a period index. */
export function periodStart(p: Period, index: number): number {
  if (p === Period.Week) return index === 0 ? 0 : (index * 7 - 3) * 86400;
  return Date.UTC(Math.floor(index / 12), index % 12, 1) / 1000;
}

/** Session expiry for a subscription whose last paid period is `lastPeriod`: end of it + 1 day. */
export const sessionExpiryFor = (p: Period, lastPeriod: number) => periodStart(p, lastPeriod + 1) + 86400;

export const formatUsdt = (base: bigint) => {
  const whole = base / 1_000_000n;
  const frac = (base % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};
