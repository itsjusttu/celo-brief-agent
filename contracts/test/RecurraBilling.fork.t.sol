// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {RecurraBilling, IERC20} from "../src/RecurraBilling.sol";

/// The parts of Altana's account (IthacaAccount, Celo impl 0x4B5d20CD…fA79) these tests use.
interface IIthacaAccount {
    struct Key {
        uint40 expiry;
        uint8 keyType; // 2 = Secp256k1
        bool isSuperAdmin;
        bytes publicKey;
    }

    struct Call {
        address to;
        uint256 value;
        bytes data;
    }

    function authorize(Key memory key) external returns (bytes32);
    function revoke(bytes32 keyHash) external;
    function setCanExecute(bytes32 keyHash, address target, bytes4 fnSel, bool can) external;
    function setSpendLimit(bytes32 keyHash, address token, uint8 period, uint256 limit) external;
    function computeDigest(Call[] calldata calls, uint256 nonce) external view returns (bytes32);
    function execute(bytes32 mode, bytes calldata executionData) external payable;
    function hash(Key memory key) external pure returns (bytes32);
    function getNonce(uint192 seqKey) external view returns (uint256);
}

interface IUSDT {
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// Runs against Celo mainnet state: the real USDT and the real Altana account code.
///   forge test --match-contract RecurraBillingForkTest --fork-url https://forno.celo.org
contract RecurraBillingForkTest is Test {
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    /// The EIP-7702 delegate of Altana wallets on Celo (EIP7702Proxy -> IthacaAccount).
    address constant ALTANA_DELEGATE = 0xc0F16888F4198F53892c53AF859f673e23f26fA3;
    bytes32 constant MODE_WITH_OPDATA = bytes32(uint256(0x01000000000078210001) << (22 * 8));
    uint8 constant WEEK = 3; // IthacaAccount SpendPeriod.Week
    uint8 constant MONTH = 4; // IthacaAccount SpendPeriod.Month

    RecurraBilling billing;
    uint256 walletPk = 0xA11CE;
    address wallet; // the subscriber's Altana wallet (an EOA delegated to the Altana account)
    address payout = makeAddr("payout");
    uint256 planId;

    uint256 sessionPk = 0x5E5510;
    bytes32 sessionHash;

    uint96 constant PRICE = 250_000; // 0.25 USDT / week

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("celo"));
        require(ALTANA_DELEGATE.code.length > 0, "delegate missing on fork");
        billing = new RecurraBilling(IERC20(USDT));
        planId = billing.createPlan(payout, PRICE, RecurraBilling.Period.Week, "Alpha Weekly", "");

