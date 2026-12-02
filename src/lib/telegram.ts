import { cfg } from "./config.js";

export async function sendTelegram(chatId: string, text: string) {
  if (!cfg.telegram.token) throw new Error("TELEGRAM_BOT_TOKEN missing");
  const r = await fetch(`https://api.telegram.org/bot${cfg.telegram.token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    // Plain text: plan names are merchant text, and HTML parsing refuses a message with "<" or "&" in it.
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    // A slow Telegram must not hold up the charges behind this one.
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Telegram ${r.status}: ${await r.text()}`);
}
