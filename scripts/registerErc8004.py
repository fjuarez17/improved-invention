"""Register the HumanSignal agent in the ERC-8004 Identity Registry on Celo Mainnet.

Both transactions go through send_tagged(), so they carry the ERC-8021 attribution suffix.
Usage: AGENT_PRIVATE_KEY=0x... python3 scripts/registerErc8004.py
"""

import base64
import json
import os
import sys

from eth_account import Account
from web3 import Web3

sys.path.insert(0, os.path.dirname(__file__))
from celoTaggedTx import send_tagged  # noqa: E402

IDENTITY_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
ABI = [
    {"type": "function", "name": "register", "stateMutability": "nonpayable",
     "inputs": [{"name": "agentURI", "type": "string"}], "outputs": [{"name": "agentId", "type": "uint256"}]},
    {"type": "function", "name": "setAgentURI", "stateMutability": "nonpayable",
     "inputs": [{"name": "agentId", "type": "uint256"}, {"name": "newURI", "type": "string"}], "outputs": []},
    {"type": "event", "name": "Registered", "anonymous": False, "inputs": [
        {"name": "agentId", "type": "uint256", "indexed": True},
        {"name": "agentURI", "type": "string", "indexed": False},
        {"name": "owner", "type": "address", "indexed": True}]},
]


def registration(agent_id=None):
    doc = {
        "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
        "name": "HumanSignal",
        "description": "Human observations that keep their context and author when AI agents pay to query them on Celo.",
        "services": [
            {"name": "web", "endpoint": "https://calchai-cogn-celo.vercel.app/?network=celo"},
            {"name": "source", "endpoint": "https://github.com/fjuarez17/improved-invention/tree/devin/1795787688-celo-opening"},
        ],
        "x402Support": True,
        "active": True,
        "supportedTrust": ["reputation"],
    }
    if agent_id is not None:
        doc["registrations"] = [{"agentId": agent_id, "agentRegistry": f"eip155:42220:{IDENTITY_REGISTRY}"}]
    return "data:application/json;base64," + base64.b64encode(json.dumps(doc, separators=(",", ":")).encode()).decode()


def main():
    w3 = Web3(Web3.HTTPProvider(os.environ.get("CELO_RPC_URL", "https://forno.celo.org")))
    assert w3.eth.chain_id == 42220, "Celo Mainnet only"
    account = Account.from_key(os.environ["AGENT_PRIVATE_KEY"])
    registry = w3.eth.contract(IDENTITY_REGISTRY, abi=ABI)

    sent = send_tagged(w3, account, IDENTITY_REGISTRY, registry.encode_abi("register", [registration()]))
    receipt = w3.eth.wait_for_transaction_receipt(sent["txHash"])
    agent_id = registry.events.Registered().process_receipt(receipt)[0]["args"]["agentId"]
    print(json.dumps({"agentId": agent_id, "registerTx": sent["txHash"]}))

    sent2 = send_tagged(w3, account, IDENTITY_REGISTRY, registry.encode_abi("setAgentURI", [agent_id, registration(agent_id)]))
    w3.eth.wait_for_transaction_receipt(sent2["txHash"])
    print(json.dumps({"agentId": agent_id, "setAgentURITx": sent2["txHash"]}))


if __name__ == "__main__":
    main()
