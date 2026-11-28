// Browser side of the onboarding page (bundled to public/app.js by `npm run build`).
// Non-custodial: the passkey (admin) never leaves the user's device. The only secret that
// leaves the browser is the SESSION key, which goes to /api/onboard over HTTPS, is checked
// on-chain there and stored encrypted. Nothing secret is written to localStorage or the console.
import {
  createClient, CELO, signerFromPrivateKey, signerFromPasskey, serializeSession, altanaErrorOf,
  type PasskeyCredential, type Signer, type Wallet,
} from "@altananetwork/sdk";
import { createPublicClient, http, formatUnits, parseUnits, parseAbi, type Address, type Hex } from "viem";
import { generatePrivateKey } from "viem/accounts";

type PageCfg = { appCodes: string[]; usdt: Address; rpc: string; priceUsd: string };
const cfg = JSON.parse(document.getElementById("cfg")!.textContent!) as PageCfg;

// Every grant/revoke the wallet sends carries "altana,<our codes>" (ERC-8021).
const client = createClient({ chains: [CELO], appCode: cfg.appCodes, agentIdentity: false });
const pub = createPublicClient({ transport: http(cfg.rpc) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

// ---------- local state (public data only) ----------
type Saved = { address: Address; credential: PasskeyCredential };
type SavedSession = { publicKey: Hex; expiry: number; capUsdt: string; grantTx?: string; telegramLink?: string | null };
const load = <T>(k: string): T | null => {
  try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; }
};
const save = (k: string, v: unknown) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));
let saved = load<Saved>("vnb:wallet");
let sess = load<SavedSession>("vnb:session");
let signer: Signer | null = saved ? signerFromPasskey(saved.credential) : null;
const wallet = (): Wallet => ({ address: saved!.address });

// Same permissions for the live quote and the real grant.
const permissionsFor = (capBaseUnits: bigint) => ({
  // x402 payments are signatures, not calls — the call allowlist stays this tight.
  calls: [{ to: cfg.usdt, signature: "transfer(address,uint256)" }],
  spend: [{ token: cfg.usdt, limit: capBaseUnits, period: "day" as const }],
});

// ---------- dom helpers ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, on: boolean) => $(id).classList.toggle("hidden", !on);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const scan = (kind: "address" | "tx", v: string) => `https://celoscan.io/${kind}/${v}`;

function status(id: string, text: string, kind: "info" | "ok" | "err" = "info") {
  const el = $(id);
  el.textContent = text;
  el.className = `status ${kind}`;
  show(id, !!text);
}
/** "…needs about 18.936133 CELO, you have 0 CELO…" -> numbers, from the SDK/relay's shortfall sentence. */
function celoShortfall(text: string): { need: string; have: string } | null {
  const m = /needs about ([\d.]+) CELO, you have ([\d.]+) CELO/i.exec(text);
  return m ? { need: Number(m[1]).toFixed(2), have: Number(m[2]).toFixed(2) } : null;
}
function explain(e: unknown): string {
  const ae = altanaErrorOf(e);
  const msg = String((e as Error)?.message ?? e);
  if (/NotAllowedError|cancel|abort/i.test(msg)) return "Đã huỷ passkey. / Passkey prompt was cancelled.";
  const s = celoShortfall(msg);
  if (s)
    return `Chưa đủ CELO cho phí đăng ký KeyStore của Altana: cần khoảng ${s.need} CELO, ví đang có ${s.have} CELO. Nạp thêm CELO rồi thử lại. / Not enough CELO for Altana's KeyStore registration fee: needs about ${s.need} CELO, the wallet has ${s.have}.`;
  return ae ? `${ae.code}: ${msg}` : msg;
}
async function busy(btn: HTMLButtonElement, work: () => Promise<void>) {
  btn.disabled = true;
  try { await work(); } finally { btn.disabled = false; }
}

// ---------- render ----------
async function refreshBalances() {
  if (!saved) return;
  $("bal").textContent = "…";
  try {
    const [usdt, celo] = await Promise.all([
      pub.readContract({ address: cfg.usdt, abi: erc20, functionName: "balanceOf", args: [saved.address] }),
      pub.getBalance({ address: saved.address }),
    ]);
    $("bal").textContent = `${formatUnits(usdt, 6)} USDT · ${Number(formatUnits(celo, 18)).toFixed(4)} CELO`;
  } catch {
    $("bal").textContent = "không đọc được số dư / couldn't read balance";
  }
  void refreshNeed();
}

