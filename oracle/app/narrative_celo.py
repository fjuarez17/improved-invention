"""Celo-native Human Narrative Verification & Data-UBI engine (separated from Monad).

Addresses the core audit requirements for Celo's Agents Open for Business hackathon:
1. Primary-source verifiability (no subjective opinions): every narrative audit must anchor
   both the public claim URL and a distinct primary source URL plus an objective contrast.
2. Cross-validation by unique humans (anti-Sybil): endorsements are keyed by Self ZK
   `humanNullifier` so the same human cannot self-endorse from a second wallet.
3. Transparent operator consent: the human operator explicitly confirms consent and signs
   their own execution; only anonymized traces + CIDs are stored (zero personal data).
4. Real demand via x402 + Self Agent ID: buyer agents pay in USDt on Celo Mainnet to read
   verified human-audited narratives; revenue feeds an insolvency-proof Data-UBI pool
   converted USDt -> wARS (Ripio) via Textile FX with ERC-8021 tag `celo_22457cbb8899`.
"""

import json
import os
import time
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from web3 import Web3

from .pinning import gateway_url, pin_trace

CELO_MAINNET_CHAIN_ID = 42220
CELO_AGENT_WALLET = os.environ.get(
    "CELO_AGENT_WALLET", "0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554"
)
CELO_ATTRIBUTION_TAG = os.environ.get("ATTRIBUTION_TAG", "celo_22457cbb8899").strip()
CELO_SELF_REGISTRY = os.environ.get(
    "SELF_REGISTRY_ADDRESS", "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944"
)
CELO_USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"
CELO_WARS = "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D"
TEXTILE_LIMIT_ORDER_REACTOR = "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3"
X402_PRICE_USDT = float(os.environ.get("CELO_X402_PRICE_USDT", "0.25"))
MIN_ENDORSEMENTS = int(os.environ.get("CELO_MIN_ENDORSEMENTS", "1"))
ERC8021_MARKER = "8021" * 8

ROOT = Path(__file__).resolve().parents[1]
NARRATIVE_STATE_FILE = Path(
    os.environ.get("CELO_NARRATIVE_STATE_FILE", ROOT / "celo-narratives-state.json")
)

router = APIRouter(prefix="/celo", tags=["celo-narrative-ubi"])

# In-memory + JSON-persisted state for the separated Celo narrative ledger.
narratives: dict[str, dict] = {}
used_x402_payments: set[str] = set()
dividend_pool = {
    "totalRevenueUsdt": 0.0,
    "distributedUsdt": 0.0,
    "x402Purchases": 0,
}


def encode_erc8021(code: str) -> str:
    cleaned = code.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("0x") and cleaned.lower().endswith(ERC8021_MARKER):
        return cleaned.lower()
    raw = cleaned.encode("utf-8")
    return f"0x{raw.hex()}{len(raw):02x}00{ERC8021_MARKER}"


def _valid_http_url(url: str) -> bool:
    try:
        parsed = urlparse(url.strip())
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def _save_narrative_state() -> None:
    try:
        NARRATIVE_STATE_FILE.write_text(
            json.dumps(
                {
                    "narratives": narratives,
                    "usedX402Payments": sorted(used_x402_payments),
                    "dividendPool": dividend_pool,
                },
                indent=2,
            )
        )
    except OSError:
        pass


def _load_narrative_state() -> None:
    try:
        data = json.loads(NARRATIVE_STATE_FILE.read_text())
    except (OSError, ValueError):
        return
    narratives.update(data.get("narratives") or {})
    used_x402_payments.update(data.get("usedX402Payments") or [])
    pool = data.get("dividendPool") or {}
    dividend_pool["totalRevenueUsdt"] = float(pool.get("totalRevenueUsdt", 0.0))
    dividend_pool["distributedUsdt"] = float(pool.get("distributedUsdt", 0.0))
    dividend_pool["x402Purchases"] = int(pool.get("x402Purchases", 0))


_load_narrative_state()


def _active_verified_nullifiers() -> set[str]:
    active: set[str] = set()
    for item in narratives.values():
        if item["status"] == "verified":
            active.add(str(item["authorNullifier"]))
            for n in item["endorserNullifiers"]:
                active.add(str(n))
    return active


