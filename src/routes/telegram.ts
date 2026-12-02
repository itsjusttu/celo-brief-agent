// Telegram webhook: POST /api/telegram
//   /start <code>  -> links this chat to the wallet that asked for the link (deep link from the app)
//   /start         -> explains how to use Recurra
//   /status        -> this wallet's subscriptions and next charges
// Telegram retries any non-2xx answer, so we verify the secret, answer 200 at once and do the
// rest in the background.
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";
import { cfg } from "../lib/config.js";
import { background } from "../lib/background.js";
import { sendTelegram } from "../lib/telegram.js";
import { consumeLinkCode, bindChat, walletOfChat, getSubs, subIdsOfWallet } from "../lib/store.js";
import { chain } from "../lib/chain.js";
import { formatUsdt, periodName } from "../lib/billing.js";

type Update = { message?: { chat: { id: number; type: string }; text?: string } };

function authorized(header: string | undefined): boolean {
  const want = cfg.telegram.webhookSecret;
  if (!want) return false;
  const a = Buffer.from(header ?? ""), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createTelegramApp() {
  const app = new Hono();

  app.post("/api/telegram", async (c) => {
    if (!authorized(c.req.header("x-telegram-bot-api-secret-token"))) return c.json({ error: "unauthorized" }, 401);
    const update = await c.req.json<Update>().catch(() => ({}) as Update);
    const msg = update.message;
    if (!msg?.text || msg.chat.type !== "private") return c.json({ ok: true }); // ignore groups / non-text
    const chatId = String(msg.chat.id);
    const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
    const appUrl = cfg.appUrl();

    background(`telegram ${cmd}`, async () => {
      if (cmd === "/start") {
        // Already connected: a bare /start, or a code that was used already, is not an error.
        const alreadyConnected = async (): Promise<boolean> => {
          const w = await walletOfChat(chatId);
          if (!w) return false;
          await sendTelegram(chatId, `You're already connected to ${w.slice(0, 6)}…. Send /status to see your subscriptions.`);
          return true;
        };
        if (arg && /^[A-Za-z0-9_-]{8,64}$/.test(arg)) {
          const wallet = await consumeLinkCode(arg);
          if (!wallet) return (await alreadyConnected()) || sendTelegram(chatId, `This link expired or was already used. Open the app again: ${appUrl}`);
          await bindChat(wallet, chatId);
          return sendTelegram(chatId, `✅ Connected to ${wallet.slice(0, 8)}…\nYou'll get a message for every charge, failed payment and new subscriber. Send /status any time.`);
        }
        return (await alreadyConnected()) || sendTelegram(chatId, `👋 Recurra: USDT subscriptions on Celo, collected by an agent under a cap you set.\nOpen the app and connect Telegram from Profile: ${appUrl}`);
      }
      if (cmd === "/status") {
        const wallet = await walletOfChat(chatId);
        if (!wallet) return sendTelegram(chatId, `No wallet connected yet. Connect it from Profile: ${appUrl}`);
        const subs = await getSubs(await subIdsOfWallet(wallet));
        if (subs.length === 0) return sendTelegram(chatId, `No subscriptions yet for ${wallet.slice(0, 8)}…`);
        const lines = await Promise.all(
          subs.map(async (s) => {
            const p = await chain().getPlan(s.planId);
            return `• ${p.name}: ${formatUsdt(p.price)} USDT/${periodName(p.period)}, ${s.status}`;
          }),
        );
        return sendTelegram(chatId, `Your subscriptions:\n${lines.join("\n")}\n\nManage them: ${appUrl}/#subscriptions`);
      }
      return sendTelegram(chatId, "Commands: /status");
    });
    return c.json({ ok: true });
  });

  return app;
}