/**
 * Live price of the grant for THIS wallet (read-only quote, nothing is signed): the KeyStore
 * registration fee is oracle-priced in USD ($0.50 per key) and paid in CELO only, so the CELO
 * figure moves with the CELO price. A new wallet registers two keys (root + session).
 */
async function refreshNeed() {
  if (!saved || !signer || (sess && sess.expiry * 1000 > Date.now())) return;
  const el = $("need");
  el.className = "status";
  el.textContent = "Đang tính phí cấp quyền… / Pricing the grant…";
  show("need", true);
  try {
    const q = await client.quoteGrantSession({
      wallet: wallet(),
      signer,
      sessionSigner: signerFromPrivateKey(generatePrivateKey()), // throwaway, quote only
      permissions: permissionsFor(parseUnits("0.05", 6)),
      expiry: Math.floor(Date.now() / 1000) + 14 * 86_400,
      x402Tokens: [cfg.usdt],
    });
    const gap = q.lines.map((l) => (l.reason ? celoShortfall(l.reason) : null)).find(Boolean);
    if (gap) {
      el.className = "status err";
      el.textContent = `Cần nạp trước khi cấp quyền: khoảng ${gap.need} CELO (ví đang có ${gap.have}). / Fund before granting: about ${gap.need} CELO (wallet has ${gap.have}).`;
      return;
    }
    const celo = q.lines.reduce((s, l) => s + l.needed, 0n);
    el.className = "status ok";
    el.textContent = `✓ Đủ CELO để cấp quyền (cần khoảng ${Number(formatUnits(celo, 18)).toFixed(2)} CELO). / Enough CELO to grant.`;
  } catch {
    el.className = "status";
    el.textContent = "Không tính được phí lúc này. Ví mới cần khoảng 20 CELO (~$1.1). / Couldn't price the grant now; a new wallet needs about 20 CELO.";
  }
}

function render() {
  const hasWallet = !!saved;
  const live = !!sess && sess.expiry * 1000 > Date.now();
  show("step-create", !hasWallet);
  show("step-fund", hasWallet);
  show("step-grant", hasWallet && !live);
  show("step-mine", hasWallet && !!sess);
  if (saved) {
    $("addr").textContent = saved.address;
    $<HTMLAnchorElement>("addr-link").href = scan("address", saved.address);
    void refreshBalances();
  }
  if (sess) {
    $("mine-cap").textContent = `${sess.capUsdt} USDT / ngày (day)`;
    $("mine-exp").textContent = new Date(sess.expiry * 1000).toLocaleString();
    $("mine-state").textContent = live ? "đang hoạt động / active" : "hết hạn hoặc đã thu hồi / expired or revoked";
    const tx = $<HTMLAnchorElement>("mine-tx");
    tx.href = sess.grantTx ? scan("tx", sess.grantTx) : scan("address", saved!.address);
    tx.textContent = sess.grantTx ? short(sess.grantTx) : "celoscan";
    const tg = $<HTMLAnchorElement>("tg-link");
    if (sess.telegramLink) tg.href = sess.telegramLink;
    show("tg-box", live && !!sess.telegramLink);
    show("revoke", live);
  }
}

// ---------- actions ----------
$<HTMLButtonElement>("create").onclick = (ev) =>
  busy(ev.currentTarget as HTMLButtonElement, async () => {
    status("create-status", "Đang tạo ví, xác nhận passkey… / Creating wallet, confirm the passkey…");
    try {
      const w = await client.createPasskeyWallet({ name: "VN Brief Agent" });
      saved = { address: w.address, credential: w.signer.credential };
      signer = w.signer;
      save("vnb:wallet", saved);
      status("create-status", "");
      render();
    } catch (e) {
      status("create-status", explain(e), "err");
    }
  });

