// Everything the server reads from or sends to Celo, behind one interface so tests can fake it.
import { createPublicClient, http, encodeFunctionData, parseEventLogs, toEventSelector, zeroAddress, isAddressEqual, type Address, type Hex } from "viem";
import { createClient, CELO, accountHasKey, altanaErrorOf, type Client, type Session } from "@altananetwork/sdk";
import { cfg } from "./config.js";
import { BILLING_ABI, ERC20_ABI, type OnchainSub, type Plan } from "./billing.js";

export type ChargedEvent = { subId: number; planId: number; subscriber: Address; period: number; amount: bigint };
export type SubscribedEvent = { subId: number; planId: number; subscriber: Address; keyHash: Hex; firstPeriod: number; lastPeriod: number };

/** The agent trying a charge by simulation: refused (with why), or the charge would have gone through. */
export type TryPayResult = { refused: false } | { refused: true; code: string; message: string };

export type BillingLog = { kind: "subscribed"; subscriber: Address } | { kind: "charged"; amount: bigint };

export class ChainError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export type ChainPort = {
  planCount(): Promise<number>;
  getPlan(id: number): Promise<Plan>;
  getSubscription(id: number): Promise<OnchainSub>;
  usdtState(wallet: Address): Promise<{ balance: bigint; allowance: bigint }>;
  /** The wallet still holds this session key (not revoked). */
  hasKey(wallet: Address, keyHash: Hex): Promise<boolean>;
  /** Receipt of a RecurraBilling tx: its Subscribed / Charged events. Throws when not a success. */
  billingEvents(txHash: Hex): Promise<{ subscribed: SubscribedEvent[]; charged: ChargedEvent[] }>;
  /** True when this transaction succeeded and, in it, the wallet itself authorized this key. Throws when it can't be read. */
  isGrant(txHash: Hex, wallet: Address, keyHash: Hex): Promise<boolean>;
  /** True when this transaction succeeded and, in it, the wallet itself revoked this key. Throws when it can't be read. */
  isRevoke(txHash: Hex, wallet: Address, keyHash: Hex): Promise<boolean>;
  /**
   * Asks the relay to prepare pay(subId) under the session (wallet_prepareCalls): a simulation that
   * signs and sends nothing. Throws ChainError("network") when the answer says nothing either way.
   */
  tryPay(session: Session, subId: number): Promise<TryPayResult>;
  blockNumber(): Promise<number>;
  /** RecurraBilling's Subscribed and Charged events in a block range (both ends included, at most 5,000 blocks). */
  billingLogs(from: number, to: number): Promise<BillingLog[]>;
  /** Sends pay(subId) from the subscriber's wallet under the session key, via Altana's relay (tagged). */
  pay(session: Session, subId: number): Promise<Hex>;
};

/** Emitted by the wallet (an Altana account) when it authorizes a key; the key hash is indexed. */
const AUTHORIZED = toEventSelector("Authorized(bytes32,(uint40,uint8,bool,bytes))");
/** True when one of the logs is `wallet` authorizing the key `keyHash`. */
export const authorizesKey = (logs: readonly { address: Address; topics: readonly Hex[] }[], wallet: Address, keyHash: Hex) =>
  logs.some((l) => isAddressEqual(l.address, wallet) && l.topics[0] === AUTHORIZED && l.topics[1]?.toLowerCase() === keyHash.toLowerCase());

/** Emitted by the wallet when it revokes a key; the key hash is indexed. */
const REVOKED = toEventSelector("Revoked(bytes32)");
/** True when one of the logs is `wallet` revoking the key `keyHash`. */
export const revokesKey = (logs: readonly { address: Address; topics: readonly Hex[] }[], wallet: Address, keyHash: Hex) =>
  logs.some((l) => isAddressEqual(l.address, wallet) && l.topics[0] === REVOKED && l.topics[1]?.toLowerCase() === keyHash.toLowerCase());

/** The relay's answer to a key the wallet does not hold (never granted, or revoked): "Key hash 0x… is unknown". */
export function classifyRefusal(e: unknown): TryPayResult {
  const msg = String((e as Error)?.message ?? e);
  if (/key hash 0x[0-9a-f]{64} is unknown/i.test(msg)) return { refused: true, code: "KEY_NOT_AUTHORIZED", message: msg.split(". Try again")[0].slice(0, 200) };
  const ae = altanaErrorOf(e);
  const code = ae?.code && ae.code !== "unknown" ? ae.code : classifyRevert(msg);
  if (code === "network") throw new ChainError("network", msg.slice(0, 300));
  return { refused: true, code, message: msg.slice(0, 200) };
}

// No `chain` on the public client: viem's celo formatters don't fit the SDK's generic PublicClient type.
const pub = createPublicClient({ transport: http(cfg.rpc) });
let _client: Client | undefined;
// appCode => every execute() carries "altana,<our codes>" (ERC-8021). agentIdentity off: user wallets aren't agents.
const altana = () => (_client ??= createClient({ chains: [CELO], appCode: cfg.appCodes(), agentIdentity: false }));

const toPlan = (id: number, p: any): Plan => ({
  id, owner: p.owner, payout: p.payout, price: BigInt(p.price), period: Number(p.period),
  active: p.active, name: p.name, description: p.description,
});

