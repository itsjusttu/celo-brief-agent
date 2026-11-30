# Recurra — USDT subscriptions on Celo, collected by an agent you can switch off in one transaction

**Problem.** Crypto has no "subscribe" button. Merchants chase invoices every period, subscribers
have to remember to pay, and the usual workaround — an unlimited token approval to an app — lets
that app take everything.

**Recurra.** A merchant creates a plan (name, USDT price, weekly or monthly) and shares a checkout
link. The subscriber, from their own **Altana smart agentic wallet** (passkey, non-custodial),
grants Recurra's agent a session key that can do exactly one thing: pay *this* plan, at most its
price per period, until the last period they chose. Each period the agent collects once. Cancel =
revoke the key, one transaction.

Built for Loops House × Celo "Agents Open for Business" — **Altana Smart Agentic Wallets** track.

Live: **https://recurra.pro** (landing) · app: **https://app.recurra.pro** ·
demo checkout: [app.recurra.pro/s/1](https://app.recurra.pro/s/1) (0.25 USDT/week) ·
[app.recurra.pro/s/0](https://app.recurra.pro/s/0) (1 USDT/month) ·
agent card: [recurra.pro/.well-known/agent-card.json](https://recurra.pro/.well-known/agent-card.json)

One deployment, routed by host: `recurra.pro` serves the landing page (its `/app` and `/s/<id>`
move to the app host), `app.recurra.pro` serves the app at `/` and the checkout. Passkeys created on
either use **rpId `recurra.pro`**, so a wallet works on both. The original host
`celo-brief-agent.vercel.app` keeps serving every page with no redirect, because passkeys are bound
to the domain they were created on and wallets created there must keep working there.

```
 subscriber (passkey = admin)                          Celo mainnet
   │ grantSession: allow RecurraBilling.pay only, ───► Altana account + KeyStore
   │   spend cap = plan price per week/month, expiry = last period
   │ execute (passkey): USDT.approve + RecurraBilling.subscribe(plan, periods, keyHash, startNow)
   │   → records which session key may pay; startNow charges the current period now,
   │     otherwise the first charge is the next period's (no double charge late in a period)
   ▼
 /api/subscriptions ── checks the key is granted on chain and is the one recorded ──► Upstash (encrypted key)
                                                                        │
 Vercel Cron 01:00 UTC ── for each due subscription ──────────────────┘
   claim (sub, period) in Redis → Altana execute(session, RecurraBilling.pay(subId))  [ERC-8021 tagged]
   → USDT moves subscriber → plan payout, once per calendar period
   failure → grace (3 days, Telegram reminders) → paused; revoked key → cancelled
 ERC-8004 identity: agentId 10173, card at /.well-known/agent-card.json
```

## Why the subscriber is safe

Full security model, assumptions and known limits: [docs/CONTRACT.md](docs/CONTRACT.md).

Three independent layers. Contracts enforce the first two, so they hold even if our server fails or
is compromised. The third runs on our server and only prevents wasted attempts:

| Layer | Guarantee | Where |
|---|---|---|
| **RecurraBilling** | `pay(subId)` charges the plan's **fixed price** to the plan's **fixed payout**, **once per calendar period**, never a missed period later, never after the last agreed period — and only when the subscriber's wallet runs it **under the session key recorded at subscribe time** (`getContextKeyHash()`). Revoking that key ends the subscription: no other key of the wallet can pay it. No owner, no upgrades, holds no funds. | [`contracts/src/RecurraBilling.sol`](contracts/src/RecurraBilling.sol) |
| **Altana account** (IthacaAccount) | The session can only call `RecurraBilling.pay`; its USDT spend cap is the plan price per week/month and counts **any balance decrease** during the batch, including a contract pulling with `transferFrom`; approvals a session makes are reset after the batch; the key expires after the last period. | session grant in [`src/web/client/wallet.ts`](src/web/client/wallet.ts) |
| **Charger** | One Redis claim per (subscription, period) before sending, so overlapping cron runs never even send twice; the chain is re-read before every attempt. | [`src/agent/charger.ts`](src/agent/charger.ts) |

Relay fees are paid in CELO under a separate daily CELO cap: a fee in USDT would count against
the USDT cap (= the price) and make the charge fail.

### Verified against the real Altana account

Tests: 22 unit (incl. calendar fuzzing against a Gregorian reference), invariant tests
(≤ price × periods, ≤ 1 charge per period, only the recorded usable key, nothing after cancel,
contract holds nothing) and 14 mainnet-fork tests.

`contracts/test/RecurraBilling.fork.t.sol` forks Celo mainnet, delegates a fresh EOA (EIP-7702) to
the same proxy Altana wallets use (`0xc0F1…6fA3` → IthacaAccount `0x4B5d…fA79`), grants a session
the way `grantSession` does and lets the session sign `execute` itself. It shows: the session pays
next week; a second charge in the same week reverts (`AlreadyPaid`); **the Altana spend cap blocks
an over-cap pull** (`ExceededSpendLimit(USDT)`); another session of the same wallet cannot pay
(`WrongSessionKey`); revoked and expired keys cannot pay; the session cannot call `USDT.transfer`
(`UnauthorizedCall`); nothing after the last period; the contract's calendar equals the account's
own `startOfSpendPeriod` (fuzzed 2000–2200) and month ends / leap day work under a real Month cap.

## On-chain proof (Celo mainnet)

| What | Transaction / address |
|---|---|
| ERC-8004 identity, **agentId 10173** | [`0x450f8927…7fdacf`](https://celoscan.io/tx/0x450f8927e568ec8c3fba194403351e626f465c2b869cf9c6b228841e937fdacf) — owner = agent wallet `0x4De2308D558E01B0Aa1b5371A4d0b26D2e2988d1` |
| ERC-8004 agent URI → `recurra.pro` | [`0xf8170c27…6d76`](https://celoscan.io/tx/0xf8170c2780cfca93bd9a4e774aa3ead68f564ae5fc3498d6930569fb91b46d76) — `setAgentURI(10173, …)` (tagged); `tokenURI(10173)` = [`https://recurra.pro/.well-known/agent-card.json`](https://recurra.pro/.well-known/agent-card.json), read back from chain (was the `celo-brief-agent.vercel.app` card) |
| **RecurraBilling v2** (live) | [`0xb8F00170432a7C268e9f84AFbaC9c48025327822`](https://celoscan.io/address/0xb8F00170432a7C268e9f84AFbaC9c48025327822) — [Sourcify match](https://repo.sourcify.dev/42220/0xb8F00170432a7C268e9f84AFbaC9c48025327822); deploy tx [`0xaa33e58e…c002c9`](https://celoscan.io/tx/0xaa33e58e34bac7886905022e6e2361c4aba567721f458e580e52496ee1c002c9) (tagged) |
| Demo plan 0 "0xTu Alpha" — 1 USDT/month | [`0xee394489…a27b`](https://celoscan.io/tx/0xee39448995a127033b0c2171ffe5fa281f0779cdce443bf7c27a046d7d5aa27b) (tagged) |
| Demo plan 1 "0xTu Alpha Weekly" — 0.25 USDT/week | [`0x494f915b…93c6`](https://celoscan.io/tx/0x494f915b196db7cc2a5bc4d01a219983e4c058fe31fb11a16084953ced5f93c6) (tagged) |
| RecurraBilling v1 — **superseded**, no subscriptions | [`0xDb3Af71bF8Ab1b3d49B6f30cAEa769653f3C4008`](https://celoscan.io/address/0xDb3Af71bF8Ab1b3d49B6f30cAEa769653f3C4008) (source at commit `ffb36be`, Sourcify match). Replaced after an internal review: v2 adds `startNow` and input hardening, see [docs/CONTRACT.md](docs/CONTRACT.md). |

### First subscription on v2 (builder's own end-to-end test, not independent traction)

Wallet [`0x3F8D590356b424a5AA7E12ec8DF7617F394265a5`](https://celoscan.io/address/0x3F8D590356b424a5AA7E12ec8DF7617F394265a5)
(Altana passkey wallet) subscribed to plan 1 "0xTu Alpha Weekly" with **Start next week** — read
back from chain on 2026-11-29:

| Step | Transaction | What the chain shows |
|---|---|---|
| Session grant | [`0xe0ca33fa…e375`](https://celoscan.io/tx/0xe0ca33faa53f611e26061c780104f6a65ceea8c2d8723350903b320f1fb0e375) | key `0xfbdbe889…fb26` (secp256k1, not super-admin, expires 2027-01-26 00:00 UTC); `canExecute(RecurraBilling.pay)` = true, `canExecute(USDT.transfer)` = false; spend caps: **USDT 0.25 / week**, CELO 1 / day (relay fees). No ERC-8021 tag (SDK gap, below). |
| Subscribe | [`0x35cebaaa…d27c`](https://celoscan.io/tx/0x35cebaaae3128628ea8dfad88628f85b38a5ec52149ff31a8806e18e448ed27c) | passkey `execute`: USDT allowance 2 USDT (= 0.25 × 8) + `subscribe(1, 8, key, false)` → `Subscribed(subId 0, firstPeriod 2970, lastPeriod 2977)`: 8 weekly charges from Mon 2026-11-30 to the week ending 2027-01-24, nothing charged at sign-up. **Tagged** `altana,vn_brief_agent,celo_9eb672380885` (inside the relayed call). |
| First automatic charge | [`0x8872d045…6942`](https://celoscan.io/tx/0x8872d0456b80b6d8c20439e17a98769f131d9316eeae69890759951713df6942) | sent by the daily Vercel Cron run under the session key, 2026-11-30 01:46:46 UTC, with no action by the subscriber: `Charged(subId 0, planId 1, period 2970)`, **0.25 USDT** from the subscriber's wallet to the plan's payout `0xd1AffC3b…5BFB`. Read back: `lastPaid` = 2970, `isDue(0)` = false, and it is the contract's only `Charged` event so far. **Tagged** `altana,vn_brief_agent,celo_9eb672380885` (inside the relayed call). |

Every transaction Recurra sends or has a wallet send through `execute` carries the ERC-8021 tag
`vn_brief_agent,celo_9eb672380885` (check any hash with `npm run verify:tx -- 0x…`; for relayed
calls the tag sits inside the inner call). Known gap: `@altananetwork/sdk` 1.2.0 does not tag
`grantSession` / `revokeSession`.

Demo plans are owned by the agent wallet and pay out to the builder's wallet
`0xd1AffC3b88E23bCBfF209b36267744f8e2035BFB`.

## Costs for a subscriber

- Altana KeyStore fee when a key is first granted: $0.50 per key, paid in CELO. A new wallet
  registers two keys (≈ 19 CELO ≈ $1.1 at today's price); each further subscription is one key.
  The checkout quotes the exact figure for the user's wallet before they sign.
- A small relay fee in CELO for the checkout and for each charge.

## Run

One Hono app on Vercel Functions (`src/index.ts`), Upstash Redis, a Vercel Cron at 01:00 UTC.

```
cp .env.example .env     # fill values (never commit .env)
npm install
npm test                 # bundle check + integration test (fake Redis + fake chain, no mainnet)
npm run build            # bundle src/web/client -> public/app.js (commit it: Vercel serves public/ from the repo)
npm run dev              # local server (needs the Upstash vars)
npm run charge:once      # one charging pass, same guards as the cron
npm run telegram:webhook
npm run verify:tx -- 0x<hash>
npm run set:agent-uri -- https://recurra.pro/.well-known/agent-card.json   # ERC-8004 agent URI (dry run; add --send)

cd contracts
forge test                                   # unit tests + Celo mainnet fork tests
forge test --match-contract RecurraBillingForkTest -vvv
npm run deploy:billing                       # (from repo root) dry run; add -- --send
```
