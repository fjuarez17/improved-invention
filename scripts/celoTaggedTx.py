"""Single canonical ERC-8021 tagged transaction helper for ALL Celo Mainnet txs.

Per Celo DevRel guidance (Artu Grande):
- Every transaction (approves, Textile FX `transactions.swap` to LimitOrderReactor,
  escrow `fund()` / `creditRoyalties()`) must pass through a single `send_tagged()`
  helper that appends the ERC-8021 Schema 0 suffix for `celo_22457cbb8899`.
- Verification on Blockscout: tx input data MUST end with `80218021802180218021802180218021`.
"""

import os
from web3 import Web3

DEFAULT_ATTRIBUTION_TAG = os.environ.get("ATTRIBUTION_TAG", "celo_22457cbb8899").strip()
ERC8021_MARKER = "8021" * 8  # 32 hex chars = 16 bytes


def to_data_suffix(tag: str = DEFAULT_ATTRIBUTION_TAG) -> str:
    """Exact byte-for-byte match of @celo/attribution-tags toDataSuffix(tag)."""
    cleaned = tag.strip()
    if not cleaned:
        raise ValueError("attribution tag cannot be empty on Celo Mainnet")
    if cleaned.startswith("0x") and cleaned.lower().endswith(ERC8021_MARKER):
        return cleaned.lower()
    raw = cleaned.encode("utf-8")
    if len(raw) > 255:
        raise ValueError("attribution tag exceeds 255 bytes")
    return f"0x{raw.hex()}{len(raw):02x}00{ERC8021_MARKER}"


def append_erc8021_suffix(calldata: str, tag: str = DEFAULT_ATTRIBUTION_TAG) -> str:
    """Concatenates ERC-8021 suffix to any tx calldata (approve, swap, escrow) idempotently."""
    suffix_hex = to_data_suffix(tag)[2:]
    normalized = calldata if calldata.startswith("0x") else f"0x{calldata}"
    if normalized.lower().endswith(suffix_hex):
        return normalized
    tagged = f"{normalized}{suffix_hex}"
    assert tagged.lower().endswith(ERC8021_MARKER), "ERC-8021 marker verification failed"
    return tagged


def send_tagged(
    w3: Web3,
    account,
    to: str,
    data: str,
    value: int = 0,
    tag: str = DEFAULT_ATTRIBUTION_TAG,
) -> dict:
    """Signs and broadcasts a Celo Mainnet transaction with mandatory ERC-8021 attribution."""
    tagged_data = append_erc8021_suffix(data, tag=tag)
    tx = {
        "from": account.address,
        "to": Web3.to_checksum_address(to),
        "data": tagged_data,
        "value": value,
        "chainId": w3.eth.chain_id,
        "nonce": w3.eth.get_transaction_count(account.address, "pending"),
        "gasPrice": w3.eth.gas_price,
    }
    tx["gas"] = int(w3.eth.estimate_gas(tx) * 1.2)
    signed = account.sign_transaction(tx)
    tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction).hex()
    return {
        "txHash": tx_hash,
        "blockscoutUrl": f"https://celo.blockscout.com/tx/{tx_hash}",
        "endsWithErc8021Marker": tagged_data.lower().endswith(ERC8021_MARKER),
    }
