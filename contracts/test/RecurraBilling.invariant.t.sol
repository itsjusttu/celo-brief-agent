// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {RecurraBilling, IERC20} from "../src/RecurraBilling.sol";
import {MockToken} from "./RecurraBilling.t.sol";

/// Models what matters of an Altana account here: keys that can be revoked or expire, and the
/// executing key exposed through getContextKeyHash while a call runs under it.
/// (The real account is exercised in RecurraBilling.fork.t.sol.)
contract ModelAccount {
    mapping(bytes32 => uint256) public expiry; // 0 = not a key
    mapping(bytes32 => bool) public revoked;
    bytes32 internal _ctx;

    function addKey(bytes32 k, uint256 exp) external {
        expiry[k] = exp;
        revoked[k] = false;
    }

    function revoke(bytes32 k) external {
        revoked[k] = true;
    }

    function usable(bytes32 k) public view returns (bool) {
        return expiry[k] != 0 && !revoked[k] && block.timestamp <= expiry[k];
    }

    function getContextKeyHash() external view returns (bytes32) {
        return _ctx;
    }

    /// Run `data` on `target` as this account, under key `k` (bytes32(0) = the admin itself).
    function run(bytes32 k, address target, bytes calldata data) external {
        if (k != bytes32(0)) require(usable(k), "Unauthorized");
        _ctx = k;
        (bool ok, bytes memory ret) = target.call(data);
        _ctx = bytes32(0);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }

    function approve(MockToken t, address spender) external {
        t.approve(spender, type(uint256).max);
    }
}

