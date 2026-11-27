// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../ISelfAgentRegistry.sol";

/// @dev Local test mock for Celo's SelfAgentRegistry (ERC-8004 + Proof-of-Human).
contract MockSelfAgentRegistry is ISelfAgentRegistry {
    struct AgentRecord {
        address owner;
        bool hasProof;
        bool fresh;
        uint256 nullifier;
    }

    mapping(uint256 => AgentRecord) private _agents;
    mapping(uint256 => uint256) private _agentCount;

    function setAgent(uint256 agentId, address owner, bool hasProof, bool fresh, uint256 nullifier) external {
        _agents[agentId] = AgentRecord({
            owner: owner,
            hasProof: hasProof,
            fresh: fresh,
            nullifier: nullifier
        });
        if (nullifier != 0) {
            _agentCount[nullifier] += 1;
        }
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        return _agents[agentId].owner;
    }

    function hasHumanProof(uint256 agentId) external view returns (bool) {
        return _agents[agentId].hasProof;
    }

    function isProofFresh(uint256 agentId) external view returns (bool) {
        return _agents[agentId].fresh;
    }

    function getHumanNullifier(uint256 agentId) external view returns (uint256) {
        return _agents[agentId].nullifier;
    }

    function getAgentCountForHuman(uint256 nullifier) external view returns (uint256) {
        return _agentCount[nullifier];
    }
}
