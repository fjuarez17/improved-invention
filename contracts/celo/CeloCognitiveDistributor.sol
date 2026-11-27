// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./ISelfAgentRegistry.sol";

/// @title CeloCognitiveDistributor - Celo-native Proof of Reasoning distributor with Self ZK gating.
/// @notice Separated from the Monad minting path: pays verified reasoning rewards from a pre-funded
///         ERC-20 treasury (Celo stablecoins like cUSD/Mento/wARS, or $COGN on Celo) so insolvency
///         is impossible, and enforces anti-Sybil limits per unique human nullifier via Self Agent ID (ERC-8004).
contract CeloCognitiveDistributor is Ownable2Step {
    using SafeERC20 for IERC20;

    /// @notice ERC-20 asset distributed as rewards (e.g. cUSD, Mento local stablecoin, or $COGN on Celo).
    IERC20 public immutable payoutToken;

    /// @notice Self Agent ID (ERC-8004 + Proof-of-Human) registry on Celo.
    ISelfAgentRegistry public selfRegistry;

    /// @notice When true, rewards require a fresh Self ZK Proof-of-Human bound to `user` via `agentId`.
    bool public requireSelfProof;

    /// @notice Backend wallet allowed to settle validated reasoning rewards.
    address public oracleAddress;

    /// @notice Upper bound per single reward claim (circuit breaker against a compromised oracle).
    uint256 public maxRewardPerClaim;

    /// @notice Minimum seconds between rewards for the same unique human nullifier.
    uint256 public nullifierCooldown = 120;

    /// @notice Optional lifetime cap per human nullifier (0 = no lifetime cap).
    uint256 public maxRewardPerNullifier;

    /// @notice Total amount distributed across all verified claims.
    uint256 public totalDistributed;

    /// @notice IPFS/deterministic CIDs already rewarded on Celo (prevents double payment).
    mapping(bytes32 => bool) public rewardedReasoning;

    /// @notice Last reward timestamp per Self human nullifier (anti-Sybil across multiple wallets).
    mapping(uint256 => uint256) public lastRewardAtByNullifier;

    /// @notice Cumulative rewards paid per Self human nullifier.
    mapping(uint256 => uint256) public totalRewardedByNullifier;

    event OracleUpdated(address indexed oldOracle, address indexed newOracle);
    event SelfRegistryUpdated(address indexed oldRegistry, address indexed newRegistry, bool requireProof);
    event MaxRewardPerClaimUpdated(uint256 oldValue, uint256 newValue);
    event NullifierLimitsUpdated(uint256 cooldownSeconds, uint256 maxPerNullifier);
    event TreasuryFunded(address indexed funder, uint256 amount);
    event CeloRewardDistributed(
        address indexed user,
        uint256 indexed agentId,
        uint256 indexed humanNullifier,
        uint256 amount,
        string reasoningCid
    );

    error NotOracle();
    error ZeroAddress();
    error InvalidAmount();
    error RewardAboveCap();
    error InsufficientTreasury();
    error ReasoningAlreadyRewarded(string reasoningCid);
    error SelfRegistryNotConfigured();
    error NotAgentOwner();
    error HumanProofRequired();
    error HumanProofExpired();
    error InvalidNullifier();
    error NullifierCooldownActive(uint256 nextAllowedAt);
    error NullifierCapExceeded();

    modifier onlyOracle() {
        if (msg.sender != oracleAddress) revert NotOracle();
        _;
    }

    /// @param payoutTokenAddress ERC-20 token held by this vault and paid to contributors.
    /// @param selfRegistryAddress Deployed SelfAgentRegistry on Celo (or address(0) when proof is disabled).
    /// @param initialOwner Protocol owner (multisig in production).
    /// @param initialMaxRewardPerClaim Initial per-claim circuit breaker in payoutToken base units.
    constructor(
        address payoutTokenAddress,
        address selfRegistryAddress,
        address initialOwner,
        uint256 initialMaxRewardPerClaim
    ) Ownable(initialOwner) {
        if (payoutTokenAddress == address(0)) revert ZeroAddress();
        if (initialMaxRewardPerClaim == 0) revert InvalidAmount();
        payoutToken = IERC20(payoutTokenAddress);
        selfRegistry = ISelfAgentRegistry(selfRegistryAddress);
        requireSelfProof = selfRegistryAddress != address(0);
        maxRewardPerClaim = initialMaxRewardPerClaim;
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

    function setMaxRewardPerClaim(uint256 _maxReward) external onlyOwner {
        if (_maxReward == 0) revert InvalidAmount();
        emit MaxRewardPerClaimUpdated(maxRewardPerClaim, _maxReward);
        maxRewardPerClaim = _maxReward;
    }

    function setNullifierLimits(uint256 _cooldownSeconds, uint256 _maxPerNullifier) external onlyOwner {
        nullifierCooldown = _cooldownSeconds;
        maxRewardPerNullifier = _maxPerNullifier;
        emit NullifierLimitsUpdated(_cooldownSeconds, _maxPerNullifier);
    }

    /// @notice Permissionless treasury funding (anyone can fund the Celo reward pool).
    function fund(uint256 amount) external {
        if (amount == 0) revert InvalidAmount();
        payoutToken.safeTransferFrom(msg.sender, address(this), amount);
        emit TreasuryFunded(msg.sender, amount);
    }

    /// @notice Current distributable balance held by this vault.
    function availableBalance() external view returns (uint256) {
        return payoutToken.balanceOf(address(this));
    }

    /// @notice Checks whether `(user, agentId)` currently satisfies Self Proof-of-Human requirements.
    function isVerifiedHuman(address user, uint256 agentId) external view returns (bool verified, uint256 nullifier) {
        if (address(selfRegistry) == address(0)) return (false, 0);
        if (selfRegistry.ownerOf(agentId) != user) return (false, 0);
        if (!selfRegistry.hasHumanProof(agentId) || !selfRegistry.isProofFresh(agentId)) return (false, 0);
        nullifier = selfRegistry.getHumanNullifier(agentId);
        return (nullifier != 0, nullifier);
    }

    /// @notice Distributes a verified reasoning reward from the pre-funded Celo treasury.
    /// @param user Beneficiary wallet that signed the reasoning claim.
    /// @param agentId ERC-8004 Self Agent ID owned by `user` (ignored only if `requireSelfProof` is false).
    /// @param amount Reward size in `payoutToken` base units, bounded by `maxRewardPerClaim` and vault balance.
    /// @param reasoningCid Content identifier (IPFS or deterministic hash) anchoring the trace.
    function distributeReward(
        address user,
        uint256 agentId,
        uint256 amount,
        string calldata reasoningCid
    ) external onlyOracle {
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > maxRewardPerClaim) revert RewardAboveCap();
        if (bytes(reasoningCid).length == 0) revert InvalidAmount();

        bytes32 cidHash = keccak256(bytes(reasoningCid));
        if (rewardedReasoning[cidHash]) revert ReasoningAlreadyRewarded(reasoningCid);
        if (payoutToken.balanceOf(address(this)) < amount) revert InsufficientTreasury();

        uint256 humanNullifier = 0;
        if (requireSelfProof) {
            if (address(selfRegistry) == address(0)) revert SelfRegistryNotConfigured();
            if (selfRegistry.ownerOf(agentId) != user) revert NotAgentOwner();
            if (!selfRegistry.hasHumanProof(agentId)) revert HumanProofRequired();
            if (!selfRegistry.isProofFresh(agentId)) revert HumanProofExpired();

            humanNullifier = selfRegistry.getHumanNullifier(agentId);
            if (humanNullifier == 0) revert InvalidNullifier();

            uint256 lastAt = lastRewardAtByNullifier[humanNullifier];
            if (lastAt != 0 && block.timestamp < lastAt + nullifierCooldown) {
                revert NullifierCooldownActive(lastAt + nullifierCooldown);
            }

            if (
                maxRewardPerNullifier != 0 &&
                totalRewardedByNullifier[humanNullifier] + amount > maxRewardPerNullifier
            ) {
                revert NullifierCapExceeded();
            }

            lastRewardAtByNullifier[humanNullifier] = block.timestamp;
            totalRewardedByNullifier[humanNullifier] += amount;
        }

        rewardedReasoning[cidHash] = true;
        totalDistributed += amount;

        payoutToken.safeTransfer(user, amount);
        emit CeloRewardDistributed(user, agentId, humanNullifier, amount, reasoningCid);
    }
}