contract Handler is Test {
    RecurraBilling public billing;
    MockToken public usdt;
    ModelAccount[3] public wallets;
    address[4] public payouts;
    uint256 public planCount;

    // ghost state
    uint256 public subCount;
    mapping(uint256 => uint256) public charges; // subId -> number of charges
    mapping(uint256 => uint256) public charged; // subId -> USDT charged
    mapping(uint256 => uint256) public periodsOf; // subId -> agreed periods
    mapping(uint256 => uint256) public priceOf;
    mapping(uint256 => mapping(uint32 => uint256)) public chargesIn; // subId -> period -> charges
    mapping(uint256 => bool) public cancelled;
    uint256 public totalCharged;
    bool public chargedTwiceInAPeriod;
    bool public chargedWithWrongKey;
    bool public chargedWithUnusableKey;
    bool public chargedAfterCancel;
    bool public chargedOutsideSchedule;
    bool public chargedInactivePlan;
    uint256 public payCalls;
    uint256 public paySuccesses;

    constructor() {
        usdt = new MockToken();
        billing = new RecurraBilling(IERC20(address(usdt)));
        for (uint256 i; i < 3; i++) {
            wallets[i] = new ModelAccount();
            usdt.mint(address(wallets[i]), 1e15);
            wallets[i].approve(usdt, address(billing));
        }
        for (uint256 i; i < 4; i++) payouts[i] = address(uint160(0xA000 + i));
        vm.warp(1795996800); // 2026-11-30, a Monday
        for (uint256 i; i < 4; i++) _create(i);
    }

    function _create(uint256 i) internal {
        uint96 price = uint96(100_000 * (i + 1));
        billing.createPlan(payouts[i], price, i % 2 == 0 ? RecurraBilling.Period.Week : RecurraBilling.Period.Month, "P", "");
        planCount++;
    }

    uint256 internal keyNonce;
    mapping(uint256 => bytes32) public keyOf; // subId -> its session key

    /// A fresh session key per subscription, as the checkout grants one.
    function _freshKey(uint256 w) internal returns (bytes32 key) {
        key = keccak256(abi.encode(w, keyNonce++));
        wallets[w].addKey(key, block.timestamp + 400 days);
    }

    // ---------------------------------------------------------------- actions

    function subscribe(uint256 w, uint256 planSeed, uint256 periods, bool startNow, uint256 k) external {
        w %= 3;
        uint256 planId = planSeed % planCount;
        periods = bound(periods, 1, 8);
        k; // kept for a stable call signature
        bytes32 key = _freshKey(w);
        uint256 before = usdt.balanceOf(address(wallets[w]));
        try wallets[w].run(bytes32(0), address(billing), abi.encodeCall(RecurraBilling.subscribe, (planId, uint32(periods), key, startNow))) {
            uint256 subId = subCount++;
            keyOf[subId] = key;
            periodsOf[subId] = periods;
            RecurraBilling.Plan memory p = billing.getPlan(planId);
            priceOf[subId] = p.price;
            uint256 paid = before - usdt.balanceOf(address(wallets[w]));
            if (paid > 0) _record(subId, billing.periodIndex(p.period, block.timestamp), paid, key, true);
        } catch {}
    }

    function pay(uint256 subSeed, uint256 k, bool useRecorded) external {
        if (subCount == 0) return;
        // Mostly the 12 most recent subscriptions (old ones have ended), sometimes any.
        uint256 recent = subCount < 12 ? subCount : 12;
        uint256 subId = subSeed % 4 == 0 ? (subSeed >> 2) % subCount : subCount - 1 - ((subSeed >> 2) % recent);
        RecurraBilling.Subscription memory s = billing.getSubscription(subId);
        ModelAccount w = ModelAccount(s.subscriber);
        // wrong key: the key of another subscription (often another session of the same wallet)
        bytes32 key = useRecorded ? s.keyHash : keyOf[(subId + 1 + (k % subCount)) % subCount];
        uint256 before = usdt.balanceOf(address(w));
        payCalls++;
        try w.run(key, address(billing), abi.encodeCall(RecurraBilling.pay, (subId))) {
            paySuccesses++;
            RecurraBilling.Plan memory p = billing.getPlan(s.planId);
            _record(subId, billing.periodIndex(p.period, block.timestamp), before - usdt.balanceOf(address(w)), key, false);
        } catch {}
    }

    function cancel(uint256 subSeed) external {
        if (subCount == 0) return;
        uint256 subId = subSeed % subCount;
        RecurraBilling.Subscription memory s = billing.getSubscription(subId);
        try ModelAccount(s.subscriber).run(bytes32(0), address(billing), abi.encodeCall(RecurraBilling.cancel, (subId))) {
            cancelled[subId] = true;
        } catch {}
    }

    /// Revokes the session key of one subscription (what Cancel does in the app).
    function revokeKey(uint256 subSeed, uint256) external {
        if (subCount == 0) return;
        uint256 subId = subSeed % subCount;
        ModelAccount(billing.getSubscription(subId).subscriber).revoke(keyOf[subId]);
    }

    /// Pauses a plan one call in four, re-opens it otherwise (pausing half the time would leave
    /// most runs with nothing to charge).
    function setActive(uint256 planSeed, uint8 coin) external {
        bool active = coin % 4 != 0;
        uint256 planId = planSeed % planCount;
        RecurraBilling.Plan memory p = billing.getPlan(planId);
        vm.prank(p.owner);
        billing.updatePlan(planId, p.name, p.description, active);
    }

    function warp(uint256 dt) external {
        // Up to 3 days per step: periods are 1-8 weeks/months, so a run spans many periods
        // without outliving every subscription; month ends are crossed often.
        vm.warp(block.timestamp + bound(dt, 0, 3 days));
    }

    // ----------------------------------------------------------------- ghost

    function _record(uint256 subId, uint32 period, uint256 amount, bytes32 key, bool atSubscribe) internal {
        RecurraBilling.Subscription memory s = billing.getSubscription(subId);
        RecurraBilling.Plan memory p = billing.getPlan(s.planId);
        charges[subId]++;
        charged[subId] += amount;
        totalCharged += amount;
        if (++chargesIn[subId][period] > 1) chargedTwiceInAPeriod = true;
        if (!atSubscribe) {
            if (key != s.keyHash) chargedWithWrongKey = true;
            if (!ModelAccount(s.subscriber).usable(key)) chargedWithUnusableKey = true;
            if (cancelled[subId]) chargedAfterCancel = true;
            if (!p.active) chargedInactivePlan = true;
            // first charged period of a startNow=false subscription is lastPaid at subscribe + 1
            if (period > s.lastPeriod) chargedOutsideSchedule = true;
        }
        if (amount != p.price) chargedOutsideSchedule = true;
    }
}

