// Everything the browser does with the user's Altana wallet. Non-custodial: the passkey (admin)
// never leaves the device. The only secret that leaves the browser is a subscription's SESSION
// key, sent once to /api/subscriptions over HTTPS, checked on-chain there and stored encrypted.
import {
  createClient, CELO, signerFromPasskey, signerFromPrivateKey, serializeSession, keyHashForSessionOrKey, altanaErrorOf,
  type PasskeyCredential, type Signer, type Wallet, type SerializedSession,
} from "@altananetwork/sdk";
import { createPublicClient, http, encodeFunctionData, zeroAddress, parseEther, formatUnits, type Address, type Hex } from "viem";
import { generatePrivateKey } from "viem/accounts";
import { BILLING_ABI, ERC20_ABI, periodIndex, sessionExpiryFor, spendPeriod } from "../../lib/billing.js";
import { cfg, api, type ApiPlan } from "./core.js";

const client = createClient({ chains: [CELO], appCode: cfg.appCodes, agentIdentity: false });
const pub = createPublicClient({ transport: http(cfg.rpc) });
const usdt = cfg.usdt as Address;
const billing = cfg.billing as Address;
/** Daily CELO the session may spend on relay fees (fees in USDT would eat the price cap). */
const FEE_CAP = parseEther("1");

// ---------- the wallet on this device (public data only) ----------
type Saved = { address: Address; credential: PasskeyCredential };
let saved: Saved | null = (() => {
  try {
    return JSON.parse(localStorage.getItem("rc:wallet") ?? "null");
  } catch {
    return null;
  }
})();
let signer: Signer | null = saved ? signerFromPasskey(saved.credential) : null;

/**
 * Passkeys on the Recurra hosts use rpId "recurra.pro", so one passkey works on recurra.pro and
 * app.recurra.pro. Anywhere else (the original *.vercel.app host, localhost) the browser default —
 * the page hostname — stays, so passkeys created there keep working there. A stored credential
 * carries its own rpId for signing.
 */
const rpId = (() => {
  const r = cfg.passkeyRpId;
  const h = location.hostname;
  return r && (h === r || h.endsWith("." + r)) ? r : undefined;
})();

export const walletAddress = () => saved?.address ?? null;
const wallet = (): Wallet => ({ address: saved!.address });

function remember(w: { address: Address; signer: Signer & { credential?: PasskeyCredential } }) {
  saved = { address: w.address, credential: w.signer.credential! };
  signer = w.signer;
  localStorage.setItem("rc:wallet", JSON.stringify(saved));
}
export async function createWallet() {
  remember(await client.createPasskeyWallet({ name: "Recurra", ...(rpId ? { rpId } : {}) }));
}
export async function recoverWallet() {
  remember(await client.recoverFromPasskey(rpId ? { rpId } : undefined));
}
export function forgetWallet() {
  localStorage.removeItem("rc:wallet");
  saved = null;
  signer = null;
}

export async function balances(addr: Address) {
  const [u, c] = await Promise.all([
    pub.readContract({ address: usdt, abi: ERC20_ABI, functionName: "balanceOf", args: [addr] }),
    pub.getBalance({ address: addr }),
  ]);
  return { usdt: u, celo: c, usdtText: formatUnits(u, 6), celoText: Number(formatUnits(c, 18)).toFixed(3) };
}

// ---------- errors ----------
function celoShortfall(text: string) {
  const m = /needs about ([\d.]+) CELO, you have ([\d.]+) CELO/i.exec(text);
  return m ? { need: Number(m[1]).toFixed(2), have: Number(m[2]).toFixed(2) } : null;
}
export function explain(e: unknown): string {
  const msg = String((e as Error)?.message ?? e);
  if (/NotAllowedError|cancel|abort/i.test(msg)) return "Passkey prompt was cancelled.";
  const s = celoShortfall(msg);
  if (s) return `Your wallet balance is too low for the key registration fee. Needed: ~${s.need} CELO. In your wallet: ${s.have} CELO.`;
  const ae = altanaErrorOf(e);
  return ae ? `${ae.code}: ${msg}` : msg;
}

// ---------- subscriptions ----------
const planBigints = (p: ApiPlan) => ({ ...p, priceBase: BigInt(p.price) });

function permissionsFor(p: ApiPlan) {
  return {
    calls: [{ to: billing, signature: "pay(uint256)" }], // the one call the agent may make
    spend: [{ token: usdt, limit: BigInt(p.price), period: spendPeriod(p.period) }], // = price per period
  };
}
/** Last period of a subscription that starts now (current period) or with the next one. */
export function lastPeriodFor(p: ApiPlan, periods: number, startNow: boolean) {
  const cur = periodIndex(p.period, Math.floor(Date.now() / 1000));
  return (startNow ? cur : cur + 1) + periods - 1;
}
function expiryFor(p: ApiPlan, periods: number, startNow: boolean) {
  return sessionExpiryFor(p.period, lastPeriodFor(p, periods, startNow));
}