export const realChain: ChainPort = {
  async planCount() {
    return Number(await pub.readContract({ address: cfg.billing, abi: BILLING_ABI, functionName: "planCount" }));
  },
  async getPlan(id) {
    return toPlan(id, await pub.readContract({ address: cfg.billing, abi: BILLING_ABI, functionName: "getPlan", args: [BigInt(id)] }));
  },
  async getSubscription(id) {
    const s = await pub.readContract({ address: cfg.billing, abi: BILLING_ABI, functionName: "getSubscription", args: [BigInt(id)] });
    return { subscriber: s.subscriber, planId: Number(s.planId), lastPaid: s.lastPaid, lastPeriod: s.lastPeriod, cancelled: s.cancelled, keyHash: s.keyHash };
  },
  async usdtState(wallet) {
    const [balance, allowance] = await Promise.all([
      pub.readContract({ address: cfg.usdt, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet] }),
      pub.readContract({ address: cfg.usdt, abi: ERC20_ABI, functionName: "allowance", args: [wallet, cfg.billing] }),
    ]);
    return { balance, allowance };
  },
  async hasKey(wallet, keyHash) {
    return accountHasKey(pub as any, wallet, keyHash);
  },
  async isRevoke(txHash, wallet, keyHash) {
    const r = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 15_000, pollingInterval: 1_500 });
    return r.status === "success" && revokesKey(r.logs, wallet, keyHash);
  },
  async tryPay(session, subId) {
    try {
      await altana().quoteExecute({
        session,
        calls: [{ to: cfg.billing, value: 0n, data: encodeFunctionData({ abi: BILLING_ABI, functionName: "pay", args: [BigInt(subId)] }) }],
        feeToken: zeroAddress,
      });
      return { refused: false };
    } catch (e) {
      return classifyRefusal(e);
    }
  },
  async isGrant(txHash, wallet, keyHash) {
    const r = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 10_000, pollingInterval: 1_500 });
    return r.status === "success" && authorizesKey(r.logs, wallet, keyHash);
  },
  async billingEvents(txHash) {
    // forno is load-balanced: the node answering may be a block or two behind the relay's.
    const r = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 30_000, pollingInterval: 1_500 });
    if (r.status !== "success") throw new ChainError("tx_failed", `tx ${txHash} ${r.status}`);
    const logs = r.logs.filter((l) => isAddressEqual(l.address, cfg.billing));
    const evs = parseEventLogs({ abi: BILLING_ABI, logs });
    const subscribed: SubscribedEvent[] = [], charged: ChargedEvent[] = [];
    for (const e of evs) {
      if (e.eventName === "Subscribed")
        subscribed.push({ subId: Number(e.args.subId), planId: Number(e.args.planId), subscriber: e.args.subscriber, keyHash: e.args.keyHash, firstPeriod: e.args.firstPeriod, lastPeriod: e.args.lastPeriod });
      if (e.eventName === "Charged")
        charged.push({ subId: Number(e.args.subId), planId: Number(e.args.planId), subscriber: e.args.subscriber, period: e.args.period, amount: e.args.amount });
    }
    return { subscribed, charged };
  },
  async blockNumber() {
    return Number(await pub.getBlockNumber({ cacheTime: 0 }));
  },
  async billingLogs(from, to) {
    const logs = await pub.getLogs({ address: cfg.billing, fromBlock: BigInt(from), toBlock: BigInt(to) });
    return parseEventLogs({ abi: BILLING_ABI, logs, eventName: ["Subscribed", "Charged"] }).map((e): BillingLog =>
      e.eventName === "Charged" ? { kind: "charged", amount: e.args.amount } : { kind: "subscribed", subscriber: e.args.subscriber },
    );
  },
  async pay(session, subId) {
    try {
      const r = await altana().execute({
        session,
        calls: [{ to: cfg.billing, value: 0n, data: encodeFunctionData({ abi: BILLING_ABI, functionName: "pay", args: [BigInt(subId)] }) }],
        // Fees in CELO: a fee paid in USDT would count against the session's USDT cap (= the price).
        feeToken: zeroAddress,
      });
      if (r.status === "FAILED" || !r.transactionHash) throw new ChainError("relay_failed", `execute ${r.status}`);
      return r.transactionHash;
    } catch (e) {
      if (e instanceof ChainError) throw e;
      const ae = altanaErrorOf(e);
      throw new ChainError(ae?.code ?? classifyRevert(String((e as Error)?.message ?? e)), String((e as Error)?.message ?? e).slice(0, 400));
    }
  },
};

/** Maps a RecurraBilling / account revert named in a relay error to a code. */
export function classifyRevert(msg: string): string {
  for (const name of ["AlreadyPaid", "SubscriptionEnded", "SubscriptionCancelled", "WrongSessionKey", "PlanInactive", "TransferFailed", "ExceededSpendLimit", "UnauthorizedCall"])
    if (msg.includes(name)) return name;
  return "network";
}

let current: ChainPort = realChain;
export const chain = () => current;
/** Tests only. */
export const setChain = (c: ChainPort) => void (current = c);
