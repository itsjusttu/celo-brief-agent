// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {RecurraBilling, IERC20} from "../src/RecurraBilling.sol";

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transferFrom(address f, address t, uint256 a) external returns (bool) {
        require(allowance[f][msg.sender] >= a, "allowance");
        require(balanceOf[f] >= a, "balance");
        allowance[f][msg.sender] -= a;
        balanceOf[f] -= a;
        balanceOf[t] += a;
        return true;
    }
}

/// Stands in for an Altana account: runs a call "under" a key, like a session batch does.
contract MockAccount {
    bytes32 internal _ctx;

    function getContextKeyHash() external view returns (bytes32) {
        return _ctx;
    }

    function run(bytes32 keyHash, address target, bytes calldata data) external returns (bytes memory) {
        _ctx = keyHash;
        (bool ok, bytes memory ret) = target.call(data);
        _ctx = bytes32(0);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        return ret;
    }
}

contract RecurraBillingTest is Test {
    RecurraBilling billing;
    MockToken usdt;
    MockAccount wallet;
    address merchant = makeAddr("merchant");
    address payout = makeAddr("payout");
    bytes32 constant KEY = keccak256("session");
    uint96 constant PRICE = 1e6;

    uint256 constant NOV_30_2026 = 1795996800; // Monday
    uint256 constant DEC_01_2026 = 1796083200;
    uint256 constant DEC_07_2026 = 1796601600; // Monday
    uint256 constant JAN_01_2027 = 1798761600;

    function setUp() public {
        usdt = new MockToken();
        billing = new RecurraBilling(IERC20(address(usdt)));
        wallet = new MockAccount();
        usdt.mint(address(wallet), 100e6);
        vm.prank(address(wallet));
        usdt.approve(address(billing), type(uint256).max);
    }

    function _plan(RecurraBilling.Period p) internal returns (uint256) {
        vm.prank(merchant);
        return billing.createPlan(payout, PRICE, p, "Alpha", "Weekly alpha notes");
    }

    function _subscribe(uint256 planId, uint32 periods) internal returns (uint256 subId) {
        vm.prank(address(wallet));
        subId = billing.subscribe(planId, periods, KEY);
    }

    function _pay(bytes32 key, uint256 subId) internal {
        wallet.run(key, address(billing), abi.encodeCall(RecurraBilling.pay, (subId)));
    }

    // ------------------------------------------------------------ calendar math

    function test_periodIndex_knownDates() public view {
        assertEq(billing.periodIndex(RecurraBilling.Period.Week, NOV_30_2026), 2970);
        assertEq(billing.periodIndex(RecurraBilling.Period.Week, DEC_07_2026 - 1), 2970); // Sun 23:59:59
        assertEq(billing.periodIndex(RecurraBilling.Period.Week, DEC_07_2026), 2971);
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, NOV_30_2026), 24322);
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, DEC_01_2026), 24323);
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, JAN_01_2027), 24324);
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, 1709208000), 24289); // 2024-02-29 (leap)
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, 1709251200), 24290); // 2024-03-01
        assertEq(billing.periodIndex(RecurraBilling.Period.Month, 4107542400), 25202); // 2100-03-01 (no leap)
    }

    function test_periodStart_knownDates() public view {
        assertEq(billing.periodStart(RecurraBilling.Period.Week, 2971), DEC_07_2026);
        assertEq(billing.periodStart(RecurraBilling.Period.Month, 24323), DEC_01_2026);
        assertEq(billing.periodStart(RecurraBilling.Period.Month, 24324), JAN_01_2027);
        assertEq(billing.periodStart(RecurraBilling.Period.Month, 24290), 1709251200);
        assertEq(billing.periodStart(RecurraBilling.Period.Month, 25202), 4107542400);
    }

    /// Every timestamp falls in exactly the period that starts at or before it and ends after it.
    function testFuzz_periodBounds(uint256 t, bool monthly) public view {
        t = bound(t, 946684800, 4102444800); // 2000-01-01 .. 2100-01-01
        RecurraBilling.Period p = monthly ? RecurraBilling.Period.Month : RecurraBilling.Period.Week;
        uint32 i = billing.periodIndex(p, t);
        uint256 start = billing.periodStart(p, i);
        uint256 next = billing.periodStart(p, i + 1);
        assertLe(start, t);
        assertGt(next, t);
        assertEq(billing.periodIndex(p, start), i);
        assertEq(billing.periodIndex(p, start - 1), i - 1);
        if (!monthly) assertEq((start / 86400 + 3) % 7, 0); // weeks start on Monday
        else assertEq(next - start >= 28 days && next - start <= 31 days, true);
    }

    // ------------------------------------------------------------------- plans

    function test_createPlan_rejectsBadInput() public {
        vm.expectRevert(RecurraBilling.InvalidPlan.selector);
        billing.createPlan(address(0), PRICE, RecurraBilling.Period.Month, "A", "");
        vm.expectRevert(RecurraBilling.InvalidPlan.selector);
        billing.createPlan(payout, 0, RecurraBilling.Period.Month, "A", "");
        vm.expectRevert(RecurraBilling.InvalidPlan.selector);
        billing.createPlan(payout, PRICE, RecurraBilling.Period.Month, "", "");
        vm.expectRevert(RecurraBilling.InvalidPlan.selector);
        billing.createPlan(payout, PRICE, RecurraBilling.Period.Month, string(new bytes(65)), "");
    }

    function test_updatePlan_onlyOwner_andPriceIsFixed() public {
        uint256 id = _plan(RecurraBilling.Period.Month);
        vm.expectRevert(RecurraBilling.NotPlanOwner.selector);
        billing.updatePlan(id, "Hijack", "", true);
        vm.prank(merchant);
        billing.updatePlan(id, "Alpha v2", "new", true);
        RecurraBilling.Plan memory p = billing.getPlan(id);
        assertEq(p.name, "Alpha v2");
        assertEq(p.price, PRICE);
        assertEq(p.payout, payout);
    }

    // ------------------------------------------------------------ subscriptions

    function test_subscribe_chargesCurrentPeriodOnce() public {
        vm.warp(NOV_30_2026 + 3600);
        uint256 id = _plan(RecurraBilling.Period.Month);
        uint256 subId = _subscribe(id, 3);
        assertEq(usdt.balanceOf(payout), PRICE);
        RecurraBilling.Subscription memory s = billing.getSubscription(subId);
        assertEq(s.lastPaid, 24322);
        assertEq(s.lastPeriod, 24324);
        assertEq(billing.isDue(subId), false);
        vm.expectRevert(RecurraBilling.AlreadyPaid.selector);
        _pay(KEY, subId);
    }

    function test_pay_nextPeriods_thenEnds() public {
        vm.warp(NOV_30_2026 + 3600);
        uint256 subId = _subscribe(_plan(RecurraBilling.Period.Month), 3);
        vm.warp(DEC_01_2026 + 3600);
        assertEq(billing.isDue(subId), true);
        _pay(KEY, subId);
        vm.warp(JAN_01_2027 + 3600);
        _pay(KEY, subId);
        assertEq(usdt.balanceOf(payout), 3 * PRICE);
        vm.warp(JAN_01_2027 + 40 days);
        assertEq(billing.isDue(subId), false);
        vm.expectRevert(RecurraBilling.SubscriptionEnded.selector);
        _pay(KEY, subId);
    }

    function test_pay_missedPeriodsAreNeverChargedLater() public {
        vm.warp(NOV_30_2026 + 3600);
        uint256 subId = _subscribe(_plan(RecurraBilling.Period.Week), 10);
        vm.warp(NOV_30_2026 + 4 weeks); // three weeks skipped
        _pay(KEY, subId);
        assertEq(usdt.balanceOf(payout), 2 * PRICE);
        vm.expectRevert(RecurraBilling.AlreadyPaid.selector);
        _pay(KEY, subId);
    }

    function test_pay_requiresTheRecordedSessionKey() public {
        vm.warp(NOV_30_2026);
        uint256 subId = _subscribe(_plan(RecurraBilling.Period.Week), 4);
        vm.warp(DEC_07_2026);
        vm.expectRevert(RecurraBilling.WrongSessionKey.selector);
        _pay(keccak256("other session"), subId);
        vm.expectRevert(RecurraBilling.WrongSessionKey.selector);
        _pay(bytes32(0), subId); // the wallet's own admin path cannot pay it either
        _pay(KEY, subId);
    }

    function test_pay_onlyBySubscriberWallet() public {
        vm.warp(NOV_30_2026);
        uint256 subId = _subscribe(_plan(RecurraBilling.Period.Week), 4);
        vm.warp(DEC_07_2026);
        MockAccount other = new MockAccount();
        vm.expectRevert(RecurraBilling.NotSubscriber.selector);
        other.run(KEY, address(billing), abi.encodeCall(RecurraBilling.pay, (subId)));
    }

    function test_cancel_andInactivePlan_stopCharges() public {
        vm.warp(NOV_30_2026);
        uint256 planId = _plan(RecurraBilling.Period.Week);
        uint256 a = _subscribe(planId, 4);
        uint256 b = _subscribe(planId, 4);
        vm.prank(address(wallet));
        billing.cancel(a);
        vm.warp(DEC_07_2026);
        vm.expectRevert(RecurraBilling.SubscriptionCancelled.selector);
        _pay(KEY, a);
        vm.prank(merchant);
        billing.updatePlan(planId, "Alpha", "", false);
        vm.expectRevert(RecurraBilling.PlanInactive.selector);
        _pay(KEY, b);
        vm.prank(address(wallet));
        vm.expectRevert(RecurraBilling.PlanInactive.selector);
        billing.subscribe(planId, 1, KEY);
    }

    function test_subscribe_rejectsBadInput() public {
        uint256 planId = _plan(RecurraBilling.Period.Week);
        vm.startPrank(address(wallet));
        vm.expectRevert(RecurraBilling.InvalidSubscription.selector);
        billing.subscribe(planId, 0, KEY);
        vm.expectRevert(RecurraBilling.InvalidSubscription.selector);
        billing.subscribe(planId, 121, KEY);
        vm.expectRevert(RecurraBilling.InvalidSubscription.selector);
        billing.subscribe(planId, 1, bytes32(0));
        vm.expectRevert(RecurraBilling.UnknownPlan.selector);
        billing.subscribe(99, 1, KEY);
        vm.stopPrank();
    }

    function test_cancel_onlySubscriber() public {
        uint256 subId = _subscribe(_plan(RecurraBilling.Period.Week), 2);
        vm.expectRevert(RecurraBilling.NotSubscriber.selector);
        billing.cancel(subId);
    }
}
