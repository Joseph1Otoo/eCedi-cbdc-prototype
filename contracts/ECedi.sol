// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title ECedi
 * @notice A prototype Central Bank Digital Currency (CBDC) token modelling the
 *         Bank of Ghana's eCedi. This is an educational prototype, NOT a
 *         production system.
 *
 * Design goals (why a CBDC is not just an ordinary ERC-20):
 *
 *  1. Single, authorised issuer.  Only the central bank may create (mint) or
 *     destroy (burn/redeem) eCedi. Supply is a monetary-policy instrument, so
 *     it cannot be minted by arbitrary participants the way a public token can.
 *
 *  2. Two-tier distribution.  The central bank issues eCedi to onboarded
 *     financial institutions (a PARTICIPANT role, e.g. commercial banks and
 *     PSPs). Those participants distribute to end users. This mirrors the
 *     tiered architecture most real CBDC pilots adopt.
 *
 *  3. KYC / allowlist gating.  Only addresses that have been onboarded
 *     (allowlisted) may hold or receive eCedi. This models the AML/KYC and
 *     tiered-access requirements a regulator imposes, and is the main way a
 *     CBDC differs from a permissionless cryptocurrency.
 *
 *  4. Emergency controls.  The central bank can pause all transfers (systemic
 *     safeguard) and can freeze an individual account (e.g. under a court
 *     order or fraud investigation).
 *
 *  5. Auditability.  Every issuance, redemption, onboarding and freeze emits an
 *     event, giving supervisors a complete on-chain audit trail. The Python
 *     analytics layer in /analytics reads these events.
 */
contract ECedi is ERC20, AccessControl, Pausable {
    // ------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------

    /// @notice The central bank (Bank of Ghana). Holds ultimate authority.
    bytes32 public constant CENTRAL_BANK_ROLE = keccak256("CENTRAL_BANK_ROLE");

    /// @notice Onboarded financial institutions permitted to receive issuance.
    bytes32 public constant PARTICIPANT_ROLE = keccak256("PARTICIPANT_ROLE");

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    /// @notice Addresses permitted to hold eCedi (KYC-passed wallets).
    mapping(address => bool) public allowlisted;

    /// @notice Accounts frozen by the central bank (cannot send or receive).
    mapping(address => bool) public frozen;

    // ------------------------------------------------------------------
    // Events (audit trail)
    // ------------------------------------------------------------------

    event Issued(address indexed to, uint256 amount, string memo);
    event Redeemed(address indexed from, uint256 amount, string memo);
    event Onboarded(address indexed account);
    event Offboarded(address indexed account);
    event Frozen(address indexed account);
    event Unfrozen(address indexed account);

    // ------------------------------------------------------------------
    // Construction
    // ------------------------------------------------------------------

    /**
     * @param centralBank The address that will act as the Bank of Ghana.
     * @dev eCedi uses 2 decimal places, matching pesewas (100 pesewas = 1 GHS).
     */
    constructor(address centralBank) ERC20("eCedi", "eGHS") {
        require(centralBank != address(0), "eCedi: zero central bank");

        _grantRole(DEFAULT_ADMIN_ROLE, centralBank);
        _grantRole(CENTRAL_BANK_ROLE, centralBank);

        // The central bank itself is allowlisted so it can custody issuance.
        allowlisted[centralBank] = true;
        emit Onboarded(centralBank);
    }

    /// @notice eCedi is denominated in pesewas (2 decimals), not the 18 that
    ///         ERC-20 defaults to, to mirror real cash denominations.
    function decimals() public pure override returns (uint8) {
        return 2;
    }

    // ------------------------------------------------------------------
    // Onboarding (KYC allowlist)
    // ------------------------------------------------------------------

    /// @notice Onboard a KYC-passed wallet so it may hold eCedi.
    function onboard(address account) external onlyRole(CENTRAL_BANK_ROLE) {
        require(account != address(0), "eCedi: zero account");
        allowlisted[account] = true;
        emit Onboarded(account);
    }

    /// @notice Remove a wallet from the allowlist. It keeps any balance but can
    ///         no longer receive funds; it may still redeem to the central bank.
    function offboard(address account) external onlyRole(CENTRAL_BANK_ROLE) {
        allowlisted[account] = false;
        emit Offboarded(account);
    }

    /// @notice Register an onboarded institution as a distribution participant.
    function addParticipant(address account) external onlyRole(CENTRAL_BANK_ROLE) {
        require(allowlisted[account], "eCedi: onboard first");
        _grantRole(PARTICIPANT_ROLE, account);
    }

    // ------------------------------------------------------------------
    // Issuance & redemption (monetary supply control)
    // ------------------------------------------------------------------

    /**
     * @notice Central bank issues (mints) eCedi to an onboarded participant.
     * @param to A PARTICIPANT_ROLE holder (tiered distribution).
     * @param amount Amount in pesewas.
     * @param memo Off-chain memo (e.g. settlement instruction id).
     */
    function issue(address to, uint256 amount, string calldata memo)
        external
        onlyRole(CENTRAL_BANK_ROLE)
    {
        require(hasRole(PARTICIPANT_ROLE, to), "eCedi: recipient not participant");
        _mint(to, amount);
        emit Issued(to, amount, memo);
    }

    /**
     * @notice Redeem (burn) eCedi held by the caller back to fiat/reserves.
     * @dev Used when a participant returns digital cash to the central bank.
     */
    function redeem(uint256 amount, string calldata memo) external {
        _burn(msg.sender, amount);
        emit Redeemed(msg.sender, amount, memo);
    }

    // ------------------------------------------------------------------
    // Emergency controls
    // ------------------------------------------------------------------

    function pause() external onlyRole(CENTRAL_BANK_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(CENTRAL_BANK_ROLE) {
        _unpause();
    }

    function freeze(address account) external onlyRole(CENTRAL_BANK_ROLE) {
        frozen[account] = true;
        emit Frozen(account);
    }

    function unfreeze(address account) external onlyRole(CENTRAL_BANK_ROLE) {
        frozen[account] = false;
        emit Unfrozen(account);
    }

    // ------------------------------------------------------------------
    // Transfer guard
    // ------------------------------------------------------------------

    /**
     * @dev Central control point enforced on every mint, transfer and burn.
     *      OpenZeppelin v5 routes all balance changes through _update.
     *      - Minting (from == 0): recipient must be allowlisted.
     *      - Burning (to == 0):   always permitted (redemption path).
     *      - Transfer:            both parties allowlisted and unfrozen.
     *      - Pausable:            blocks all non-mint/burn movement when paused.
     */
    function _update(address from, address to, uint256 value)
        internal
        override
    {
        // Allow burns even when paused so redemptions are never trapped.
        if (from != address(0) && to != address(0)) {
            require(!paused(), "eCedi: transfers paused");
        }

        require(!frozen[from], "eCedi: sender frozen");
        require(!frozen[to], "eCedi: recipient frozen");

        if (to != address(0)) {
            require(allowlisted[to], "eCedi: recipient not onboarded");
        }

        super._update(from, to, value);
    }
}
