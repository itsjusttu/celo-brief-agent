import "dotenv/config";
import { isAddress, type Address, type Hex } from "viem";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name} (see .env.example)`);
  return v;
}
const opt = (name: string, d = "") => process.env[name] || d;

function addr(name: string, d = ""): Address {
  const v = opt(name, d);
  if (v && !isAddress(v)) throw new Error(`env ${name} is not a valid address`);
  return v as Address;
}

// Celo mainnet USDT, checked against docs.celo.org token contracts. 6 decimals. Do NOT use the
// 18-decimal fee-currency adapter (0x0E2A3e05…) here.
export const TOKENS = {
  USDT: { address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e" as Address, decimals: 6 },
} as const;

/** RecurraBilling on Celo mainnet (Sourcify-verified). */
export const BILLING_MAINNET = "0xb8F00170432a7C268e9f84AFbaC9c48025327822" as Address;

const CODE_RE = /^[a-z0-9_]{1,32}$/;

export const cfg = {
  /**
   * Public https origin of this deployment (app, agent card, webhooks).
   * PUBLIC_URL wins (SELLER_PUBLIC_URL is still read for old .env files); on Vercel it falls
   * back to the production domain (*.vercel.app).
   */
  publicUrl(): string {
    const explicit = opt("PUBLIC_URL") || opt("SELLER_PUBLIC_URL");
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const url = explicit || (vercel ? `https://${vercel}` : "");
    if (!url) throw new Error("PUBLIC_URL missing");
    return url.replace(/\/+$/, "");
  },
  /**
   * Public origin of the app and checkout (https://app.recurra.pro). Falls back to publicUrl()
   * when the app and the landing page share one host (local dev, tests).
   */
  appUrl(): string {
    const v = opt("APP_URL");
    return v ? v.replace(/\/+$/, "") : this.publicUrl();
  },
  /**
   * WebAuthn rpId for passkeys created on the recurra.pro hosts: the registrable parent of every
   * Recurra host, so a passkey made on recurra.pro also works on app.recurra.pro. PASSKEY_RP_ID
   * overrides it; empty = let the browser use the page's hostname.
   */
  passkeyRpId(): string {
    const v = process.env.PASSKEY_RP_ID;
    if (v !== undefined) return v;
    const host = new URL(this.publicUrl()).hostname;
    return host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host) ? "" : host.replace(/^www\./, "");
  },
  /** Vercel sends it as "Authorization: Bearer <CRON_SECRET>" on cron calls. */
  cronSecret: opt("CRON_SECRET"),
  telegram: {
    token: opt("TELEGRAM_BOT_TOKEN"),
    /** setWebhook secret_token: Telegram echoes it in X-Telegram-Bot-Api-Secret-Token. */
    webhookSecret: opt("TELEGRAM_WEBHOOK_SECRET"),
    botUsername: opt("TELEGRAM_BOT_USERNAME").replace(/^@/, ""),
  },
  rpc: opt("CELO_RPC", "https://forno.celo.org"),
  chainId: Number(opt("CHAIN_ID", "42220")),
  /**
   * ERC-8021 codes for every tx we send: our own code + the code Loops assigned.
   * Throws instead of letting an untagged (= never credited) tx go out.
   */
  appCodes(): string[] {
    const own = opt("APP_CODE", "vn_brief_agent");
    const assigned = req("CELO_ASSIGNED_CODE");
    if (!/^celo_[0-9a-f]{12}$/.test(assigned)) throw new Error("CELO_ASSIGNED_CODE must look like celo_ + 12 hex chars");
    for (const c of [own, assigned]) if (!CODE_RE.test(c)) throw new Error(`invalid attribution code: ${c}`);
    return [own, assigned];
  },
  usdt: addr("USDT_ADDRESS", TOKENS.USDT.address),
  billing: addr("BILLING_ADDRESS", BILLING_MAINNET),
  /** Block RecurraBilling v2 was deployed in: the public totals are counted from here. */
  billingFromBlock: Number(opt("BILLING_FROM_BLOCK", "84003490")),
  web: { port: Number(opt("WEB_PORT", "3000")), encKey: opt("SESSION_ENC_KEY") },
  /** Days a failed charge keeps being retried (with a Telegram reminder) before the subscription pauses. */
  graceDays: Number(opt("GRACE_DAYS", "3")),
  identityRegistry: addr("IDENTITY_REGISTRY", "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"),
  /** The agent wallet registered on the Loops entry. Scripts refuse to send from any other key. */
  agentWallet: addr("AGENT_WALLET", "0x4De2308D558E01B0Aa1b5371A4d0b26D2e2988d1"),
  agentId: opt("AGENT_ID"),
  ownerKey(): Hex {
    const k = req("AGENT_OWNER_PRIVATE_KEY").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("AGENT_OWNER_PRIVATE_KEY must be 0x + 64 hex chars");
    return k as Hex;
  },
  agentCardUrl: opt("AGENT_CARD_URL"),
};
