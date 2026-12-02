# RecurraBilling: security model, assumptions, known limits

`contracts/src/RecurraBilling.sol` lets a subscriber's own Altana wallet pay a merchant in USDT
once per calendar week or month, for an agreed number of periods, with charges after the first
one sent by Recurra's agent under a session key the subscriber granted.

| | |
|---|---|
| Deployed (v2, live) | `0xb8F00170432a7C268e9f84AFbaC9c48025327822` on Celo mainnet (Sourcify match), deploy tx `0xaa33e58e34bac7886905022e6e2361c4aba567721f458e580e52496ee1c002c9` |
| Superseded (v1) | `0xDb3Af71bF8Ab1b3d49B6f30cAEa769653f3C4008`, source = commit `ffb36be`; never had subscriptions. v2 adds `startNow`, a token-code check, payout checks and the account check in `subscribe` |
| Token | USDT on Celo `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (immutable) |
| Owner / admin / upgrade | none |
| Funds held | none: every charge is `transferFrom(subscriber, payout, price)` |

## 1. What each party can do

| Function | Who can call | Effect |
|---|---|---|
| `createPlan(payout, price, period, name, description)` | anyone | new plan owned by the caller; `price`, `payout` and `period` can never change |
| `updatePlan(id, name, description, active)` | plan owner | edit text; open/pause the plan (pausing blocks sign-ups **and** charges) |
| `subscribe(planId, periods, keyHash, startNow)` | the subscriber's wallet (its passkey admin) | records `keyHash` as the only session key that may pay; `startNow` charges the current period now, otherwise the first period is the next one |
| `pay(subId)` | the subscriber's wallet **while running under `keyHash`** | charges the current period once, at the plan price, to the plan payout |
| `cancel(subId)` | the subscriber's wallet | stops all future charges |
| views | anyone | `getPlan`, `getSubscription`, `isDue`, `periodIndex`, `periodStart`, counts |

Nobody else (not Recurra's server, not the merchant, not another key of the same wallet) can
make `pay` succeed.

## 2. How a charge is bounded

A charge happens only if **all** of these hold, each enforced on chain:

1. **RecurraBilling**: `msg.sender` is the subscriber; `getContextKeyHash()` of the subscriber's
   account equals the recorded `keyHash`; the subscription is not cancelled; the plan is open; the
   current calendar period is later than the last charged one and not after the agreed last
   period. The amount is the plan's fixed price; the recipient is the plan's fixed payout.
2. **Altana account (IthacaAccount)**: the session key exists, is not revoked or expired, may
   call `RecurraBilling.pay` (its only allowlisted call), and the batch's USDT outflow
   (`max(amounts in calldata, balance decrease)`, so a `transferFrom` pull counts) stays within
   the key's cap for the current period (`price` per week or month). Approvals made under the
   session are reset after the batch.
3. **The subscriber's allowance** to RecurraBilling (set by the passkey at checkout to
   `price × periods` on top of any existing allowance).

Consequences, each covered by tests (section 5):

- at most one charge per subscription per calendar period;
- at most `periods` charges, i.e. at most `price × periods` per subscription;
- a missed period is never charged later;
- revoking the session key ends the subscription; an expired key cannot charge;
- a session key of another subscription (even of the same wallet) cannot charge this one;
- the contract never holds USDT; every charge reaches the plan payout.

## 3. Calendar

Periods are UTC calendar periods, identical to the ones Altana's spend caps reset on:

- week `i` starts Monday 00:00 UTC (`(day + 3) / 7`, 1970-01-01 was a Thursday);
- month index = `year × 12 + (month − 1)`, computed with Howard Hinnant's civil-from-days
  algorithm (Gregorian leap rule: 2000 and 2028 are leap years, 2100 is not).

`testFuzz_fork_periodsMatchAltanaSpendPeriods` compares `periodStart(periodIndex(t))` with the
real account's `startOfSpendPeriod(t, Week|Month)` for random `t` between the years 2000 and 2200 on a Celo mainnet
fork; unit tests compare month indices with an independent year/month walk and check 28/29/30/31-day
months, Sunday→Monday and Jan 31→Feb 1→Feb 29→Mar 1 transitions.

Calendar billing means a sign-up late in a period would pay a full period and pay again at the
next boundary. `subscribe(..., startNow = false)` avoids it: nothing is charged until the next
period starts.

## 4. Assumptions

1. **The subscriber's wallet is an Altana (IthacaAccount) smart account.** `pay` relies on
   `getContextKeyHash()` returning the key that is executing. `subscribe` refuses callers that
   have no code or no such function. A wallet that implements `getContextKeyHash` dishonestly can
   only mis-charge itself.
2. **The Altana account enforces keys, expiry, allowlist and spend caps** as in the verified
   implementation `0x4B5d20CD8a3927B500540d9BcCDDc27385c9fA79` (behind EIP-7702 proxy
   `0xc0F16888F4198F53892c53AF859f673e23f26fA3`). An account upgrade by its owner could change this.
3. **USDT behaves as deployed today** (`TetherTokenCeloExtension`, upgradeable): returns `true`,
   no transfer fee, no hooks. `_charge` accepts `true` or empty return data and reverts otherwise.
4. **Relay fees are paid in CELO** by the agent's `execute`, under a separate small CELO cap. A fee
   paid in USDT would be counted against the USDT cap and make the charge fail.
5. **Block timestamps** are the Celo sequencer's; a boundary can be crossed a few seconds early or
   late. Period indices make this harmless for double charging.

## 5. Tests

`npm run test:contracts` runs the unit and invariant tests offline. `npm run test:fork` runs the fork suite (needs network, no keys).

| Suite | What it shows |
|---|---|
| `RecurraBilling.t.sol` (22) | access control, input checks, schedule (charge now / next period, ends after N), wrong key, missed periods, cancel / pause, v2 hardening, events; fuzz: calendar vs Gregorian reference, period bounds, wrong keys, random attempt schedules never overcharge |
| `RecurraBilling.invariant.t.sol` | handler with interleaved subscribe / pay (right and wrong keys) / cancel / revoke / pause / time; invariants: ≤ `price × periods` per subscription, ≤ 1 charge per period, only the recorded usable key charges, nothing after cancel or on a paused plan, contract holds nothing, payouts receive exactly what was charged; a deterministic 3000-step campaign checks the mix really charges (≈100 successful charges) |
| `RecurraBilling.fork.t.sol` (14) | Celo mainnet fork, real IthacaAccount via EIP-7702 and real USDT; the session signs `execute` itself: pays next week, same week twice reverts, **Altana cap blocks an over-cap pull** (`ExceededSpendLimit`), another session of the same wallet cannot pay, revoked / expired keys cannot pay, session cannot call `USDT.transfer`, ends after N, Sunday→Monday, month ends and leap day under a real Month cap, start-next-period, random schedules; calendar fuzz against the account's own `startOfSpendPeriod` |

## 6. Known limitations / planned fixes

- **Token trust.** Tether can block an address (including RecurraBilling itself, which would stop
  every charge), destroy a blocked address's funds, or upgrade USDT (e.g. add a transfer fee,
  after which `Charged.amount` would overstate what the payout received). Not fixable here.
- **Plan text is not trusted.** Names are not unique and the owner can edit name and description
  after people subscribe; only price, payout and period are fixed. Apps must show the payout
  address (and owner) next to a plan.
- **Merchant pause.** A paused plan is not charged; when it re-opens, charging resumes from the
  current period (paused periods are skipped, never back-charged). Subscribers can cancel any time.
- **Allowance is per wallet.** It is shared by a wallet's subscriptions and stays after a
  subscription is cancelled or ends. It cannot be used outside `pay`'s bounds, but apps should
  offer to lower it when a subscriber cancels everything.
- **Re-authorizing a revoked key** (an admin action of the subscriber's own passkey) would make it
  usable again for its subscription.
- **Revocation is not a RecurraBilling event.** It is the account's `Revoked(keyHash)`; indexers
  must watch it (or call `accountHasKey`) to show a subscription as cancelled. "Ended" is derived
  from `lastPeriod`.
- **Altana-side, outside this contract:** the SDK grants sessions an extra permission on Altana's
  Orchestrator, and `grantSession` / `revokeSession` transactions carry no ERC-8021 tag (both
  reported to Altana by other builders).
- **Permissionless plans.** Anyone can create plans cheaply; off-chain readers should index the
  `PlanCreated` / `PlanUpdated` events instead of reading every plan.

Found in an AI review on 2026-12-02 (Pashov solidity-auditor, Trail of Bits token checklist). None
of them lets anyone take a subscriber's funds, so v2 stays deployed:

- **Missed periods are lost.** Only the subscription's session key can pay a renewal. If the
  agent is down, the relay fails or the wallet has no CELO for the fee for a whole period, that
  period is never charged. This is the "never back-charged" rule, seen from the merchant's side.
- **The schedule is fixed when `subscribe` is mined.** `first` and `last` come from
  `block.timestamp`, while the checkout sets the key's expiry earlier, from the browser clock, with
  one day of slack. A `subscribe` mined in a later period (for example a retry that reuses a saved
  key) leaves its last periods with no key that can pay them. **Planned fix, after 2026-12-07:** the
  app sizes the key for the period `subscribe` would record if mined within 15 minutes, and replaces a
  saved key that no longer covers it. It is written and tested (branch `fee-cap-after-dec7`) and goes
  live after the 2026-12-07 charges, together with the fee cap below.
- **`subscribe` does not check `keyHash`.** Any non-zero value is accepted. The app makes a new key
  for every subscription; another client could bind two subscriptions to one key (its cap then lets
  only one of them be charged per period) or to a key the wallet does not hold (never renews).
- **The account check is minimal.** `_requireAccount` accepts any contract that returns 32 bytes
  from `getContextKeyHash()`. A wallet that is not an Altana account can subscribe and pay the
  first period, and then is never charged again. Only that subscriber is affected.
- **Free subscription records.** With "start next period" nothing is charged at sign-up, so any
  account contract can create `Subscribed` events for an open plan for the cost of gas. Subscriber
  counts built from events (such as the totals on recurra.pro) can go up; charges and amounts
  cannot.
- **`lastPaid` at sign-up.** With "start next period", `lastPaid` is the current period although
  nothing was charged. Read `Charged` events, or `Subscribed.firstPeriod`, for what was paid.
- **`periodStart` range.** It is correct from January 1970 on. Month indexes below 23640 revert and
  week 0 returns 0 instead of 1969-12-29. Only views use it; `pay` and `subscribe` use
  `periodIndex`.
- **Fee cap (app side).** The app grants each session the SDK's relay fee cap of 1 CELO per day for
  the key's whole life, more than one charge per period needs (one charge cost 0.096 CELO on
  2026-11-30). Whoever holds the key (Recurra's server) could make the wallet spend more CELO on
  relay fees than its charges need. **Planned fix, after 2026-12-07:** 0.5 CELO per billing period
  for new subscriptions. It stays 1 CELO per day until then because that setting is the one proven
  on mainnet, and a subscription made this week has its first charge by session key on 2026-12-07.
  Existing keys keep their cap.
- **Two checkouts at the same time.** The app sets the allowance to what it reads plus
  price × periods. Two sign-ups from one wallet that both read before either lands leave less
  allowance than both need; the later charges then fail with "the approved amount is used up",
  which the app shows.

## 7. Events (enough to rebuild history)

| Event | Fields |
|---|---|
| `PlanCreated` | `planId`↑, `owner`↑, `payout`↑, `price`, `period`, `name` |
| `PlanUpdated` | `planId`↑, `name`, `description`, `active` (also emitted at creation) |
| `Subscribed` | `subId`↑, `planId`↑, `subscriber`↑, `keyHash`, `firstPeriod`, `lastPeriod` |
| `Charged` | `subId`↑, `planId`↑, `subscriber`↑, `payout`, `period`, `amount` |
| `Cancelled` | `subId`↑, `subscriber`↑ |

↑ = indexed. Per subscription, `Subscribed` + all `Charged` give the full payment schedule and
history; per merchant, `PlanCreated` (by `owner` or `payout`) + `Charged` (by `planId`) give
revenue.
