// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The one view Recurra needs from an Altana (Ithaca) account: the key that is
/// executing the current call. Inside a session's batch it is that session's keyHash.
interface IContextKeyHash {
    function getContextKeyHash() external view returns (bytes32);
}

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title RecurraBilling
/// @notice Recurring USDT payments on Celo, pulled by a subscriber's own Altana wallet.
///
/// Who can move money, and how much:
/// - A plan's price and payout are fixed at creation. Editing a plan changes its name,
///   description and whether it is open; a new price is a new plan.
/// - `subscribe` is sent by the subscriber's wallet (passkey admin). It records the session
///   key allowed to pay for this subscription and the last period it covers. With
///   `startNow` it charges the current period at once; without, the first charge is the next
///   period's (so signing up late in a period never costs two periods within hours).
/// - `pay` charges the current period only, once, at the plan's price, to the plan's payout,
///   and only when the subscriber's wallet runs it under the recorded session key. Missed
///   periods are never charged later. Revoking that session key therefore ends the
///   subscription on chain: no other key of the wallet can pay it.
/// - The contract never holds funds and has no owner, no upgrade path and no admin.
///
/// Periods are calendar periods in UTC, the same ones Altana spend caps use: a week starts
/// on Monday 00:00 UTC, a month on the 1st 00:00 UTC. With a session spend cap of exactly
/// `price` per period, the account and this contract agree on what one period is.
contract RecurraBilling {
    enum Period {
        Week,
        Month
    }

    struct Plan {
        address owner; // who may edit it
        address payout; // who receives the payments
        uint96 price; // token base units per period
        Period period;
        bool active;
        string name;
        string description;
    }

    struct Subscription {
        address subscriber; // the Altana wallet that pays
        uint64 planId;
        uint32 lastPaid; // period index of the last charge
        uint32 lastPeriod; // last period index the subscriber agreed to
        bool cancelled;
        bytes32 keyHash; // session key allowed to call `pay`
    }

    uint256 internal constant MAX_PERIODS = 120;
    uint256 internal constant MAX_NAME = 64;
    uint256 internal constant MAX_DESCRIPTION = 280;

    IERC20 public immutable token;

    Plan[] internal _plans;
    Subscription[] internal _subs;

    event PlanCreated(
        uint256 indexed planId, address indexed owner, address indexed payout, uint256 price, Period period, string name
    );
    event PlanUpdated(uint256 indexed planId, string name, string description, bool active);
    event Subscribed(
        uint256 indexed subId,
        uint256 indexed planId,
        address indexed subscriber,
        bytes32 keyHash,
        uint32 firstPeriod,
        uint32 lastPeriod
    );
    event Charged(
        uint256 indexed subId,
        uint256 indexed planId,
        address indexed subscriber,
        address payout,
        uint32 period,
        uint256 amount
    );
    event Cancelled(uint256 indexed subId, address indexed subscriber);

    error InvalidPlan();
    error NotPlanOwner();
    error PlanInactive();
    error UnknownPlan();
    error UnknownSubscription();
    error InvalidSubscription();
    error NotSubscriber();
    error WrongSessionKey();
    error SubscriptionCancelled();
    error AlreadyPaid();
    error SubscriptionEnded();
    error TransferFailed();
    error NotAnAccount();
    error InvalidToken();

    constructor(IERC20 token_) {
        // A call to an address without code "succeeds" with no return data: refuse it here.
        if (address(token_).code.length == 0) revert InvalidToken();
        token = token_;
    }

    // ------------------------------------------------------------------ plans

    function createPlan(
        address payout,
        uint96 price,
        Period period,
        string calldata name,
        string calldata description
    ) external returns (uint256 planId) {
        // The token refuses transfers to itself; payments to this contract would be stuck.
        if (payout == address(0) || payout == address(this) || payout == address(token) || price == 0) {
            revert InvalidPlan();
        }
        _checkText(name, description);
        planId = _plans.length;
        _plans.push(Plan(msg.sender, payout, price, period, true, name, description));
        emit PlanCreated(planId, msg.sender, payout, price, period, name);
        emit PlanUpdated(planId, name, description, true);
    }

    function updatePlan(uint256 planId, string calldata name, string calldata description, bool active) external {
        Plan storage p = _plan(planId);
        if (msg.sender != p.owner) revert NotPlanOwner();
        _checkText(name, description);
        p.name = name;
        p.description = description;
        p.active = active;
        emit PlanUpdated(planId, name, description, active);
    }

    // ------------------------------------------------------------ subscribing

    /// @notice Sent by the subscriber's wallet.
    /// @param periods How many periods the subscriber agrees to pay in total.
    /// @param keyHash The account keyHash of the session key that may charge the periods after
    ///        the first one (all of them when `startNow` is false).
    /// @param startNow true: the current period is the first one and is charged now.
    ///        false: the first period is the next one; nothing is charged now.
    function subscribe(uint256 planId, uint32 periods, bytes32 keyHash, bool startNow)
        external
        returns (uint256 subId)
    {
        Plan storage p = _plan(planId);
        if (!p.active) revert PlanInactive();
        if (periods == 0 || periods > MAX_PERIODS || keyHash == bytes32(0)) revert InvalidSubscription();
        _requireAccount(msg.sender);
        uint32 current = periodIndex(p.period, block.timestamp);
        // lastPaid = current in both cases: with startNow it is paid below; without, the current
        // period is simply not part of the subscription, so the first charge is current + 1.
        uint32 first = startNow ? current : current + 1;
        uint32 last = first + periods - 1;
        subId = _subs.length;
        _subs.push(Subscription(msg.sender, uint64(planId), current, last, false, keyHash));
        emit Subscribed(subId, planId, msg.sender, keyHash, first, last);
        if (startNow) _charge(subId, planId, p, current);
    }

    /// @notice Charges the current period. Run by the subscriber's wallet under the session key.
    function pay(uint256 subId) external {
        Subscription storage s = _sub(subId);
        if (msg.sender != s.subscriber) revert NotSubscriber();
        if (s.cancelled) revert SubscriptionCancelled();
        if (IContextKeyHash(msg.sender).getContextKeyHash() != s.keyHash) revert WrongSessionKey();
        Plan storage p = _plans[s.planId];
        if (!p.active) revert PlanInactive();
        uint32 current = periodIndex(p.period, block.timestamp);
        if (current <= s.lastPaid) revert AlreadyPaid();
        if (current > s.lastPeriod) revert SubscriptionEnded();
        s.lastPaid = current;
        _charge(subId, s.planId, p, current);
    }

    /// @notice Sent by the subscriber's wallet. Stops all future charges.
    function cancel(uint256 subId) external {
        Subscription storage s = _sub(subId);
        if (msg.sender != s.subscriber) revert NotSubscriber();
        if (s.cancelled) revert SubscriptionCancelled();
        s.cancelled = true;
        emit Cancelled(subId, msg.sender);
    }

    // ------------------------------------------------------------------ views

    function planCount() external view returns (uint256) {
        return _plans.length;
    }

    function subscriptionCount() external view returns (uint256) {
        return _subs.length;
    }

    function getPlan(uint256 planId) external view returns (Plan memory) {
        return _plan(planId);
    }

    function getSubscription(uint256 subId) external view returns (Subscription memory) {
        return _sub(subId);
    }

    /// @notice True when `pay(subId)` would charge right now (key check aside).
    function isDue(uint256 subId) external view returns (bool) {
        if (subId >= _subs.length) return false;
        Subscription storage s = _subs[subId];
        Plan storage p = _plans[s.planId];
        if (s.cancelled || !p.active) return false;
        uint32 current = periodIndex(p.period, block.timestamp);
        return current > s.lastPaid && current <= s.lastPeriod;
    }

    /// @notice Calendar period index in UTC. Week: Monday-based weeks since the epoch's week.
    /// Month: year * 12 + (month - 1).
    function periodIndex(Period period, uint256 timestamp) public pure returns (uint32) {
        uint256 day = timestamp / 86400;
        if (period == Period.Week) return uint32((day + 3) / 7); // 1970-01-01 was a Thursday
        (uint256 y, uint256 m) = _yearMonth(day);
        return uint32(y * 12 + m - 1);
    }

    /// @notice First second (UTC) of a period index; the inverse of `periodIndex`.
    function periodStart(Period period, uint32 index) public pure returns (uint256) {
        if (period == Period.Week) return index == 0 ? 0 : (uint256(index) * 7 - 3) * 86400;
        uint256 y = index / 12;
        uint256 m = (index % 12) + 1;
        return _daysFromCivil(y, m) * 86400;
    }

    // --------------------------------------------------------------- internal

    function _charge(uint256 subId, uint256 planId, Plan storage p, uint32 period) internal {
        address payer = msg.sender;
        (bool ok, bytes memory ret) =
            address(token).call(abi.encodeCall(IERC20.transferFrom, (payer, p.payout, p.price)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
        emit Charged(subId, planId, payer, p.payout, period, p.price);
    }

    /// @dev Only accounts that can say which key is executing can ever be charged by `pay`
    /// (an EOA or a wallet without getContextKeyHash would get a subscription that never renews).
    function _requireAccount(address a) internal view {
        if (a.code.length == 0) revert NotAnAccount();
        try IContextKeyHash(a).getContextKeyHash() returns (bytes32) {}
        catch {
            revert NotAnAccount();
        }
    }

    function _plan(uint256 planId) internal view returns (Plan storage) {
        if (planId >= _plans.length) revert UnknownPlan();
        return _plans[planId];
    }

    function _sub(uint256 subId) internal view returns (Subscription storage) {
        if (subId >= _subs.length) revert UnknownSubscription();
        return _subs[subId];
    }

    function _checkText(string calldata name, string calldata description) internal pure {
        if (bytes(name).length == 0 || bytes(name).length > MAX_NAME || bytes(description).length > MAX_DESCRIPTION) {
            revert InvalidPlan();
        }
    }

    /// @dev Days since 1970-01-01 -> (year, month). Howard Hinnant's civil_from_days.
    function _yearMonth(uint256 day) internal pure returns (uint256 y, uint256 m) {
        uint256 z = day + 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        m = mp < 10 ? mp + 3 : mp - 9;
        y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    }

    /// @dev (year, month) -> days since 1970-01-01 of the month's first day. days_from_civil.
    function _daysFromCivil(uint256 y, uint256 m) internal pure returns (uint256) {
        if (m <= 2) y -= 1;
        uint256 era = y / 400;
        uint256 yoe = y - era * 400;
        uint256 mp = m > 2 ? m - 3 : m + 9;
        uint256 doy = (153 * mp + 2) / 5; // day 1 of the month
        uint256 doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return era * 146097 + doe - 719468;
    }
}
