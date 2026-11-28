// Onboarding page markup. The logic lives in src/web/client.ts (bundled to /app.js).
// Config goes in as JSON (not inline script), escaped so it can't close the <script> tag.

export type PageCfg = { appCodes: string[]; usdt: string; rpc: string; priceUsd: string };

export function onboardingPage(c: PageCfg): string {
  const json = JSON.stringify(c).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>VN Brief Agent</title>
<meta name="description" content="Bản tin crypto mỗi sáng qua Telegram, agent tự trả phí từ ví Altana của bạn. / A daily crypto brief on Telegram, paid by an agent from your own Altana wallet.">
<style>
  :root { color-scheme: light dark; --fg:#1b1d21; --muted:#5d6470; --bg:#f6f7f9; --card:#fff; --line:#e2e5ea; --accent:#2f6fde; --ok:#1d7a46; --err:#b3261e; }
  @media (prefers-color-scheme: dark) { :root { --fg:#e8eaee; --muted:#9aa2ae; --bg:#121418; --card:#1b1e24; --line:#2c313a; --accent:#7aa7ff; --ok:#5fcf8e; --err:#ff8a80; } }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color:var(--fg); background:var(--bg); }
  main { max-width: 560px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 1.5rem; margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 0 0 8px; }
  .lead { color: var(--muted); margin: 0 0 20px; }
  section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .n { display:inline-block; min-width: 1.6em; color: var(--accent); font-weight: 600; }
  p, li { margin: 6px 0; }
  .muted { color: var(--muted); font-size: .92rem; }
  button { font: inherit; padding: 10px 16px; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent); color: #fff; cursor: pointer; min-height: 44px; }
  button.ghost { background: transparent; color: var(--accent); }
  button.danger { background: transparent; color: var(--err); border-color: var(--err); }
  button:disabled { opacity: .55; cursor: progress; }
  a.btn { display:inline-flex; align-items:center; min-height:44px; padding:10px 16px; border-radius:8px; background:var(--accent); color:#fff; text-decoration:none; }
  .row { display:flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88rem; word-break: break-all; }
  label { display:block; margin: 10px 0 4px; font-size: .95rem; }
  input[type=number], input[type=text] { font: inherit; width: 100%; padding: 9px 10px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: inherit; }
  .check { display:flex; gap: 8px; align-items: flex-start; margin-top: 10px; }
  .check input { margin-top: 4px; }
  dl { display:grid; grid-template-columns: max-content 1fr; gap: 4px 12px; margin: 8px 0 12px; }
  dt { color: var(--muted); }
  dd { margin: 0; }
  a { color: var(--accent); }
  .status { margin-top: 10px; font-size: .92rem; }
  .status.ok { color: var(--ok); } .status.err { color: var(--err); }
  .hidden { display: none !important; }
  .warn { border-left: 3px solid var(--accent); padding-left: 10px; }
</style>
</head>
<body>
<main>
  <h1>VN Brief Agent</h1>
  <p class="lead">Bản tin crypto mỗi sáng (~8h giờ VN) qua Telegram. Agent tự trả phí x402 từ <b>ví của bạn</b>, trong giới hạn bạn đặt trên chain.<br>
  <span class="muted">A daily crypto brief on Telegram. The agent pays per brief over x402 from <b>your own</b> Altana wallet, within an on-chain cap you set.</span></p>

  <section id="step-create">
    <h2><span class="n">1</span>Tạo ví / Create your wallet</h2>
    <p>Ví Altana trên Celo, bảo vệ bằng passkey (Face ID / vân tay). Bạn giữ passkey, mình không giữ khoá nào.<br>
    <span class="muted">An Altana smart wallet on Celo, secured by a passkey on this device. You hold the passkey; we never hold a key.</span></p>
    <div class="row">
      <button id="create">Tạo ví / Create wallet</button>
      <button id="recover" class="ghost">Đã có ví / I already have one</button>
    </div>
    <div id="create-status" class="status hidden"></div>
  </section>

  <section id="step-fund" class="hidden">
    <h2><span class="n">2</span>Nạp tiền / Fund it</h2>
    <p>Địa chỉ ví / Wallet address:</p>
    <div class="row"><code id="addr"></code><button id="copy" class="ghost">Copy</button></div>
    <p class="muted">Số dư / Balance: <span id="bal">…</span> <button id="refresh" class="ghost" style="min-height:0;padding:2px 8px">↻</button> · <a id="addr-link" target="_blank" rel="noopener">celoscan</a></p>
    <p>Nạp trên <b>mạng Celo</b>, từ sàn hoặc ví <b>của chính bạn</b>:</p>
    <ul>
      <li><b>~20 CELO</b> (≈ $1.1): phí đăng ký KeyStore của Altana, $0.50 cho mỗi key. Ví mới đăng ký 2 key (key chính + session key). Phí này <b>chỉ trả được bằng CELO</b>, và số CELO thay đổi theo giá CELO.</li>
      <li><b>0.3 USDT</b>: tiền trả bản tin (${escapeHtml(c.priceUsd)} USDT/bản tin).</li>
    </ul>
    <p class="muted">Fund on the Celo network from your own exchange or wallet: about 20 CELO (≈ $1.1) for Altana's KeyStore registration fee ($0.50 per key, two keys for a new wallet, payable in CELO only), plus 0.3 USDT for the briefs (${escapeHtml(c.priceUsd)} USDT each).</p>
    <div id="need" class="status hidden" aria-live="polite"></div>
  </section>

  <section id="step-grant" class="hidden">
    <h2><span class="n">3</span>Cấp quyền cho agent / Grant the agent</h2>
    <p class="muted">Agent nhận một session key chỉ được trả USDT, có giới hạn mỗi ngày và ngày hết hạn. Thu hồi bất cứ lúc nào bằng 1 giao dịch.<br>
    The agent gets a session key that can only pay in USDT, with a daily cap and an expiry. Revoke any time in one transaction.</p>
    <label for="cap">Giới hạn chi tiêu mỗi ngày (USDT) / Daily spend cap</label>
    <input id="cap" type="number" min="${escapeHtml(c.priceUsd)}" max="5" step="0.01" value="0.05" inputmode="decimal">
    <label for="days">Hiệu lực (ngày) / Valid for (days)</label>
    <input id="days" type="number" min="1" max="90" step="1" value="14" inputmode="numeric">
    <label for="name">Tên hoặc handle X (không bắt buộc) / Name or X handle (optional)</label>
    <input id="name" type="text" maxlength="64" placeholder="@handle">
    <div class="check"><input id="consent" type="checkbox"><label for="consent" style="margin:0">Đồng ý công khai tên/handle này là người dùng của dự án trong bài dự thi.<br><span class="muted">I agree to be named as a user in the hackathon submission.</span></label></div>
    <div class="row" style="margin-top:14px"><button id="grant">Cấp quyền / Grant access</button></div>
    <div id="grant-status" class="status hidden"></div>
  </section>

  <section id="step-mine" class="hidden">
    <h2><span class="n">4</span>Ví của tôi / My agent access</h2>
    <dl>
      <dt>Trạng thái / State</dt><dd id="mine-state"></dd>
      <dt>Giới hạn / Cap</dt><dd id="mine-cap"></dd>
      <dt>Hết hạn / Expires</dt><dd id="mine-exp"></dd>
      <dt>Giao dịch / Tx</dt><dd><a id="mine-tx" target="_blank" rel="noopener"></a></dd>
    </dl>
    <div id="tg-box" class="hidden">
      <p><b>Bước cuối: kết nối Telegram.</b> Mở bot và bấm <i>Start</i>.<br><span class="muted">Last step: open the bot and press Start.</span></p>
      <div class="row" style="margin-bottom:12px"><a id="tg-link" class="btn" target="_blank" rel="noopener">Mở Telegram / Open Telegram</a></div>
      <p class="muted">Link dùng một lần, hết hạn sau 24 giờ. / One-time link, valid for 24 hours.</p>
    </div>
    <div class="row"><button id="revoke" class="danger">Thu hồi quyền / Revoke access</button></div>
    <div id="revoke-status" class="status hidden"></div>
  </section>

  <p class="muted">Mã nguồn / Source: <a href="https://github.com/itsjusttu/celo-brief-agent" target="_blank" rel="noopener">github.com/itsjusttu/celo-brief-agent</a> · <a href="/.well-known/agent-card.json">agent card</a></p>
</main>
<script id="cfg" type="application/json">${json}</script>
<script type="module" src="/app.js"></script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}
