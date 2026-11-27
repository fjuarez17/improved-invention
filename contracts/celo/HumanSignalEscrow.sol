// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./ISelfAgentRegistry.sol";

/// @title HumanSignalEscrow - Pay-on-Query pull-claim royalty escrow in wARS on Celo.
/// @notice Replaces write-to-earn push payouts:
///         1. Revenue collected via x402 (USDt) is converted to wARS (18 dec) via Textile FX
///            and funded into this escrow via `fund()`.
///         2. Only signals actually consumed in paid x402 queries are credited in batches via
///            `creditRoyalties()`, never exceeding available unallocated wARS (insolvency impossible).
///         3. Each verified human withdraws accumulated wARS whenever they choose via `claim(agentId)`,
///            gated on-chain by Self Agent ID (ERC-8004 + fresh Proof-of-Human).
///         4. Emits epoch/query hashes without exposing raw humanNullifier inside IPFS documents.
contract HumanSignalEscrow is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable payoutToken;
    ISelfAgentRegistry public selfRegistry;
    bool public requireSelfProof;
    address public oracleAddress;

    uint256 public totalCredited;
    uint256 public totalClaimed;
    uint256 public totalOutstandingClaims;

    mapping(uint256 => uint256) public claimableByNullifier;
    mapping(bytes32 => bool) public settledQueries;

    event OracleUpdated(address indexed oldOracle, address indexed newOracle);
    event SelfRegistryUpdated(address indexed oldRegistry, address indexed newRegistry, bool requireProof);
    event EscrowFunded(address indexed funder, uint256 amount);
    event RoyaltiesCredited(bytes32 indexed queryReceiptHash, uint256 recipientCount, uint256 totalAmount);
    event RoyaltiesClaimed(address indexed recipient, uint256 indexed agentId, uint256 amount);

    error NotOracle();
    error ZeroAddress();
    error InvalidAmount();
    error LengthMismatch();
    error QueryAlreadySettled(bytes32 queryReceiptHash);
    error InsufficientUnallocatedBalance();
    error NothingToClaim();
    error SelfRegistryNotConfigured();
    error NotAgentOwner();
    error HumanProofRequired();
    error HumanProofExpired();
    error InvalidNullifier();

    modifier onlyOracle() {
        if (msg.sender != oracleAddress) revert NotOracle();
        _;
    }

    constructor(
        address payoutTokenAddress,
        address selfRegistryAddress,
        address initialOwner
    ) Ownable(initialOwner) {
        if (payoutTokenAddress == address(0)) revert ZeroAddress();
        payoutToken = IERC20(payoutTokenAddress);
        selfRegistry = ISelfAgentRegistry(selfRegistryAddress);
        requireSelfProof = selfRegistryAddress != address(0);
    }

    function setOracleAddress(address _oracle) external onlyOwner {
        if (_oracle == address(0)) revert ZeroAddress();
        emit OracleUpdated(oracleAddress, _oracle);
        oracleAddress = _oracle;
    }

    function setSelfRegistry(address _registry, bool _requireProof) external onlyOwner {
        if (_requireProof && _registry == address(0)) revert SelfRegistryNotConfigured();
        emit SelfRegistryUpdated(address(selfRegistry), _registry, _requireProof);
        selfRegistry = ISelfAgentRegistry(_registry);
        requireSelfProof = _requireProof;
    }

    /// @notice Funds the escrow with wARS (e.g. after Textile FX USDt -> wARS batch conversion).
    function fund(uint256 amount) external nonReentrant {
        if (amount == 0) revert InvalidAmount();
        payoutToken.safeTransferFrom(msg.sender, address(this), amount);
        emit EscrowFunded(msg.sender, amount);
    }

    /// @notice Unallocated balance available for new Pay-on-Query royalty credits.
    function unallocatedBalance() public view returns (uint256) {
        uint256 bal = payoutToken.balanceOf(address(this));
        return bal > totalOutstandingClaims ? bal - totalOutstandingClaims : 0;
    }

    /// @notice Credits Pay-on-Query royalties to the humanNullifiers whose signals were cited.
    /// @dev Enforces `totalAmount <= unallocatedBalance()` so insolvency is mathematically impossible.
    function creditRoyalties(
        bytes32 queryReceiptHash,
        uint256[] calldata humanNullifiers,
        uint256[] calldata amounts
    ) external onlyOracle {
        if (queryReceiptHash == bytes32(0)) revert InvalidAmount();
        if (settledQueries[queryReceiptHash]) revert QueryAlreadySettled(queryReceiptHash);
        uint256 len = humanNullifiers.length;
        if (len == 0 || len != amounts.length) revert LengthMismatch();

        uint256 batchTotal = 0;
        for (uint256 i = 0; i < len; i++) {
            if (humanNullifiers[i] == 0 || amounts[i] == 0) revert InvalidAmount();
            batchTotal += amounts[i];
        }
        if (batchTotal > unallocatedBalance()) revert InsufficientUnallocatedBalance();

        settledQueries[queryReceiptHash] = true;
        for (uint256 i = 0; i < len; i++) {
            claimableByNullifier[humanNullifiers[i]] += amounts[i];
        }
        totalCredited += batchTotal;
        totalOutstandingClaims += batchTotal;

        emit RoyaltiesCredited(queryReceiptHash, len, batchTotal);
    }

    /// @notice Pull-claim accumulated wARS royalties directly to the verified human's wallet.
    function claim(uint256 agentId) external nonReentrant {
        if (!requireSelfProof || address(selfRegistry) == address(0)) {
            revert SelfRegistryNotConfigured();
        }
        if (selfRegistry.ownerOf(agentId) != msg.sender) revert NotAgentOwner();
        if (!selfRegistry.hasHumanProof(agentId)) revert HumanProofRequired();
        if (!selfRegistry.isProofFresh(agentId)) revert HumanProofExpired();

        uint256 nullifier = selfRegistry.getHumanNullifier(agentId);
        if (nullifier == 0) revert InvalidNullifier();

        uint256 amount = claimableByNullifier[nullifier];
        if (amount == 0) revert NothingToClaim();

        claimableByNullifier[nullifier] = 0;
        totalOutstandingClaims -= amount;
        totalClaimed += amount;

        payoutToken.safeTransfer(msg.sender, amount);
        emit RoyaltiesClaimed(msg.sender, agentId, amount);
    }
}
