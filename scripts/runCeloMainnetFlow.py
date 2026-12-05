#!/usr/bin/env python3
"""HumanSignal Celo Mainnet live execution pipeline (x402 facilitator + Textile FX + ERC-8021).

Follows Celo DevRel (Artu Grande) requirements:
1. Every on-chain tx (`approve`, Textile `transactions.swap`, escrow `fund`/`creditRoyalties`)
   passes through `celoTaggedTx.send_tagged()` so calldata ends in `80218021802180218021802180218021`.
2. x402 payment settles via Celo's native facilitator (`https://api.x402.celo.org`) with
   `builder-code` extension (`celo_22457cbb8899`) and returns the settlement tx hash for Loops House.
3. Dry-run (`--dry-run`) validates balances, facilitator `/supported`, EIP-3009 signing payload,
   and ERC-8021 suffix without broadcasting any transaction.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import time
from pathlib import Path

import httpx
from eth_account import Account
from eth_account.messages import encode_typed_data
from web3 import Web3

from celoTaggedTx import DEFAULT_ATTRIBUTION_TAG, append_erc8021_suffix, send_tagged, to_data_suffix

CELO_RPC = os.environ.get("CELO_RPC_URL", "https://forno.celo.org")
FACILITATOR_URL = os.environ.get("CELO_X402_FACILITATOR_URL", "https://api.x402.celo.org").rstrip("/")
TEXTILE_API_URL = os.environ.get("TEXTILE_API_URL", "https://api.textilecredit.com").rstrip("/")

USDT_ADDRESS = Web3.to_checksum_address("0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e")
WARS_ADDRESS = Web3.to_checksum_address("0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D")
LIMIT_ORDER_REACTOR = Web3.to_checksum_address("0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3")

ERC20_ABI = [
    {"name": "balanceOf", "type": "function", "stateMutability": "view", "inputs": [{"name": "a", "type": "address"}], "outputs": [{"type": "uint256"}]},
    {"name": "approve", "type": "function", "stateMutability": "nonpayable", "inputs": [{"name": "spender", "type": "address"}, {"name": "amount", "type": "uint256"}], "outputs": [{"type": "bool"}]},
]


def load_agent_account() -> Account:
    pk = os.environ.get("CELO_PRIVATE_KEY", "").strip()
    if not pk:
        for key_file in (
            Path.home() / ".celo-agent-wallet" / "agent.json",
            Path.home() / ".celo-agent-wallet.json",
        ):
            if key_file.exists():
                data = json.loads(key_file.read_text())
                pk = (data.get("privateKey") or data.get("private_key") or "").strip()
                if pk:
                    break
    if not pk:
        raise RuntimeError("Set CELO_PRIVATE_KEY or keep ~/.celo-agent-wallet/agent.json on this machine.")
    return Account.from_key(pk)


def build_x402_usdt_eip3009_payload(account: Account, pay_to: str, amount_atomic: int, tag: str) -> tuple[dict, dict]:
    """Builds a signed x402 v2 exact EIP-3009 authorization for Celo USDt."""
    now = int(time.time())
    nonce_hex = "0x" + secrets.token_hex(32)
    valid_after = now - 60
    valid_before = now + 600
    data_suffix = to_data_suffix(tag)

    typed_data = {
        "types": {
            "EIP712Domain": [
                {"name": "name", "type": "string"},
                {"name": "version", "type": "string"},
                {"name": "chainId", "type": "uint256"},
                {"name": "verifyingContract", "type": "address"},
            ],
            "TransferWithAuthorization": [
                {"name": "from", "type": "address"},
                {"name": "to", "type": "address"},
                {"name": "value", "type": "uint256"},
                {"name": "validAfter", "type": "uint256"},
                {"name": "validBefore", "type": "uint256"},
                {"name": "nonce", "type": "bytes32"},
            ],
        },
        "primaryType": "TransferWithAuthorization",
        "domain": {
            "name": "Tether USD",
            "version": "1",
            "chainId": 42220,
            "verifyingContract": USDT_ADDRESS,
        },
        "message": {
            "from": account.address,
            "to": Web3.to_checksum_address(pay_to),
            "value": amount_atomic,
            "validAfter": valid_after,
            "validBefore": valid_before,
            "nonce": bytes.fromhex(nonce_hex[2:]),
        },
    }
    signed = account.sign_message(encode_typed_data(full_message=typed_data))

    payment_requirements = {
        "scheme": "exact",
        "network": "eip155:42220",
        "asset": USDT_ADDRESS,
        "amount": str(amount_atomic),
        "payTo": Web3.to_checksum_address(pay_to),
        "maxTimeoutSeconds": 300,
        "extra": {
            "name": "Tether USD",
            "version": "1",
            "assetTransferMethod": "eip3009",
        },
        "extensions": {
            "builder-code": {
                "info": {
                    "code": tag,
                    "dataSuffix": data_suffix,
                }
            }
        },
    }
    payment_payload = {
        "x402Version": 2,
        "accepted": payment_requirements,
        "payload": {
            "signature": "0x" + signed.signature.hex(),
            "authorization": {
                "from": account.address,
                "to": Web3.to_checksum_address(pay_to),
                "value": str(amount_atomic),
                "validAfter": str(valid_after),
                "validBefore": str(valid_before),
                "nonce": nonce_hex,
            },
        },
        "extensions": payment_requirements["extensions"],
    }
    return payment_payload, payment_requirements


def sign_textile_taker_proof(account: Account, chain_id: int = 42220) -> dict:
    """Signs Textile FX EIP-712 TakerControl proof-of-control (no API key required)."""
    nonce_hex = "0x" + secrets.token_hex(32)
    issued_at_ms = int(time.time() * 1000)
    typed_data = {
        "types": {
            "EIP712Domain": [
                {"name": "name", "type": "string"},
                {"name": "version", "type": "string"},
                {"name": "chainId", "type": "uint256"},
            ],
            "TakerControl": [
                {"name": "taker", "type": "address"},
                {"name": "chainId", "type": "uint256"},
                {"name": "nonce", "type": "bytes32"},
                {"name": "issuedAt", "type": "uint256"},
            ],
        },
        "primaryType": "TakerControl",
        "domain": {
            "name": "Textile Taker Control",
            "version": "1",
            "chainId": chain_id,
        },
        "message": {
            "taker": Web3.to_checksum_address(account.address),
            "chainId": chain_id,
            "nonce": bytes.fromhex(nonce_hex[2:]),
            "issuedAt": issued_at_ms,
        },
    }
    signed = account.sign_message(encode_typed_data(full_message=typed_data))
    sig_hex = signed.signature.hex()
    if not sig_hex.startswith("0x"):
        sig_hex = "0x" + sig_hex
    return {"nonce": nonce_hex, "issuedAt": issued_at_ms, "signature": sig_hex}


def request_textile_rfq(
    account: Account,
    sell_amount_atomic: int,
    api_url: str = TEXTILE_API_URL,
) -> dict:
    """Requests a firm USDt -> wARS RFQ quote from Textile FX (`/v2/rfq/request`) on Celo Mainnet."""
    headers = {"Content-Type": "application/json"}
    api_key = os.environ.get("TEXTILE_API_KEY", "").strip()
    if api_key:
        headers["x-api-key"] = api_key
    body = {
        "chainId": 42220,
        "sellToken": USDT_ADDRESS,
        "buyToken": WARS_ADDRESS,
        "sellAmount": str(sell_amount_atomic),
        "taker": Web3.to_checksum_address(account.address),
        "takerProof": sign_textile_taker_proof(account, chain_id=42220),
    }
    res = httpx.post(f"{api_url}/v2/rfq/request", json=body, headers=headers, timeout=75.0)
    res.raise_for_status()
    payload = res.json()
    return payload.get("data", payload)


def submit_textile_rfq_hash(rfq_id: str, tx_hash: str, claim_token: str | None, api_url: str = TEXTILE_API_URL) -> dict:
    """Reports the on-chain swap tx hash back to Textile FX (`/v2/rfq/{id}/submit`)."""
    headers = {"Content-Type": "application/json"}
    if claim_token:
        headers["X-Rfq-Claim"] = claim_token
    res = httpx.post(
        f"{api_url}/v2/rfq/{rfq_id}/submit",
        json={"txHash": tx_hash},
        headers=headers,
        timeout=25.0,
    )
    res.raise_for_status()
    return res.json()


def prepare_textile_tagged_txs(rfq_response: dict, fallback_approve_data: str, tag: str = DEFAULT_ATTRIBUTION_TAG) -> dict:
    """Extracts `transactions.approval`/`approve` + `transactions.swap` from Textile RFQ and tags BOTH with ERC-8021."""
    txs = rfq_response.get("transactions") or {}
    approve_tx = txs.get("approval") or txs.get("approve") or {"to": USDT_ADDRESS, "data": fallback_approve_data, "value": 0}
    swap_tx = txs.get("swap") or {}
    if not swap_tx.get("to") or not swap_tx.get("data"):
        raise ValueError("Textile RFQ response missing `transactions.swap` (`to` / `data`)")

    tagged_approve = {
        "to": Web3.to_checksum_address(approve_tx["to"]),
        "data": append_erc8021_suffix(approve_tx["data"], tag=tag),
        "value": int(approve_tx.get("value") or 0),
    }
    tagged_swap = {
        "to": Web3.to_checksum_address(swap_tx["to"]),
        "data": append_erc8021_suffix(swap_tx["data"], tag=tag),
        "value": int(swap_tx.get("value") or 0),
    }
    return {"approve": tagged_approve, "swap": tagged_swap}


def main() -> None:
    parser = argparse.ArgumentParser(description="HumanSignal Celo Mainnet live executor")
    parser.add_argument("--dry-run", action="store_true", help="Verify facilitator, balances, and tagged calldata without sending txs")
    parser.add_argument("--x402-usdt", type=float, default=0.25, help="USDt amount to settle via api.x402.celo.org")
    parser.add_argument("--swap-usdt", type=float, default=1.0, help="USDt amount to quote/swap to wARS via Textile FX")
    args = parser.parse_args()

    w3 = Web3(Web3.HTTPProvider(CELO_RPC))
    account = load_agent_account()
    usdt = w3.eth.contract(address=USDT_ADDRESS, abi=ERC20_ABI)
    wars = w3.eth.contract(address=WARS_ADDRESS, abi=ERC20_ABI)

    celo_bal = float(w3.from_wei(w3.eth.get_balance(account.address), "ether"))
    usdt_bal = usdt.functions.balanceOf(account.address).call() / 1e6
    wars_bal = wars.functions.balanceOf(account.address).call() / 1e18

    # 1. Confirm USDt in live Celo x402 facilitator
    sup = httpx.get(f"{FACILITATOR_URL}/supported", timeout=20.0).json()
    v2_assets = [
        a["symbol"]
        for k in sup.get("kinds", [])
        if k.get("x402Version") == 2 and k.get("network") == "eip155:42220"
        for a in k.get("extra", {}).get("supportedAssets", [])
    ]

    # 2. Build signed x402 v2 EIP-3009 payload + tagged ERC-20 approve calldata
    x402_atomic = int(round(args.x402_usdt * 1e6))
    payment_payload, payment_requirements = build_x402_usdt_eip3009_payload(
        account=account,
        pay_to=account.address,
        amount_atomic=x402_atomic,
        tag=DEFAULT_ATTRIBUTION_TAG,
    )
    approve_calldata = usdt.encode_abi("approve", args=[LIMIT_ORDER_REACTOR, int(round(args.swap_usdt * 1e6))])
    tagged_approve_data = append_erc8021_suffix(approve_calldata, DEFAULT_ATTRIBUTION_TAG)

    report = {
        "dryRun": args.dry_run,
        "chainId": w3.eth.chain_id,
        "agentWallet": account.address,
        "balances": {"CELO": celo_bal, "USDT": usdt_bal, "wARS": wars_bal},
        "facilitatorUrl": FACILITATOR_URL,
        "facilitatorSupportsUsdt": "USDT" in v2_assets,
        "facilitatorSupportsWars": "wARS" in v2_assets,
        "attributionTag": DEFAULT_ATTRIBUTION_TAG,
        "taggedApproveEndsWith8021": tagged_approve_data.endswith("8021" * 8),
        "x402BuilderCodeDeclared": payment_requirements["extensions"]["builder-code"]["info"]["code"] == DEFAULT_ATTRIBUTION_TAG,
    }

    if args.dry_run:
        print(json.dumps(report, indent=2))
        return

    if celo_bal < 0.05 or usdt_bal < args.x402_usdt:
        report["status"] = "BLOCKED_INSUFFICIENT_FUNDS"
        report["required"] = {"CELO": ">= 0.25", "USDT": f">= {args.x402_usdt}"}
        print(json.dumps(report, indent=2))
        raise SystemExit(1)

    # 3. Live x402 verify + settle via api.x402.celo.org
    x402_headers = {}
    x402_api_key = os.environ.get("X402_API_KEY", "").strip()
    if x402_api_key:
        x402_headers["X-API-Key"] = x402_api_key
    verify_res = httpx.post(
        f"{FACILITATOR_URL}/verify",
        json={"x402Version": 2, "paymentPayload": payment_payload, "paymentRequirements": payment_requirements},
        headers=x402_headers,
        timeout=30.0,
    ).json()
    report["x402Verify"] = verify_res
    if verify_res.get("isValid"):
        settle_res = httpx.post(
            f"{FACILITATOR_URL}/settle",
            json={"x402Version": 2, "paymentPayload": payment_payload, "paymentRequirements": payment_requirements},
            headers=x402_headers,
            timeout=45.0,
        ).json()
        report["x402Settle"] = settle_res

    # 4. Tagged approve + Textile FX `/v2/rfq/request` -> `transactions.swap` via single `send_tagged()`
    if usdt_bal >= args.swap_usdt:
        rfq_quote = request_textile_rfq(account, int(round(args.swap_usdt * 1e6)))
        rfq_id = rfq_quote.get("rfqId") or rfq_quote.get("quoteId") or rfq_quote.get("id")
        claim_token = rfq_quote.get("claimToken")
        report["textileRfqId"] = rfq_id
        report["textileRfqStatus"] = rfq_quote.get("status")
        if rfq_quote.get("status") != "no_quote":
            tagged_bundle = prepare_textile_tagged_txs(rfq_quote, approve_calldata, tag=DEFAULT_ATTRIBUTION_TAG)
            report["taggedApproveTx"] = send_tagged(
                w3=w3,
                account=account,
                to=tagged_bundle["approve"]["to"],
                data=tagged_bundle["approve"]["data"],
                value=tagged_bundle["approve"]["value"],
                tag=DEFAULT_ATTRIBUTION_TAG,
            )
            swap_tx_hash = send_tagged(
                w3=w3,
                account=account,
                to=tagged_bundle["swap"]["to"],
                data=tagged_bundle["swap"]["data"],
                value=tagged_bundle["swap"]["value"],
                tag=DEFAULT_ATTRIBUTION_TAG,
            )
            report["taggedTextileSwapTx"] = swap_tx_hash
            if rfq_id:
                try:
                    report["textileSubmit"] = submit_textile_rfq_hash(rfq_id, swap_tx_hash, claim_token)
                except Exception as exc:
                    report["textileSubmitWarning"] = str(exc)

    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