/** Live CELO needed to grant this plan's key (read-only quote, nothing signed). */
export async function quoteGrant(p: ApiPlan, periods: number, startNow: boolean): Promise<{ ok: true; need: string } | { ok: false; need: string; have: string } | null> {
  if (!saved || !signer) return null;
  const q = await client.quoteGrantSession({
    wallet: wallet(), signer, sessionSigner: signerFromPrivateKey(generatePrivateKey()),
    permissions: permissionsFor(p), expiry: expiryFor(p, periods, startNow), feeToken: zeroAddress, feeSpendLimit: FEE_CAP,
  });
  const gap = q.lines.map((l) => (l.reason ? celoShortfall(l.reason) : null)).find(Boolean);
  if (gap) return { ok: false, ...gap };
  const need = q.lines.reduce((s, l) => s + l.needed, 0n);
  return { ok: true, need: Number(formatUnits(need, 18)).toFixed(2) };
}

type Pending = { planId: number; periods: number; startNow: boolean; sessionKey: Hex; serialized: SerializedSession; keyHash: Hex; grantTxHash?: Hex; txHash?: Hex };
const pendingKey = (planId: number) => `rc:pending:${planId}:${saved?.address}`;

/**
 * Grant the agent a key for this plan, then approve + subscribe in one passkey transaction
 * (which charges the first period). Until the server has it, the granted key is kept in this
 * tab's sessionStorage, so a retry neither pays the KeyStore fee again nor — once the subscribe
 * transaction went through — subscribes twice. That key can only call pay() for a subscription
 * recorded with it, so before subscribe() it can do nothing at all.
 */
export async function subscribe(p: ApiPlan, periods: number, startNow: boolean, onStep: (s: "grant" | "sub" | "save") => void) {
  if (!saved || !signer) throw new Error("no wallet");
  const plan = planBigints(p);
  let pending: Pending | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(pendingKey(p.id)) ?? "null");
  } catch {}
  // Once the subscribe tx went through, only the server registration is left, whatever the form says now.
  if (!pending || (!pending.txHash && (pending.periods !== periods || pending.startNow !== startNow))) {
    onStep("grant");
    const sessionKey = generatePrivateKey();
    const granted = await client.grantSession({
      wallet: wallet(), signer, sessionSigner: signerFromPrivateKey(sessionKey),
      permissions: permissionsFor(p), expiry: expiryFor(p, periods, startNow),
      feeToken: zeroAddress, feeSpendLimit: FEE_CAP,
    });
    // serializeSession() drops the transaction hash, so it is kept beside it (the server checks it on chain).
    const grantTxHash = granted.transactionHash;
    pending = { planId: p.id, periods, startNow, sessionKey, serialized: serializeSession(granted), keyHash: keyHashForSessionOrKey(granted), grantTxHash };
    sessionStorage.setItem(pendingKey(p.id), JSON.stringify(pending));
  }

  if (!pending.txHash) {
    onStep("sub");
    // approve() sets an absolute amount: add to what other subscriptions already use.
    const current = await pub.readContract({ address: usdt, abi: ERC20_ABI, functionName: "allowance", args: [saved.address, billing] });
    const approveTo = current + plan.priceBase * BigInt(periods);
    const r = await client.execute({
      wallet: wallet(), signer, feeToken: zeroAddress,
      calls: [
        { to: usdt, value: 0n, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [billing, approveTo] }) },
        { to: billing, value: 0n, data: encodeFunctionData({ abi: BILLING_ABI, functionName: "subscribe", args: [BigInt(p.id), periods, pending.keyHash, pending.startNow] }) },
      ],
    });
    if (!r.transactionHash || r.status === "FAILED") throw new Error(`subscribe transaction ${r.status}`);
    pending.txHash = r.transactionHash;
    sessionStorage.setItem(pendingKey(p.id), JSON.stringify(pending));
  }

  onStep("save");
  const res = await api<{ subId: number; telegramLink: string | null }>("/api/subscriptions", {
    method: "POST",
    body: JSON.stringify({ txHash: pending.txHash, serializedSession: pending.serialized, sessionPrivateKey: pending.sessionKey, grantTxHash: pending.grantTxHash }),
  });
  sessionStorage.removeItem(pendingKey(p.id));
  return { ...res, txHash: pending.txHash };
}

/** Cancel = revoke the subscription's session key (one transaction). */
export async function cancel(sessionPublicKey: Hex) {
  if (!saved || !signer) throw new Error("no wallet");
  const r = await client.revokeSession({ wallet: wallet(), signer, session: sessionPublicKey, feeToken: zeroAddress });
  return (r as { transactionHash?: Hex }).transactionHash;
}

// ---------- merchant ----------
export async function createPlan(input: { payout: Address; priceBase: bigint; period: 0 | 1; name: string; description: string }) {
  if (!saved || !signer) throw new Error("no wallet");
  const r = await client.execute({
    wallet: wallet(), signer, feeToken: zeroAddress,
    calls: [{ to: billing, value: 0n, data: encodeFunctionData({ abi: BILLING_ABI, functionName: "createPlan", args: [input.payout, input.priceBase, input.period, input.name, input.description] }) }],
  });
  if (!r.transactionHash || r.status === "FAILED") throw new Error(`createPlan ${r.status}`);
  return r.transactionHash;
}
export async function updatePlan(id: number, name: string, description: string, active: boolean) {
  if (!saved || !signer) throw new Error("no wallet");
  const r = await client.execute({
    wallet: wallet(), signer, feeToken: zeroAddress,
    calls: [{ to: billing, value: 0n, data: encodeFunctionData({ abi: BILLING_ABI, functionName: "updatePlan", args: [BigInt(id), name, description, active] }) }],
  });
  if (!r.transactionHash || r.status === "FAILED") throw new Error(`updatePlan ${r.status}`);
  return r.transactionHash;
}