contract RecurraBillingInvariantTest is StdInvariant, Test {
    Handler h;

    function setUp() public {
        h = new Handler();
        targetContract(address(h));
    }

    function invariant_neverMoreThanPriceTimesPeriods() public view {
        for (uint256 i; i < h.subCount(); i++) {
            assertLe(h.charges(i), h.periodsOf(i), "more charges than periods");
            assertLe(h.charged(i), h.priceOf(i) * h.periodsOf(i), "charged more than price x periods");
        }
    }

    function invariant_atMostOneChargePerPeriod() public view {
        assertFalse(h.chargedTwiceInAPeriod());
    }

    function invariant_onlyTheRecordedUsableKeyCharges() public view {
        assertFalse(h.chargedWithWrongKey(), "a key other than the recorded one charged");
        assertFalse(h.chargedWithUnusableKey(), "a revoked/expired key charged");
    }

    function invariant_noChargeAfterCancelOrOnPausedPlan() public view {
        assertFalse(h.chargedAfterCancel());
        assertFalse(h.chargedInactivePlan());
        assertFalse(h.chargedOutsideSchedule());
    }

    function invariant_contractNeverHoldsFunds() public view {
        assertEq(h.usdt().balanceOf(address(h.billing())), 0);
    }

    function invariant_everyChargeReachesTheRightPayout() public view {
        uint256 sum;
        for (uint256 i; i < 4; i++) sum += h.usdt().balanceOf(h.payouts(i));
        assertEq(sum, h.totalCharged());
    }

    /// The handler's paths really charge (so the invariants are not vacuously true), and the
    /// refusals it relies on really refuse.
    /// Moves the handler's clock by whole days (its warp action is capped at 3 days a step).
    function _advance(uint256 d) internal {
        while (d > 0) {
            uint256 step = d > 3 ? 3 : d;
            h.warp(step * 1 days);
            d -= step;
        }
    }

    function test_handler_chargesAndRefuses() public {
        // subSeed = i * 4 makes the handler pick subscription i
        h.subscribe(0, 0, 4, true, 0); // sub 0: weekly plan 0 on wallet 0, charged now
        h.subscribe(0, 2, 4, true, 0); // sub 1: weekly plan 2 on the same wallet, its own key
        assertEq(h.charges(0), 1);
        h.pay(0, 0, true); // same week
        assertEq(h.charges(0), 1);
        _advance(7);
        h.pay(0, 0, false); // sub 1's key (another session of the same wallet)
        assertEq(h.charges(0), 1);
        h.pay(0, 0, true); // recorded key, next week
        assertEq(h.charges(0), 2);
        h.revokeKey(0, 0); // revoke sub 0's key
        _advance(7);
        h.pay(0, 0, true); // revoked
        assertEq(h.charges(0), 2);
        h.pay(4, 0, true); // sub 1 is unaffected by sub 0's revoke
        assertEq(h.charges(1), 2);
        h.subscribe(1, 1, 2, false, 0); // sub 2: monthly plan 1, starts next month
        assertEq(h.charges(2), 0);
        _advance(40);
        h.pay(8, 0, true);
        assertEq(h.charges(2), 1);
        h.cancel(2);
        _advance(40);
        h.pay(8, 0, true); // cancelled
        assertEq(h.charges(2), 1);
        assertEq(h.paySuccesses(), 3);
    }

    /// A long deterministic campaign through the same handler: shows how much real charging the
    /// random action mix produces, and that the invariants still hold at the end of it.
    function test_campaign_coverage() public {
        uint256 seed = 42;
        for (uint256 i; i < 3000; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            uint256 a = seed % 7;
            uint256 x = seed >> 8;
            if (a == 0) h.subscribe(x, x >> 8, x >> 16, (x >> 24) % 2 == 0, x >> 32);
            else if (a == 1 || a == 2) h.pay(x, x >> 8, (x >> 16) % 4 != 0);
            else if (a == 3) h.warp(x);
            else if (a == 4) h.cancel(x);
            else if (a == 5) h.revokeKey(x, x >> 8);
            else h.setActive(x, uint8(x >> 8));
        }
        console2.log("subscriptions", h.subCount());
        console2.log("pay attempts", h.payCalls());
        console2.log("successful pays", h.paySuccesses());
        assertGt(h.paySuccesses(), 20, "campaign barely charges: invariants would be weak");
        invariant_neverMoreThanPriceTimesPeriods();
        invariant_atMostOneChargePerPeriod();
        invariant_onlyTheRecordedUsableKeyCharges();
        invariant_noChargeAfterCancelOrOnPausedPlan();
        invariant_contractNeverHoldsFunds();
        invariant_everyChargeReachesTheRightPayout();
    }
}
