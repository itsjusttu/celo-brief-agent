# VN Brief Agent

An agent that acts from the user's **Altana smart agentic wallet on Celo** under a capped session key
(spend cap per day, expiry, revocable in one tx). Every morning it **pays for a crypto brief over x402**
and delivers it to the user's Telegram in Vietnamese/English.

Built for Loops House × Celo "Agents Open for Business" — Altana Smart Agentic Wallets track
(+ Agent Vault track, optional).

```
 user (passkey = admin)                      Celo mainnet
   │ createPasskeyWallet + grantSession ──►  Altana KeyStore (cap, expiry)
   ▼
 web onboarding ──► Upstash Redis (serialized session + encrypted session key)
                          │
 Vercel Cron (daily) ─────┘── fetchWithX402 ──► seller /brief (x402, USDT)
        │                                          │ settle via api.x402.celo.org
        └── Telegram (webhook) ◄── brief ──────────┘
 ERC-8004 identity: agent card at /.well-known/agent-card.json
 ERC-8021 tags: viem withAttribution on our own txs; createClient({ appCode }) on Altana execute
```

Live: **https://celo-brief-agent.vercel.app** (onboarding) · agent card:
[/.well-known/agent-card.json](https://celo-brief-agent.vercel.app/.well-known/agent-card.json)

## Proof on Celo mainnet

All hashes below were read back from chain (receipts, decoded events) on 2026-11-29.

| What | Transaction | Details |
|---|---|---|
| ERC-8004 identity | [`0x450f8927…7fdacf`](https://celoscan.io/tx/0x450f8927e568ec8c3fba194403351e626f465c2b869cf9c6b228841e937fdacf) | **agentId 10173** on the Identity Registry `0x8004A169…a432`, owner = agent wallet `0x4De2308D558E01B0Aa1b5371A4d0b26D2e2988d1`, `tokenURI` = the agent card above. Tagged `vn_brief_agent,celo_9eb672380885`. |
| Altana session grant | [`0xcbe23aa0…8e39b`](https://celoscan.io/tx/0xcbe23aa0085491d2c30705e04437128a8e852daeef2c78ef29ba0c9b8db8e39b) | Altana wallet [`0x3F8D590356b424a5AA7E12ec8DF7617F394265a5`](https://celoscan.io/address/0x3F8D590356b424a5AA7E12ec8DF7617F394265a5) authorizes the session key (keyHash `0xcf2e9d53…f2f0a`). Events: `SpendLimitSet` USDT **0.05 / day**; `CanExecuteSet` USDT `transfer` (plus the Altana orchestrator the SDK adds); `KeyRegistered` root + session key in the Celo KeyStore, session **expiry 2026-12-12 18:47 UTC**; USDT→Permit2 approval and USDT + Permit2 signature checkers for x402. |
| x402 payment (`/brief`) | [`0x616730a2…b62c5`](https://celoscan.io/tx/0x616730a27b0f312debc897425c30d59399c7cc5a18c24e3644980e259c4b62c5) | `transferWithAuthorization` of **0.01 USDT** from the Altana wallet above to the seller PayTo `0xd1AffC3b88E23bCBfF209b36267744f8e2035BFB`, settled by the Celo x402 facilitator, signed by the capped session key. |
| Revoke | _pending_ | |

Notes for reviewers:
- These three runs are the **builder's own end-to-end test** (the test wallet was funded from the
  builder's wallet), not independent-user traction.
- x402 payments carry no ERC-8021 tag by design; they are counted by the registered PayTo address.
- `@altananetwork/sdk` 1.2.0 tags `execute` only: `grantSession` / `revokeSession` ignore
  `createClient({ appCode })`, so the grant above carries no tag (checked with `npm run verify:tx`).

## Run
Everything is one Hono app deployed as Vercel Functions (`src/index.ts`), with Upstash Redis
for state and a Vercel Cron at 01:00 UTC (`vercel.json`).
```
cp .env.example .env   # fill values (never commit .env)
npm install
npm test               # bundle check + integration test (fake Redis + fake seller, no mainnet)
npm run build          # bundle src/web/client.ts -> public/app.js (commit it: Vercel serves public/ from the repo)
npm run check:supported
npm run dev            # local server (needs Upstash vars)
npm run register8004   # ERC-8004 identity (dry run; add -- --send)
npm run telegram:webhook
npm run verify:tx -- 0x<hash>   # ERC-8021 tags, including inside relayed calls
```
