# Recurra: USDT subscriptions on Celo, collected by an agent you can switch off in one transaction

**Problem.** Crypto has no "subscribe" button. Merchants chase invoices every period, subscribers
have to remember to pay, and the usual workaround, an unlimited token approval to an app, lets
that app take everything.

**Recurra.** A merchant creates a plan (name, USDT price, weekly or monthly) and shares a checkout
link. The subscriber, from their own **Altana smart agentic wallet** (passkey, non-custodial),
grants Recurra's agent a session key that can do exactly one thing: pay *this* plan, at most its
price per period, until the last period they chose. Each period the agent collects once. Cancel =
revoke the key, one transaction.

Built for the Loops House × Celo hackathon "Agents Open for Business", in the **Altana Smart Agentic Wallets** track.

## Live demo

| | |
|---|---|
| Video walkthrough | **https://youtu.be/b-GXcSdhjxs** |
| Launch post on X | [x.com/itsjusttu_/status/2128365738830496246](https://x.com/itsjusttu_/status/2128365738830496246) |
| Landing page | **https://recurra.pro** (with live totals counted from the contract's events; they include test subscriptions the builder created or funded) |
| App | **https://app.recurra.pro** |
| Demo checkouts | [0.25 USDT / week](https://app.recurra.pro/s/1) · [1 USDT / month](https://app.recurra.pro/s/0) |
| Contract (verified) | [`0xb8F00170432a7C268e9f84AFbaC9c48025327822`](https://celoscan.io/address/0xb8F00170432a7C268e9f84AFbaC9c48025327822) on Celo mainnet · [source on Sourcify](https://repo.sourcify.dev/42220/0xb8F00170432a7C268e9f84AFbaC9c48025327822) |
| First automatic charge | [`0x8872d045…6942`](https://celoscan.io/tx/0x8872d0456b80b6d8c20439e17a98769f131d9316eeae69890759951713df6942) (more under [On-chain proof](#on-chain-proof-celo-mainnet)) |
| Agent | ERC-8004 **#10173** · [agent card](https://recurra.pro/.well-known/agent-card.json) |
| Notifications | Telegram [@RecurraPay_Bot](https://t.me/RecurraPay_Bot) |

You can look around without a wallet. Subscribing needs a passkey and about 20 CELO in a new wallet
([costs](#costs-for-a-subscriber)).

## Check it yourself

Needs Node.js 20 or newer. After `npm install`, these commands need **no network, no `.env`, no
secrets and no open ports**:

```
git clone https://github.com/itsjusttu/recurra.git
cd recurra
npm install
npm test             # app, API, agent and Telegram bot
npm run typecheck
npm run build        # rebuilds the committed public/app.js and public/landing.js, with no changes
```

`npm test` runs the real server code. Redis and Telegram are faked inside the test process, a fake
chain applies RecurraBilling's rules, and any other network call fails the run. It also fails if a
committed browser bundle is out of date.

The contract tests need [Foundry](https://getfoundry.sh) (last run with forge 1.10.1):

```
git submodule update --init     # forge-std
npm run test:contracts          # 22 unit + 3 invariant tests. Offline, but the first run downloads solc 0.8.28
npm run test:fork               # 14 tests on a fork of Celo mainnet. Needs network (forno.celo.org), no keys
```

To check that a transaction carries our ERC-8021 tag (needs network, no keys):

```
npm run verify:tx -- 0x8872d0456b80b6d8c20439e17a98769f131d9316eeae69890759951713df6942
```

## Architecture

One deployment, routed by host: `recurra.pro` serves the landing page (its `/app` and `/s/<id>`
move to the app host), `app.recurra.pro` serves the app at `/` and the checkout. Passkeys created on
either use **rpId `recurra.pro`**, so a wallet works on both.
`celo-brief-agent.vercel.app`: legacy domain, kept for an early test wallet.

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
 After a revoke the agent tries the charge again by simulation only (the relay's wallet_prepareCalls,
   nothing signed or sent), at once and on the next due date, and keeps each refusal as proof it is blocked
 ERC-8004 identity: agentId 10173, card at /.well-known/agent-card.json
```

| Path | What it is |
|---|---|
| [`contracts/src/RecurraBilling.sol`](contracts/src/RecurraBilling.sol) | Plans, subscriptions and `pay()`: the billing rules, on chain |
| [`src/agent/charger.ts`](src/agent/charger.ts) | The agent: finds due subscriptions, reserves the period, pays, handles failures |
| [`src/routes/`](src/routes) | HTTP routes: API, cron (protected by `CRON_SECRET`), Telegram webhook (protected by its secret), agent card |
| [`src/lib/`](src/lib) | Chain access (`chain.ts`), calendar maths that mirror the contract (`billing.ts`), Redis and key encryption (`store.ts`), live totals (`stats.ts`) |
| [`src/web/`](src/web) | Landing page, app and checkout. [`client/wallet.ts`](src/web/client/wallet.ts) has everything the browser does with the Altana wallet |
| [`test/integration.ts`](test/integration.ts), [`contracts/test/`](contracts/test) | Tests |
| [`docs/CONTRACT.md`](docs/CONTRACT.md) | Security model, review findings and known limits |

## Why the subscriber is safe

Full security model, assumptions and known limits: [docs/CONTRACT.md](docs/CONTRACT.md).

Three independent layers. Contracts enforce the first two, so they hold even if our server fails or
is compromised. The third runs on our server and only prevents wasted attempts:

| Layer | Guarantee | Where |
|---|---|---|
| **RecurraBilling** | `pay(subId)` charges the plan's **fixed price** to the plan's **fixed payout**, **once per calendar period**, never a missed period later, never after the last agreed period, and only when the subscriber's wallet runs it **under the session key recorded at subscribe time** (`getContextKeyHash()`). Revoking that key ends the subscription: no other key of the wallet can pay it. No owner, no upgrades, holds no funds. | [`contracts/src/RecurraBilling.sol`](contracts/src/RecurraBilling.sol) |
| **Altana account** (IthacaAccount) | The session can only call `RecurraBilling.pay`; its USDT spend cap is the plan price per week/month and counts **any balance decrease** during the batch, including a contract pulling with `transferFrom`; approvals a session makes are reset after the batch; the key expires after the last period. | session grant in [`src/web/client/wallet.ts`](src/web/client/wallet.ts) |
| **Charger** | One Redis claim per (subscription, period) before sending, so overlapping cron runs never even send twice; the chain is re-read before every attempt. | [`src/agent/charger.ts`](src/agent/charger.ts) |

Relay fees are paid in CELO under a separate daily CELO cap: a fee in USDT would count against
the USDT cap (= the price) and make the charge fail.

### Verified against the real Altana account

Contract tests: 22 unit tests (incl. calendar fuzzing against a Gregorian reference), invariant tests
(≤ price × periods, ≤ 1 charge per period, only the recorded usable key, nothing after cancel,
contract holds nothing) and 14 mainnet-fork tests.

`contracts/test/RecurraBilling.fork.t.sol` forks Celo mainnet, delegates a fresh EOA (EIP-7702) to
the same proxy Altana wallets use (`0xc0F1…6fA3` → IthacaAccount `0x4B5d…fA79`), grants a session
the way `grantSession` does and lets the session sign `execute` itself. It shows: the session pays
next week; a second charge in the same week reverts (`AlreadyPaid`); **the Altana spend cap blocks
an over-cap pull** (`ExceededSpendLimit(USDT)`); another session of the same wallet cannot pay
(`WrongSessionKey`); revoked and expired keys cannot pay; the session cannot call `USDT.transfer`
(`UnauthorizedCall`); nothing after the last period; the contract's calendar equals the account's
own `startOfSpendPeriod` (fuzzed over the years 2000 to 2200) and month ends / leap day work under a real Month cap.

## On-chain proof (Celo mainnet)

| What | Transaction / address |
|---|---|
| ERC-8004 identity, **agentId 10173** | [`0x450f8927…7fdacf`](https://celoscan.io/tx/0x450f8927e568ec8c3fba194403351e626f465c2b869cf9c6b228841e937fdacf). Owner: agent wallet `0x4De2308D558E01B0Aa1b5371A4d0b26D2e2988d1` |
| ERC-8004 agent URI → `recurra.pro` | [`0xf8170c27…6d76`](https://celoscan.io/tx/0xf8170c2780cfca93bd9a4e774aa3ead68f564ae5fc3498d6930569fb91b46d76): `setAgentURI(10173, …)` (tagged); `tokenURI(10173)` = [`https://recurra.pro/.well-known/agent-card.json`](https://recurra.pro/.well-known/agent-card.json), read back from chain |
| **RecurraBilling v2** (live) | [`0xb8F00170432a7C268e9f84AFbaC9c48025327822`](https://celoscan.io/address/0xb8F00170432a7C268e9f84AFbaC9c48025327822), [Sourcify match](https://repo.sourcify.dev/42220/0xb8F00170432a7C268e9f84AFbaC9c48025327822); deploy tx [`0xaa33e58e…c002c9`](https://celoscan.io/tx/0xaa33e58e34bac7886905022e6e2361c4aba567721f458e580e52496ee1c002c9) (tagged) |
| Demo plan 0 "0xTu Alpha", 1 USDT/month | [`0xee394489…a27b`](https://celoscan.io/tx/0xee39448995a127033b0c2171ffe5fa281f0779cdce443bf7c27a046d7d5aa27b) (tagged) |
| Demo plan 1 "0xTu Alpha Weekly", 0.25 USDT/week | [`0x494f915b…93c6`](https://celoscan.io/tx/0x494f915b196db7cc2a5bc4d01a219983e4c058fe31fb11a16084953ced5f93c6) (tagged) |
| RecurraBilling v1 (**superseded**, no subscriptions) | [`0xDb3Af71bF8Ab1b3d49B6f30cAEa769653f3C4008`](https://celoscan.io/address/0xDb3Af71bF8Ab1b3d49B6f30cAEa769653f3C4008) (source at commit `ffb36be`, Sourcify match). Replaced after an internal review: v2 adds `startNow` and input hardening, see [docs/CONTRACT.md](docs/CONTRACT.md). |

### First subscription on v2 (builder's own end-to-end test, not independent traction)

Wallet [`0x3F8D590356b424a5AA7E12ec8DF7617F394265a5`](https://celoscan.io/address/0x3F8D590356b424a5AA7E12ec8DF7617F394265a5)
(Altana passkey wallet) subscribed to plan 1 "0xTu Alpha Weekly" with **Start next week**. Read
back from chain on 2026-11-29:

| Step | Transaction | What the chain shows |
|---|---|---|
| Session grant | [`0xe0ca33fa…e375`](https://celoscan.io/tx/0xe0ca33faa53f611e26061c780104f6a65ceea8c2d8723350903b320f1fb0e375) | key `0xfbdbe889…fb26` (secp256k1, not super-admin, expires 2027-01-26 00:00 UTC); `canExecute(RecurraBilling.pay)` = true, `canExecute(USDT.transfer)` = false; spend caps: **USDT 0.25 / week**, CELO 1 / day (relay fees). No ERC-8021 tag (SDK gap, below). |
| Subscribe | [`0x35cebaaa…d27c`](https://celoscan.io/tx/0x35cebaaae3128628ea8dfad88628f85b38a5ec52149ff31a8806e18e448ed27c) | passkey `execute`: USDT allowance 2 USDT (= 0.25 × 8) + `subscribe(1, 8, key, false)` → `Subscribed(subId 0, firstPeriod 2970, lastPeriod 2977)`: 8 weekly charges from Mon 2026-11-30 to the week ending 2027-01-24, nothing charged at sign-up. **Tagged** `altana,vn_brief_agent,celo_9eb672380885` (inside the relayed call). |
| First automatic charge | [`0x8872d045…6942`](https://celoscan.io/tx/0x8872d0456b80b6d8c20439e17a98769f131d9316eeae69890759951713df6942) | sent by the daily Vercel Cron run under the session key, 2026-11-30 01:46:46 UTC, with no action by the subscriber: `Charged(subId 0, planId 1, period 2970)`, **0.25 USDT** from the subscriber's wallet to the plan's payout `0xd1AffC3b…5BFB`. Read back: `lastPaid` = 2970, `isDue(0)` = false, and at the time it was the contract's only `Charged` event. **Tagged** `altana,vn_brief_agent,celo_9eb672380885` (inside the relayed call). |

### Revoke demo on v2 (builder's own test, shown in the [video](https://youtu.be/b-GXcSdhjxs))

The same wallet subscribed to plan 1 a second time, then revoked that key in the app on 2026-11-30:

| Step | Transaction | What the chain shows |
|---|---|---|
| Session grant | [`0x25e24595…dcc19`](https://celoscan.io/tx/0x25e245952233e43a63dea629f7335464a8eba30344e999040f4cfa0c986dcc19) | key `0x3c987928…bebe`, same limits as subscription 0. No ERC-8021 tag (SDK gap, below). |
| Subscribe, start now | [`0x7688af5e…24db`](https://celoscan.io/tx/0x7688af5e943b08a4713bc7f58296615a3f336da15459500ec56336076b5724db) | `Subscribed(subId 1, periods 2970 to 2977)` and `Charged(subId 1, period 2970)`: **0.25 USDT** paid at sign-up. **Tagged** `altana,vn_brief_agent,celo_9eb672380885` (inside the relayed call). |
| Revoke | [`0x39c4dc45…26da`](https://celoscan.io/tx/0x39c4dc4578770773f61e039002c026d022e895f3fbd83af2e73c9d0dddc626da) | 11:01:43 UTC: the wallet emits `Revoked(0x3c987928…bebe)`. The key of subscription 0 is untouched. No tag (SDK gap). |
| Agent stopped | none: a simulation | 11:01:49 UTC, 6 seconds later: the agent tried `pay(1)` with the revoked key through the Altana relay (`wallet_prepareCalls`, nothing signed or sent) and was refused: `Key hash 0x3c987928…bebe is unknown` (`KEY_NOT_AUTHORIZED`). The wallet no longer holds the key (read on chain), and the subscriber got a Telegram message. On 2026-12-07, when period 2971 is due, the daily run tries again the same way. |

Every transaction Recurra sends or has a wallet send through `execute` carries the ERC-8021 tag
`vn_brief_agent,celo_9eb672380885` (check any hash with `npm run verify:tx -- 0x…`; for relayed
calls the tag sits inside the inner call). Known gap: `@altananetwork/sdk` 1.2.0 does not tag
`grantSession` / `revokeSession`.

Demo plans are owned by the agent wallet and pay out to the builder's wallet
`0xd1AffC3b88E23bCBfF209b36267744f8e2035BFB`.

### First named user: X [@nguynnghz](https://x.com/nguynnghz)

She is outside the team and funded her own wallet [`0x81B6Cfb7f17528E0FfD30A59c5e1d9e782882860`](https://celoscan.io/address/0x81B6Cfb7f17528E0FfD30A59c5e1d9e782882860)
(Altana passkey wallet). The builder invited her to try Recurra. On 2026-12-02 she subscribed to
plan 1 "0xTu Alpha Weekly" with **Start now** and connected Telegram. The job: pay a weekly USDT
subscription automatically, without remembering to send each week, under a capped key she can
revoke in one transaction.

| Step | Transaction | What the chain shows |
|---|---|---|
| Session grant | [`0x25b966c7…e9`](https://celoscan.io/tx/0x25b966c710659fddc1de0d0e4d078a80fdd06ccc06da6ae390d62946e52fe9dd) | 2026-12-02 03:01 UTC: key `0x2bd936cf…9a3e`, same limits as the other subscriptions (`RecurraBilling.pay` only, USDT 0.25/week, CELO 1/day). No ERC-8021 tag (SDK gap, above). |
| Subscribe, start now | [`0x73276448…7f78`](https://celoscan.io/tx/0x73276448835b9930d3f9d95983df10a82ead8dc4beb1313df9cc3f03ac447f78) | 03:02 UTC: `Subscribed(subId 3, periods 2970 to 2977)` and `Charged(subId 3, period 2970)`: **0.25 USDT** paid at sign-up. Tagged `celo_9eb672380885`. |

The next charge is due on 2026-12-07, collected by the daily cron run.

Her feedback, translated from Vietnamese:

1. "I think Recurra suits recurring fees for paid alpha groups or channels, monthly plans for API or AI tools, and membership fees for Web3 communities, instead of having to remind people to transfer money by hand every period."
2. "The most convenient part is creating a quick payment link: the payer only needs to approve once and that is it. What needs improving is to show more clearly the granted limit, the next collection date and the button to revoke the permission, right on the main screen."
3. "I feel fairly reassured if the permission is clearly limited (maximum amount per period, time limit, can be cancelled at any time) and there is a transparent on-chain transaction history. Without those limits, I would not grant an agent unlimited permission to collect."

What changed because of it: after point 2, each subscription on the dashboard shows the spending
cap, the next payment, the key expiry and a Cancel button without opening the details (commit
`2d2a5ff`). Points 1 and 3 match the limits the agent already works under: a cap per period, an
expiry, and revoking in one transaction.

## Costs for a subscriber

- Altana KeyStore fee when a key is first granted: $0.50 per key, paid in CELO. A new wallet
  registers two keys (≈ 19 CELO ≈ $1.1 at today's price); each further subscription is one key.
  The checkout quotes the exact figure for the user's wallet before they sign.
- A small relay fee in CELO for the checkout and for each charge.

## Run and deploy

One Hono app on Vercel Functions (`src/index.ts`), Upstash Redis, and a Vercel Cron at 01:00 UTC.
Tests don't need this; the commands below do. Run them all from the repository root.

```
cp .env.example .env         # fill in the values (never commit .env)
npm run dev                  # local server (needs the Upstash variables)
npm run charge:once          # one charging pass, with the same guards as the cron. Sends real payments
npm run telegram:webhook     # point the Telegram bot at the deployed app
npm run deploy:billing       # deploy the contract: dry run; add -- --send
npm run set:agent-uri -- https://recurra.pro/.well-known/agent-card.json   # ERC-8004 agent URI: dry run; add --send
```

After changing browser code, run `npm run build` and commit `public/*.js`: Vercel serves `public/`
from the repository.