$<HTMLButtonElement>("recover").onclick = (ev) =>
  busy(ev.currentTarget as HTMLButtonElement, async () => {
    status("create-status", "Chọn passkey của ví… / Pick your wallet's passkey…");
    try {
      const w = await client.recoverFromPasskey();
      saved = { address: w.address, credential: w.signer.credential };
      signer = w.signer;
      save("vnb:wallet", saved);
      status("create-status", "");
      render();
    } catch (e) {
      status("create-status", explain(e), "err");
    }
  });

$<HTMLButtonElement>("copy").onclick = async () => {
  if (!saved) return;
  await navigator.clipboard.writeText(saved.address).catch(() => {});
  $("copy").textContent = "✓";
  setTimeout(() => ($("copy").textContent = "Copy"), 1200);
};
$<HTMLButtonElement>("refresh").onclick = () => void refreshBalances();

$<HTMLButtonElement>("grant").onclick = (ev) =>
  busy(ev.currentTarget as HTMLButtonElement, async () => {
    const capText = $<HTMLInputElement>("cap").value.trim();
    const days = Number($<HTMLInputElement>("days").value);
    const consent = $<HTMLInputElement>("consent").checked;
    const displayName = $<HTMLInputElement>("name").value.trim();
    if (!/^\d+(\.\d{1,6})?$/.test(capText) || Number(capText) < Number(cfg.priceUsd) || Number(capText) > 5)
      return status("grant-status", `Giới hạn phải từ ${cfg.priceUsd} đến 5 USDT. / Cap must be ${cfg.priceUsd}–5 USDT.`, "err");
    if (!Number.isInteger(days) || days < 1 || days > 90)
      return status("grant-status", "Số ngày phải từ 1 đến 90. / Days must be 1–90.", "err");
    if (!saved || !signer) return;

    status("grant-status", "Xác nhận passkey để cấp quyền… / Confirm the passkey to grant…");
    try {
      // Fresh session key, generated here and sent once to the server (it never touches storage).
      const sessionKey = generatePrivateKey();
      const expiry = Math.floor(Date.now() / 1000) + days * 86_400;
      const granted = await client.grantSession({
        wallet: wallet(),
        signer,
        sessionSigner: signerFromPrivateKey(sessionKey),
        permissions: permissionsFor(parseUnits(capText, 6)),
        expiry,
        x402Tokens: [cfg.usdt], // USDT->Permit2 approval + signature checkers, in the same intent
        onStatus: (s) => status("grant-status", `… ${s}`),
      });
      const serializedSession = serializeSession(granted);

      status("grant-status", "Đang lưu… / Saving…");
      const res = await fetch("/api/onboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serializedSession,
          sessionPrivateKey: sessionKey,
          walletAddress: saved.address,
          displayName: consent && displayName ? displayName : undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; telegramLink?: string | null };
      if (!res.ok || !body.ok) throw new Error(body.error ?? `server ${res.status}`);

      sess = {
        publicKey: serializedSession.publicKey,
        expiry,
        capUsdt: capText,
        grantTx: (granted as { transactionHash?: string }).transactionHash,
        telegramLink: body.telegramLink,
      };
      save("vnb:session", sess);
      status("grant-status", "✅ Đã cấp quyền. / Granted.", "ok");
      render();
    } catch (e) {
      status("grant-status", explain(e), "err");
    }
  });

$<HTMLButtonElement>("revoke").onclick = (ev) =>
  busy(ev.currentTarget as HTMLButtonElement, async () => {
    if (!saved || !signer || !sess) return;
    if (!confirm("Thu hồi quyền của agent? / Revoke the agent's access?")) return;
    status("revoke-status", "Xác nhận passkey… / Confirm the passkey…");
    try {
      const r = await client.revokeSession({ wallet: wallet(), signer, session: sess.publicKey });
      const tx = (r as { transactionHash?: string }).transactionHash;
      sess = { ...sess, expiry: 0 };
      save("vnb:session", sess);
      status("revoke-status", `✅ Đã thu hồi. / Revoked.${tx ? ` tx ${short(tx)}` : ""}`, "ok");
      if (tx) $<HTMLAnchorElement>("mine-tx").href = scan("tx", tx);
      render();
    } catch (e) {
      status("revoke-status", explain(e), "err");
    }
  });

render();
