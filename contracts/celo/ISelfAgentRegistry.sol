// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISelfAgentRegistry - Minimal read interface for Self Agent ID (ERC-8004 + Proof-of-Human) on Celo.
/// @notice Deployed by Self Protocol on:
///         - Celo Mainnet (42220): 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944
///         - Celo Sepolia (11142220): 0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379
interface ISelfAgentRegistry {
    function ownerOf(uint256 agentId) external view returns (address);

    function hasHumanProof(uint256 agentId) external view returns (bool);

    function isProofFresh(uint256 agentId) external view returns (bool);

    function getHumanNullifier(uint256 agentId) external view returns (uint256);

    function getAgentCountForHuman(uint256 nullifier) external view returns (uint256);
}