        wallet = vm.addr(walletPk);
        vm.signAndAttachDelegation(ALTANA_DELEGATE, walletPk);
        vm.deal(wallet, 1 ether);
        deal(USDT, wallet, 10e6);
        sessionHash = _grant(sessionPk, PRICE, WEEK);
    }

    // --------------------------------------------------------------- helpers

    /// What grantSession sets up: the key, the one call it may make, its spend cap.
    function _grant(uint256 pk, uint256 cap, uint8 period) internal returns (bytes32 keyHash) {
        IIthacaAccount.Key memory k = IIthacaAccount.Key({
            expiry: uint40(block.timestamp + 70 days),
            keyType: 2,
            isSuperAdmin: false,
            publicKey: abi.encode(vm.addr(pk))
        });
        vm.startPrank(wallet); // admin calls are onlyThis
        keyHash = IIthacaAccount(wallet).authorize(k);
        IIthacaAccount(wallet).setCanExecute(keyHash, address(billing), RecurraBilling.pay.selector, true);
        IIthacaAccount(wallet).setSpendLimit(keyHash, USDT, period, cap);
        vm.stopPrank();
    }

    /// What the checkout's passkey transaction does: approve, then subscribe (charges period 1).
    function _subscribe(uint32 periods, bytes32 keyHash) internal returns (uint256 subId) {
        vm.startPrank(wallet);
        IUSDT(USDT).approve(address(billing), uint256(PRICE) * periods);
        subId = billing.subscribe(planId, periods, keyHash);
        vm.stopPrank();
    }

    /// executionData for a one-call batch signed by a session key. Built first, so that a
    /// following vm.expectRevert targets the account's `execute` and not these view calls.
    function _signed(uint256 pk, bytes32 keyHash, address to, bytes memory data) internal view returns (bytes memory) {
        IIthacaAccount.Call[] memory calls = new IIthacaAccount.Call[](1);
        calls[0] = IIthacaAccount.Call(to, 0, data);
        uint256 nonce = IIthacaAccount(wallet).getNonce(0);
        bytes32 digest = IIthacaAccount(wallet).computeDigest(calls, nonce);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        bytes memory wrapped = abi.encodePacked(r, s, v, keyHash, uint8(0));
        return abi.encode(calls, abi.encodePacked(nonce, wrapped));
    }

    /// The account validates the session's signature and runs the batch under its guards.
    function _exec(bytes memory executionData) internal {
        IIthacaAccount(wallet).execute(MODE_WITH_OPDATA, executionData);
    }

    function _signedPay(uint256 pk, bytes32 keyHash, uint256 subId) internal view returns (bytes memory) {
        return _signed(pk, keyHash, address(billing), abi.encodeCall(RecurraBilling.pay, (subId)));
    }

    function _pay(uint256 pk, bytes32 keyHash, uint256 subId) internal {
        _exec(_signedPay(pk, keyHash, subId));
    }

    function _payReverts(uint256 pk, bytes32 keyHash, uint256 subId, bytes memory err) internal {
        bytes memory data = _signedPay(pk, keyHash, subId);
        if (err.length == 0) vm.expectRevert();
        else vm.expectRevert(err);
        _exec(data);
    }

    function _nextWeek() internal {
        uint32 i = billing.periodIndex(RecurraBilling.Period.Week, block.timestamp);
        vm.warp(billing.periodStart(RecurraBilling.Period.Week, i + 1) + 3600);
    }

    // ----------------------------------------------------------------- tests

    function test_fork_walletRunsAltanaAccountCode() public view {
        assertEq(wallet.code, abi.encodePacked(hex"ef0100", ALTANA_DELEGATE));
        assertEq(IIthacaAccount(wallet).hash(
            IIthacaAccount.Key(0, 2, false, abi.encode(vm.addr(sessionPk)))
        ), sessionHash);
    }

    function test_fork_subscribeThenSessionPaysNextWeek() public {
        uint256 subId = _subscribe(4, sessionHash);
        assertEq(IUSDT(USDT).balanceOf(payout), PRICE);
        _nextWeek();
        _pay(sessionPk, sessionHash, subId);
        assertEq(IUSDT(USDT).balanceOf(payout), 2 * PRICE);
    }

    function test_fork_sameWeekTwice_reverts() public {
        uint256 subId = _subscribe(4, sessionHash);
        _nextWeek();
        _pay(sessionPk, sessionHash, subId);
        _payReverts(sessionPk, sessionHash, subId, abi.encodeWithSelector(RecurraBilling.AlreadyPaid.selector));
        assertEq(IUSDT(USDT).balanceOf(payout), 2 * PRICE);
    }

    /// The account's own cap holds even if a plan asked for more than the user granted.
    function test_fork_altanaSpendCapBlocksOverCap() public {
        uint256 lowPk = uint256(keccak256("recurra low-cap session"));
        bytes32 low = _grant(lowPk, PRICE - 1, WEEK);
        uint256 subId = _subscribe(4, low);
        _nextWeek();
        _payReverts(lowPk, low, subId, abi.encodeWithSignature("ExceededSpendLimit(address)", USDT));
    }

    /// Another session of the same wallet cannot pay this subscription.
    function test_fork_otherSessionOfSameWallet_cannotPay() public {
        uint256 otherPk = 0x0123;
        bytes32 other = _grant(otherPk, PRICE, WEEK);
        uint256 subId = _subscribe(4, sessionHash);
        _nextWeek();
        _payReverts(otherPk, other, subId, abi.encodeWithSelector(RecurraBilling.WrongSessionKey.selector));
    }

    /// Revoking the session key ends the subscription: no charge goes through any more.
    function test_fork_revokedSession_cannotPay() public {
        uint256 subId = _subscribe(4, sessionHash);
        vm.prank(wallet);
        IIthacaAccount(wallet).revoke(sessionHash);
        _nextWeek();
        _payReverts(sessionPk, sessionHash, subId, "");
        assertEq(IUSDT(USDT).balanceOf(payout), PRICE);
    }

    /// The session cannot move USDT anywhere else: transfer is not on its allowlist.
    function test_fork_sessionCannotTransferDirectly() public {
        _subscribe(4, sessionHash);
        bytes memory data = abi.encodeCall(IUSDT.transfer, (makeAddr("thief"), 1));
        bytes memory exec = _signed(sessionPk, sessionHash, USDT, data);
        vm.expectRevert(
            abi.encodeWithSignature("UnauthorizedCall(bytes32,address,bytes)", sessionHash, USDT, data)
        );
        _exec(exec);
    }

    /// An expired session key is refused by the account.
    function test_fork_expiredSession_cannotPay() public {
        uint256 subId = _subscribe(20, sessionHash);
        vm.warp(block.timestamp + 71 days);
        _payReverts(sessionPk, sessionHash, subId, abi.encodeWithSignature("Unauthorized()"));
    }

    /// Only the agreed number of periods: after the last one, nothing more can be charged.
    function test_fork_endsAfterAgreedPeriods() public {
        uint256 subId = _subscribe(2, sessionHash);
        _nextWeek();
        _pay(sessionPk, sessionHash, subId);
        _nextWeek();
        _payReverts(sessionPk, sessionHash, subId, abi.encodeWithSelector(RecurraBilling.SubscriptionEnded.selector));
        assertEq(IUSDT(USDT).balanceOf(payout), 2 * PRICE);
    }
}