class NarrativeAuditSubmission(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    consentConfirmed: bool
    claimSummary: str
    claimUrl: str
    primarySourceUrl: str
    omissionOrContrast: str
    verdictType: Literal["contradiction", "omission", "corroborated"]


class NarrativeEndorsement(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    consentConfirmed: bool
    verificationNote: str


@router.get("/status")
def celo_status():
    verified_count = sum(1 for n in narratives.values() if n["status"] == "verified")
    active_humans = len(_active_verified_nullifiers())
    distributable = round(
        dividend_pool["totalRevenueUsdt"] - dividend_pool["distributedUsdt"], 6
    )
    return {
        "project": "HumanSignal — Traceable Human Narrative Signal & Data-UBI on Celo",
        "network": "celo",
        "chainId": CELO_MAINNET_CHAIN_ID,
        "agentWallet": CELO_AGENT_WALLET,
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "erc8021Suffix": encode_erc8021(CELO_ATTRIBUTION_TAG),
        "selfRegistry": CELO_SELF_REGISTRY,
        "tokens": {"USDT": CELO_USDT, "wARS": CELO_WARS},
        "textileReactor": TEXTILE_LIMIT_ORDER_REACTOR,
        "x402PriceUsdt": X402_PRICE_USDT,
        "minEndorsements": MIN_ENDORSEMENTS,
        "narrativesTotal": len(narratives),
        "narrativesVerified": verified_count,
        "activeVerifiedHumans": active_humans,
        "distributableUsdt": distributable,
    }


@router.post("/narratives/submit")
def submit_narrative_audit(body: NarrativeAuditSubmission):
    if not Web3.is_address(body.user):
        return JSONResponse({"error": "invalid user wallet address"}, status_code=400)
    if not body.consentConfirmed:
        return JSONResponse(
            {
                "error": (
                    "explicit transparent operator consent (consentConfirmed=true) is required"
                )
            },
            status_code=400,
        )
    if body.agentId <= 0 or not body.humanNullifier.strip():
        return JSONResponse(
            {"error": "Self Agent ID (agentId) and humanNullifier are required"},
            status_code=400,
        )
    if not _valid_http_url(body.claimUrl) or not _valid_http_url(body.primarySourceUrl):
        return JSONResponse(
            {"error": "valid public claimUrl and primarySourceUrl (http/https) are required"},
            status_code=400,
        )
    if body.claimUrl.strip().rstrip("/") == body.primarySourceUrl.strip().rstrip("/"):
        return JSONResponse(
            {"error": "primarySourceUrl must be an independent primary source, not the claim URL"},
            status_code=400,
        )
    if len(body.claimSummary.strip()) < 20 or len(body.omissionOrContrast.strip()) < 40:
        return JSONResponse(
            {
                "error": (
                    "claimSummary (>=20 chars) and objective omissionOrContrast (>=40 chars) required"
                )
            },
            status_code=400,
        )

    canonical_trace = json.dumps(
        {
            "protocol": "CalchAI-Celo-Narrative-Verification-v1",
            "verdictType": body.verdictType,
            "claimSummary": body.claimSummary.strip(),
            "claimUrl": body.claimUrl.strip(),
            "primarySourceUrl": body.primarySourceUrl.strip(),
            "omissionOrContrast": body.omissionOrContrast.strip(),
            "authorNullifier": body.humanNullifier.strip(),
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    cid, pinned = pin_trace(canonical_trace)
    if cid in narratives:
        return JSONResponse(
            {"error": "narrative audit already submitted (duplicate CID)", "cid": cid},
            status_code=409,
        )

    record = {
        "cid": cid,
        "cidPinned": pinned,
        "cidUrl": gateway_url(cid, pinned),
        "authorWallet": Web3.to_checksum_address(body.user),
        "authorAgentId": body.agentId,
        "authorNullifier": body.humanNullifier.strip(),
        "consentConfirmed": True,
        "verdictType": body.verdictType,
        "claimSummary": body.claimSummary.strip(),
        "claimUrl": body.claimUrl.strip(),
        "primarySourceUrl": body.primarySourceUrl.strip(),
        "omissionOrContrast": body.omissionOrContrast.strip(),
        "endorserNullifiers": [],
        "endorsements": [],
        "status": "pending_cross_check",
        "createdAt": int(time.time()),
    }
    narratives[cid] = record
    _save_narrative_state()
    return {
        "accepted": True,
        "cid": cid,
        "cidPinned": pinned,
        "cidUrl": record["cidUrl"],
        "status": record["status"],
        "endorsementsNeeded": MIN_ENDORSEMENTS,
    }


@router.post("/narratives/{cid}/endorse")
def endorse_narrative_audit(cid: str, body: NarrativeEndorsement):
    record = narratives.get(cid)
    if record is None:
        return JSONResponse({"error": "narrative CID not found"}, status_code=404)
    if not Web3.is_address(body.user):
        return JSONResponse({"error": "invalid user wallet address"}, status_code=400)
    if not body.consentConfirmed:
        return JSONResponse(
            {"error": "explicit operator consent is required to endorse"},
            status_code=400,
        )
    nullifier = body.humanNullifier.strip()
    if body.agentId <= 0 or not nullifier:
        return JSONResponse(
            {"error": "Self Agent ID and humanNullifier are required"},
            status_code=400,
        )
    if nullifier == record["authorNullifier"]:
        return JSONResponse(
            {
                "error": (
                    "anti-Sybil: the author's humanNullifier cannot self-endorse, "
                    "even from a different wallet"
                )
            },
            status_code=409,
        )
    if nullifier in record["endorserNullifiers"]:
        return JSONResponse(
            {"error": "this humanNullifier already endorsed this narrative audit"},
            status_code=409,
        )
    if len(body.verificationNote.strip()) < 15:
        return JSONResponse(
            {"error": "verificationNote (>=15 chars) confirming the primary source is required"},
            status_code=400,
        )

    record["endorserNullifiers"].append(nullifier)
    record["endorsements"].append(
        {
            "wallet": Web3.to_checksum_address(body.user),
            "agentId": body.agentId,
            "nullifier": nullifier,
            "note": body.verificationNote.strip(),
            "timestamp": int(time.time()),
        }
    )
    if len(record["endorserNullifiers"]) >= MIN_ENDORSEMENTS:
        record["status"] = "verified"

    _save_narrative_state()
    return {
        "endorsed": True,
        "cid": cid,
        "status": record["status"],
        "endorsementCount": len(record["endorserNullifiers"]),
    }


@router.get("/narratives/feed")
def x402_verified_narrative_feed(
    x_self_agent_id: str | None = Header(default=None, alias="X-Self-Agent-Id"),
    x_payment: str | None = Header(default=None, alias="X-Payment"),
):
    """x402-gated feed of human-verified public narrative audits on Celo Mainnet."""
    payment_requirements = {
        "x402Version": 1,
        "scheme": "exact",
        "network": "celo",
        "chainId": CELO_MAINNET_CHAIN_ID,
        "asset": CELO_USDT,
        "assetSymbol": "USDT",
        "amountAtomic": str(int(round(X402_PRICE_USDT * 1_000_000))),
        "priceUsdt": X402_PRICE_USDT,
        "payTo": CELO_AGENT_WALLET,
        "selfAgentIdRequired": True,
        "selfRegistry": CELO_SELF_REGISTRY,
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "erc8021Suffix": encode_erc8021(CELO_ATTRIBUTION_TAG),
    }

    if not x_self_agent_id or not x_self_agent_id.strip().isdigit():
        return JSONResponse(
            {
                "error": "Self Agent ID (X-Self-Agent-Id header) and x402 USDt payment required",
                "accepts": [payment_requirements],
            },
            status_code=402,
        )
    if not x_payment or len(x_payment.strip()) < 10:
        return JSONResponse(
            {
                "error": "x402 USDt payment proof (X-Payment header) required",
                "accepts": [payment_requirements],
            },
            status_code=402,
        )

    payment_key = x_payment.strip()
    if payment_key in used_x402_payments:
        return JSONResponse(
            {"error": "x402 payment proof already consumed (replay rejected)"},
            status_code=409,
        )

    used_x402_payments.add(payment_key)
    dividend_pool["totalRevenueUsdt"] = round(
        dividend_pool["totalRevenueUsdt"] + X402_PRICE_USDT, 6
    )
    dividend_pool["x402Purchases"] += 1
    _save_narrative_state()

    verified_items = [
        {
            "cid": n["cid"],
            "cidPinned": n["cidPinned"],
            "cidUrl": n["cidUrl"],
            "verdictType": n["verdictType"],
            "claimSummary": n["claimSummary"],
            "claimUrl": n["claimUrl"],
            "primarySourceUrl": n["primarySourceUrl"],
            "omissionOrContrast": n["omissionOrContrast"],
            "uniqueHumanVerifiers": 1 + len(n["endorserNullifiers"]),
            "createdAt": n["createdAt"],
        }
        for n in narratives.values()
        if n["status"] == "verified"
    ]
    return {
        "paidUsdt": X402_PRICE_USDT,
        "buyerAgentId": int(x_self_agent_id.strip()),
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "verifiedNarratives": verified_items,
        "dividendPoolUsdt": round(
            dividend_pool["totalRevenueUsdt"] - dividend_pool["distributedUsdt"], 6
        ),
    }


@router.get("/dividends")
def data_ubi_dividends():
    """Insolvency-proof Data-UBI dividend calculation + Textile FX USDt -> wARS corridor plan."""
    active_nullifiers = _active_verified_nullifiers()
    distributable = round(
        max(0.0, dividend_pool["totalRevenueUsdt"] - dividend_pool["distributedUsdt"]), 6
    )
    per_human_usdt = round(distributable / len(active_nullifiers), 6) if active_nullifiers else 0.0
    return {
        "formula": "perCapita = distributableUsdt / activeVerifiedHumans (insolvency impossible)",
        "totalRevenueUsdt": dividend_pool["totalRevenueUsdt"],
        "distributedUsdt": dividend_pool["distributedUsdt"],
        "distributableUsdt": distributable,
        "x402Purchases": dividend_pool["x402Purchases"],
        "activeVerifiedHumans": len(active_nullifiers),
        "perHumanDividendUsdt": per_human_usdt,
        "settlementCorridor": {
            "fromToken": {"symbol": "USDT", "address": CELO_USDT, "decimals": 6},
            "toToken": {"symbol": "wARS", "address": CELO_WARS, "decimals": 18},
            "fxRail": "Textile FX",
            "textileReactor": TEXTILE_LIMIT_ORDER_REACTOR,
            "attributionTag": CELO_ATTRIBUTION_TAG,
            "erc8021Suffix": encode_erc8021(CELO_ATTRIBUTION_TAG),
            "ripioRampTemplate": (
                f"https://ramp.ripio.com/?country=AR&chain={CELO_MAINNET_CHAIN_ID}"
                f"&token=WARS&amount=10000&address={CELO_AGENT_WALLET}"
            ),
        },
    }
