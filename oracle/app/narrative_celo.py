"""HumanSignal on Celo — Red-Team hardened Pay-on-Query engine.

Core guarantees:
1. Structured epistemic types: `direct_observation`, `source_contrast`, or `hypothesis`.
2. Privacy-preserving IPFS schema: raw `humanNullifier` is NEVER stored in IPFS JSON;
   only a rotating salted `epochCommitment` is published, plus a PII/location leak check.
3. Multi-layer audit without a "Ministry of Truth":
   - Signals start in `PENDING` (non-monetizable).
   - Independent Self-verified human corroboration promotes to `ELIGIBLE`.
   - Adversarial challenge with counter-source moves to `CHALLENGED` (ineligible for payout).
4. Pay-on-Query via x402 (USDt) + Self Agent ID:
   - Only signals actually selected/cited in a paid x402 query earn royalties.
   - Unused or challenged signals cost $0 (no write-to-earn, no flat dilution).
   - Royalties accumulate per humanNullifier for batch Textile FX (USDt -> wARS 18 dec)
     and pull-claim in `HumanSignalEscrow.sol`.
"""

import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Header, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from web3 import Web3

from .celo_store import CeloStateStore
from .pinning import gateway_url, pin_json_document

CELO_MAINNET_CHAIN_ID = 42220
CELO_RPC_URL = os.environ.get("CELO_RPC_URL", "https://forno.celo.org")
CELO_X402_FACILITATOR_URL = os.environ.get(
    "CELO_X402_FACILITATOR_URL", "https://api.x402.celo.org"
).rstrip("/")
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
CELO_VERIFY_ONCHAIN = os.environ.get("CELO_VERIFY_ONCHAIN", "false").lower() == "true"
EPOCH_SALT = os.environ.get("HUMANSIGNAL_EPOCH_SALT", "humansignal-celo-epoch-salt-v1")
ERC8021_MARKER = "8021" * 8

SELF_REGISTRY_ABI = [
    {"name": "ownerOf", "type": "function", "stateMutability": "view", "inputs": [{"name": "agentId", "type": "uint256"}], "outputs": [{"type": "address"}]},
    {"name": "hasHumanProof", "type": "function", "stateMutability": "view", "inputs": [{"name": "agentId", "type": "uint256"}], "outputs": [{"type": "bool"}]},
    {"name": "isProofFresh", "type": "function", "stateMutability": "view", "inputs": [{"name": "agentId", "type": "uint256"}], "outputs": [{"type": "bool"}]},
    {"name": "getHumanNullifier", "type": "function", "stateMutability": "view", "inputs": [{"name": "agentId", "type": "uint256"}], "outputs": [{"type": "uint256"}]},
]

ROOT = Path(__file__).resolve().parents[1]
NARRATIVE_STATE_FILE = Path(
    os.environ.get("CELO_NARRATIVE_STATE_FILE", ROOT / "celo-signals-state.json")
)

state_store = CeloStateStore()
router = APIRouter(prefix="/celo", tags=["celo-humansignal"])

# Concurrent DB-backed state (Supabase Postgres when configured, SQLite WAL by default).
narratives: dict[str, dict] = {}
used_x402_payments: set[str] = set()
claimable_usdt_by_nullifier: dict[str, float] = {}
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


def current_epoch_id() -> str:
    now = datetime.now(timezone.utc)
    return f"{now.year}-W{now.isocalendar().week:02d}"


def epoch_commitment(nullifier: str, epoch_id: str) -> str:
    """Rotating per-epoch pseudonym for IPFS so raw humanNullifier is never exposed."""
    digest = hashlib.sha256(f"{epoch_id}:{nullifier}:{EPOCH_SALT}".encode()).hexdigest()
    return f"epc_{digest[:24]}"


def detect_pii_warnings(text: str) -> list[str]:
    """Lightweight privacy check to warn contributors before leaking personal data."""
    warnings: list[str] = []
    if re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text):
        warnings.append("posible correo electrónico")
    if re.search(r"\b(?:\+?54\s?9?\s?)?(?:11|\d{3,4})[\s-]?\d{3,4}[\s-]?\d{4}\b", text):
        warnings.append("posible número de teléfono")
    if re.search(r"\b\d{2}\.?\d{3}\.?\d{3}\b", text):
        warnings.append("posible número de DNI")
    return warnings


def _valid_http_url(url: str) -> bool:
    try:
        parsed = urlparse(url.strip())
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def _verify_self_agent_onchain(agent_id: int, expected_wallet: str | None = None) -> tuple[bool, str, str | None]:
    """Verifies Self Agent ID on Celo Mainnet when CELO_VERIFY_ONCHAIN=true."""
    if not CELO_VERIFY_ONCHAIN:
        return True, "", None
    try:
        w3 = Web3(Web3.HTTPProvider(CELO_RPC_URL))
        reg = w3.eth.contract(
            address=Web3.to_checksum_address(CELO_SELF_REGISTRY),
            abi=SELF_REGISTRY_ABI,
        )
        if expected_wallet:
            owner = reg.functions.ownerOf(agent_id).call()
            if owner.lower() != expected_wallet.lower():
                return False, "wallet does not own Self Agent ID on Celo", None
        if not reg.functions.hasHumanProof(agent_id).call():
            return False, "Self Agent ID lacks human proof", None
        if not reg.functions.isProofFresh(agent_id).call():
            return False, "Self human proof expired", None
        nullifier = str(reg.functions.getHumanNullifier(agent_id).call())
        if nullifier == "0":
            return False, "Self registry returned zero nullifier", None
        return True, "", nullifier
    except Exception as exc:
        return False, f"on-chain Self verification failed: {exc}", None


def _settle_x402_via_facilitator(payment_header: str, payment_requirements: dict) -> tuple[bool, str, str | None]:
    """Verifies and settles an x402 payment through Celo's native facilitator (api.x402.celo.org).

    Per Celo DevRel guidance, the Self Agent ID track requires at least one payment settled
    through api.x402.celo.org with the `builder-code` extension so attribution is preserved.
    """
    if not CELO_VERIFY_ONCHAIN:
        return True, "", payment_header
    try:
        try:
            payment_payload = json.loads(payment_header)
        except ValueError:
            payment_payload = payment_header
        body = {
            "x402Version": 2,
            "paymentPayload": payment_payload,
            "paymentRequirements": payment_requirements,
        }
        headers = {}
        x402_api_key = os.environ.get("X402_API_KEY", "").strip()
        if x402_api_key:
            headers["X-API-Key"] = x402_api_key

        verify_res = httpx.post(
            f"{CELO_X402_FACILITATOR_URL}/verify", json=body, headers=headers, timeout=20.0
        )
        verify_res.raise_for_status()
        verify_data = verify_res.json()
        if not verify_data.get("isValid"):
            return False, f"facilitator rejected payment: {verify_data.get('invalidReason', 'unknown')}", None

        settle_res = httpx.post(
            f"{CELO_X402_FACILITATOR_URL}/settle", json=body, headers=headers, timeout=30.0
        )
        settle_res.raise_for_status()
        settle_data = settle_res.json()
        if not settle_data.get("success", True):
            return False, f"facilitator settle failed: {settle_data.get('errorReason', 'unknown')}", None
        return True, "", settle_data.get("transaction") or settle_data.get("txHash")
    except Exception as exc:
        return False, f"x402 facilitator ({CELO_X402_FACILITATOR_URL}) error: {exc}", None


def _save_narrative_state() -> None:
    state_store.save_all(
        narratives=narratives,
        used_payments=used_x402_payments,
        claimable_by_nullifier=claimable_usdt_by_nullifier,
        dividend_pool=dividend_pool,
    )


def _load_narrative_state() -> None:
    data = state_store.load_all()
    narratives.update(data.get("narratives") or {})
    used_x402_payments.update(data.get("usedX402Payments") or [])
    claimable_usdt_by_nullifier.update(data.get("claimableUsdtByNullifier") or {})
    pool = data.get("dividendPool") or {}
    dividend_pool["totalRevenueUsdt"] = float(pool.get("totalRevenueUsdt", 0.0))
    dividend_pool["distributedUsdt"] = float(pool.get("distributedUsdt", 0.0))
    dividend_pool["x402Purchases"] = int(pool.get("x402Purchases", 0))


_load_narrative_state()


GENERIC_LLM_PHRASES = (
    "en conclusión, es importante destacar",
    "como modelo de lenguaje",
    "as an ai language model",
    "in conclusion, it is important to note",
    "en resumen, podemos concluir que",
)


def _word_shingles(text: str, k: int = 3) -> set[tuple[str, ...]]:
    words = re.findall(r"[a-zA-ZáéíóúñÁÉÍÓÚÑ0-9]+", text.lower())
    if len(words) < k:
        return {tuple(words)} if words else set()
    return {tuple(words[i : i + k]) for i in range(len(words) - k + 1)}


def check_originality(text: str) -> tuple[bool, str]:
    """Rejects generic LLM boilerplate and near-duplicate copies of existing signals."""
    lowered = text.lower()
    for phrase in GENERIC_LLM_PHRASES:
        if phrase in lowered:
            return False, f"generic LLM boilerplate detected ('{phrase}')"
    cand = _word_shingles(text)
    if not cand:
        return False, "content lacks meaningful tokens"
    for existing in narratives.values():
        prev = _word_shingles(existing.get("omissionOrContrast", ""))
        if not prev:
            continue
        jaccard = len(cand & prev) / max(1, len(cand | prev))
        if jaccard >= 0.72:
            return False, f"near-duplicate of existing signal {existing['cid']} (similarity {jaccard:.2f})"
    return True, ""


def _relevance_score(signal: dict, query_text: str) -> float:
    q_tokens = set(re.findall(r"[a-zA-ZáéíóúñÁÉÍÓÚÑ0-9]{3,}", query_text.lower()))
    if not q_tokens:
        return 1.0
    haystack = " ".join([signal["topic"], signal["claimSummary"], signal["omissionOrContrast"]]).lower()
    s_tokens = set(re.findall(r"[a-zA-ZáéíóúñÁÉÍÓÚÑ0-9]{3,}", haystack))
    return len(q_tokens & s_tokens) / len(q_tokens)


def _eligible_signals(
    topic: str | None = None,
    region: str | None = None,
    usage: str | None = "consultation",
) -> list[dict]:
    scored: list[tuple[float, dict]] = []
    for n in narratives.values():
        if n["status"] not in ("ELIGIBLE", "MONETIZED"):
            continue
        if usage is not None:
            perms = n.get("permissions") or {"consultation": True, "training": False, "redistribution": False}
            if not perms.get(usage, False):
                continue
        if region and region.lower() not in n["region"].lower():
            continue
        score = _relevance_score(n, topic) if topic else 1.0
        if topic and score <= 0.0:
            continue
        scored.append((score, n))
    scored.sort(key=lambda pair: (-pair[0], -pair[1]["createdAt"]))
    return [item for _, item in scored]


class SignalPermissions(BaseModel):
    consultation: bool = True
    training: bool = False
    redistribution: bool = False


class SignalSubmission(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    consentConfirmed: bool
    signalType: Literal[
        "direct_observation", "source_contrast", "hypothesis", "interpretive_criterion"
    ] = "source_contrast"
    topic: str = "general"
    region: str = "AR"
    claimSummary: str
    claimUrl: str
    primarySourceUrl: str
    evidenceRefs: list[str] = Field(default_factory=list)
    omissionOrContrast: str
    confidence: Literal["low", "medium", "high"] = "medium"
    permissions: SignalPermissions = Field(default_factory=SignalPermissions)
    verdictType: Literal["contradiction", "omission", "corroborated"] = "omission"


class SignalPermissionsUpdate(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    permissions: SignalPermissions


class SignalEndorsement(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    consentConfirmed: bool
    verificationNote: str


class SignalChallenge(BaseModel):
    user: str
    agentId: int
    humanNullifier: str
    consentConfirmed: bool
    counterSourceUrl: str
    reason: str


@router.get("/status")
def celo_status():
    eligible_count = sum(1 for n in narratives.values() if n["status"] in ("ELIGIBLE", "MONETIZED"))
    challenged_count = sum(1 for n in narratives.values() if n["status"] == "CHALLENGED")
    return {
        "project": "HumanSignal — Pay-on-Query Human Signal & wARS Royalties on Celo",
        "network": "celo",
        "chainId": CELO_MAINNET_CHAIN_ID,
        "verifyOnchain": CELO_VERIFY_ONCHAIN,
        "agentWallet": CELO_AGENT_WALLET,
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "erc8021Suffix": encode_erc8021(CELO_ATTRIBUTION_TAG),
        "selfRegistry": CELO_SELF_REGISTRY,
        "tokens": {"USDT": CELO_USDT, "wARS": CELO_WARS},
        "textileReactor": TEXTILE_LIMIT_ORDER_REACTOR,
        "x402PriceUsdt": X402_PRICE_USDT,
        "minEndorsements": MIN_ENDORSEMENTS,
        "signalsTotal": len(narratives),
        "signalsEligible": eligible_count,
        "signalsChallenged": challenged_count,
        "storageBackend": state_store.backend,
        "claimableHumans": len(claimable_usdt_by_nullifier),
        "totalRevenueUsdt": dividend_pool["totalRevenueUsdt"],
    }


@router.post("/narratives/submit")
@router.post("/signals/submit")
def submit_signal(body: SignalSubmission):
    if not Web3.is_address(body.user):
        return JSONResponse({"error": "invalid user wallet address"}, status_code=400)
    if not body.consentConfirmed:
        return JSONResponse(
            {"error": "explicit transparent operator consent (consentConfirmed=true) is required"},
            status_code=400,
        )
    if body.agentId <= 0 or not body.humanNullifier.strip():
        return JSONResponse(
            {"error": "Self Agent ID (agentId) and humanNullifier are required"},
            status_code=400,
        )

    ok_self, self_err, onchain_nullifier = _verify_self_agent_onchain(body.agentId, body.user)
    if not ok_self:
        return JSONResponse({"error": self_err}, status_code=403)
    resolved_nullifier = onchain_nullifier or body.humanNullifier.strip()

    if not _valid_http_url(body.claimUrl) or not _valid_http_url(body.primarySourceUrl):
        return JSONResponse(
            {"error": "valid public claimUrl and primarySourceUrl (http/https) are required"},
            status_code=400,
        )
    if body.claimUrl.strip().rstrip("/") == body.primarySourceUrl.strip().rstrip("/"):
        return JSONResponse(
            {"error": "primarySourceUrl must be an independent source, not the same URL"},
            status_code=400,
        )
    if len(body.claimSummary.strip()) < 20 or len(body.omissionOrContrast.strip()) < 40:
        return JSONResponse(
            {"error": "claimSummary (>=20 chars) and structured content (>=40 chars) required"},
            status_code=400,
        )

    is_original, orig_err = check_originality(body.omissionOrContrast.strip())
    if not is_original:
        return JSONResponse({"error": f"originality filter rejected signal: {orig_err}"}, status_code=422)

    pii_warnings = detect_pii_warnings(f"{body.claimSummary} {body.omissionOrContrast}")
    epoch_id = current_epoch_id()
    author_comm = epoch_commitment(resolved_nullifier, epoch_id)

    clean_evidence_refs = [u.strip() for u in body.evidenceRefs if _valid_http_url(u)]
    perms_dict = body.permissions.model_dump()

    # Privacy guarantee: raw humanNullifier is NEVER included in the public IPFS document.
    ipfs_document = {
        "protocol": "HumanSignal-Celo-v1",
        "version": 1,
        "signalType": body.signalType,
        "topic": body.topic.strip(),
        "region": body.region.strip(),
        "epochId": epoch_id,
        "authorCommitment": author_comm,
        "claimSummary": body.claimSummary.strip(),
        "claimUrl": body.claimUrl.strip(),
        "primarySourceUrl": body.primarySourceUrl.strip(),
        "evidenceRefs": clean_evidence_refs,
        "confidence": body.confidence,
        "permissions": perms_dict,
        "content": body.omissionOrContrast.strip(),
    }
    cid, pinned = pin_json_document(ipfs_document)
    if cid in narratives:
        return JSONResponse({"error": "signal already submitted (duplicate CID)", "cid": cid}, status_code=409)

    record = {
        "cid": cid,
        "version": 1,
        "cidPinned": pinned,
        "cidUrl": gateway_url(cid, pinned),
        "signalType": body.signalType,
        "topic": body.topic.strip(),
        "region": body.region.strip(),
        "epochId": epoch_id,
        "authorCommitment": author_comm,
        "authorWallet": Web3.to_checksum_address(body.user),
        "authorAgentId": body.agentId,
        "authorNullifier": resolved_nullifier,  # kept private in oracle state, never in IPFS
        "claimSummary": body.claimSummary.strip(),
        "claimUrl": body.claimUrl.strip(),
        "primarySourceUrl": body.primarySourceUrl.strip(),
        "evidenceRefs": clean_evidence_refs,
        "confidence": body.confidence,
        "permissions": perms_dict,
        "omissionOrContrast": body.omissionOrContrast.strip(),
        "endorserNullifiers": [],
        "challenges": [],
        "queryCitations": 0,
        "status": "PENDING",
        "createdAt": int(time.time()),
    }
    narratives[cid] = record
    _save_narrative_state()
    return {
        "accepted": True,
        "cid": cid,
        "cidPinned": pinned,
        "cidUrl": record["cidUrl"],
        "epochId": epoch_id,
        "authorCommitment": author_comm,
        "status": record["status"],
        "piiWarnings": pii_warnings,
        "endorsementsNeeded": MIN_ENDORSEMENTS,
    }


@router.post("/narratives/{cid}/endorse")
@router.post("/signals/{cid}/endorse")
def endorse_signal(cid: str, body: SignalEndorsement):
    record = narratives.get(cid)
    if record is None:
        return JSONResponse({"error": "signal CID not found"}, status_code=404)
    if record["status"] == "CHALLENGED":
        return JSONResponse({"error": "challenged signal cannot be endorsed"}, status_code=409)
    if not Web3.is_address(body.user) or not body.consentConfirmed:
        return JSONResponse({"error": "valid wallet and explicit consent required"}, status_code=400)
    if body.agentId <= 0 or not body.humanNullifier.strip():
        return JSONResponse({"error": "Self Agent ID and humanNullifier required"}, status_code=400)

    ok_self, self_err, onchain_nullifier = _verify_self_agent_onchain(body.agentId, body.user)
    if not ok_self:
        return JSONResponse({"error": self_err}, status_code=403)
    nullifier = onchain_nullifier or body.humanNullifier.strip()

    if nullifier == record["authorNullifier"]:
        return JSONResponse(
            {"error": "anti-Sybil: author's humanNullifier cannot self-endorse"},
            status_code=409,
        )
    if nullifier in record["endorserNullifiers"]:
        return JSONResponse({"error": "humanNullifier already endorsed this signal"}, status_code=409)
    # Anti-collusion ring guard: block reciprocal endorsements (A<->B) within the same epoch
    for other in narratives.values():
        if (
            other.get("epochId") == record.get("epochId")
            and other.get("authorNullifier") == nullifier
            and record["authorNullifier"] in other.get("endorserNullifiers", [])
        ):
            return JSONResponse(
                {"error": "anti-collusion: reciprocal endorsement ring blocked in same epoch"},
                status_code=409,
            )
    if len(body.verificationNote.strip()) < 15:
        return JSONResponse({"error": "verificationNote (>=15 chars) required"}, status_code=400)

    record["endorserNullifiers"].append(nullifier)
    if len(record["endorserNullifiers"]) >= MIN_ENDORSEMENTS:
        record["status"] = "ELIGIBLE"
    _save_narrative_state()
    return {
        "endorsed": True,
        "cid": cid,
        "status": record["status"],
        "endorsementCount": len(record["endorserNullifiers"]),
    }


@router.post("/signals/{cid}/challenge")
def challenge_signal(cid: str, body: SignalChallenge):
    """Adversarial challenge with counter-evidence moves a signal to CHALLENGED ($0 payout)."""
    record = narratives.get(cid)
    if record is None:
        return JSONResponse({"error": "signal CID not found"}, status_code=404)
    if not Web3.is_address(body.user) or not body.consentConfirmed:
        return JSONResponse({"error": "valid wallet and explicit consent required"}, status_code=400)
    if not _valid_http_url(body.counterSourceUrl) or len(body.reason.strip()) < 20:
        return JSONResponse(
            {"error": "counterSourceUrl (http/https) and reason (>=20 chars) required"},
            status_code=400,
        )
    if body.agentId <= 0 or not body.humanNullifier.strip():
        return JSONResponse({"error": "Self Agent ID and humanNullifier required"}, status_code=400)
    ok_self, self_err, onchain_nullifier = _verify_self_agent_onchain(body.agentId, body.user)
    if not ok_self:
        return JSONResponse({"error": self_err}, status_code=403)
    nullifier = onchain_nullifier or body.humanNullifier.strip()
    if not nullifier or nullifier == record["authorNullifier"]:
        return JSONResponse({"error": "independent humanNullifier required to challenge"}, status_code=409)

    record["challenges"].append(
        {
            "challengerCommitment": epoch_commitment(nullifier, current_epoch_id()),
            "counterSourceUrl": body.counterSourceUrl.strip(),
            "reason": body.reason.strip(),
            "timestamp": int(time.time()),
        }
    )
    record["status"] = "CHALLENGED"
    _save_narrative_state()
    return {"challenged": True, "cid": cid, "status": record["status"]}


@router.post("/signals/{cid}/permissions")
def update_signal_permissions(cid: str, body: SignalPermissionsUpdate):
    """Updates or revokes usage permissions for future queries (does not erase prior deliveries)."""
    record = narratives.get(cid)
    if not record:
        return JSONResponse({"error": "signal CID not found"}, status_code=404)
    if not Web3.is_address(body.user):
        return JSONResponse({"error": "invalid wallet address"}, status_code=400)
    ok_self, self_err, onchain_nullifier = _verify_self_agent_onchain(body.agentId, body.user)
    if not ok_self:
        return JSONResponse({"error": self_err}, status_code=403)
    resolved_nullifier = onchain_nullifier or body.humanNullifier.strip()
    if resolved_nullifier != record["authorNullifier"]:
        return JSONResponse({"error": "only the original rights holder can update permissions"}, status_code=403)

    record["permissions"] = body.permissions.model_dump()
    record["version"] = int(record.get("version", 1)) + 1
    _save_narrative_state()
    return {
        "updated": True,
        "cid": cid,
        "version": record["version"],
        "permissions": record["permissions"],
        "revocationScope": "future_queries_only",
    }


@router.get("/narratives/feed")
@router.get("/signals/query")
def x402_pay_on_query(
    topic: str | None = Query(default=None),
    region: str | None = Query(default=None),
    usage: Literal["consultation", "training", "redistribution"] = Query(default="consultation"),
    x_self_agent_id: str | None = Header(default=None, alias="X-Self-Agent-Id"),
    x_payment: str | None = Header(default=None, alias="X-Payment"),
):
    """Pay-on-Query x402 v2 endpoint using Celo's native facilitator (api.x402.celo.org)."""
    erc8021_suffix = encode_erc8021(CELO_ATTRIBUTION_TAG)
    payment_requirements = {
        "x402Version": 2,
        "scheme": "exact",
        "network": f"eip155:{CELO_MAINNET_CHAIN_ID}",
        "facilitatorUrl": CELO_X402_FACILITATOR_URL,
        "asset": CELO_USDT,
        "amount": str(int(round(X402_PRICE_USDT * 1_000_000))),
        "priceUsdt": X402_PRICE_USDT,
        "payTo": CELO_AGENT_WALLET,
        "extra": {
            "name": "Tether USD",
            "version": "1",
            "assetTransferMethod": "eip3009",
        },
        "extensions": {
            "builder-code": {
                "info": {
                    "code": CELO_ATTRIBUTION_TAG,
                    "dataSuffix": erc8021_suffix,
                }
            }
        },
        "selfAgentIdRequired": True,
        "selfRegistry": CELO_SELF_REGISTRY,
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "erc8021Suffix": erc8021_suffix,
    }

    if not x_self_agent_id or not x_self_agent_id.strip().isdigit():
        return JSONResponse(
            {
                "error": "Self Agent ID (X-Self-Agent-Id) and x402 USDt payment required",
                "x402Version": 2,
                "accepts": [payment_requirements],
                "extensions": payment_requirements["extensions"],
            },
            status_code=402,
        )
    if not x_payment or len(x_payment.strip()) < 10:
        return JSONResponse(
            {
                "error": "x402 USDt payment proof (X-Payment) required",
                "x402Version": 2,
                "accepts": [payment_requirements],
                "extensions": payment_requirements["extensions"],
            },
            status_code=402,
        )

    buyer_agent_id = int(x_self_agent_id.strip())
    ok_buyer, buyer_err, _ = _verify_self_agent_onchain(buyer_agent_id)
    if not ok_buyer:
        return JSONResponse({"error": f"buyer Self Agent ID invalid: {buyer_err}"}, status_code=403)

    payment_key = x_payment.strip()
    if payment_key in used_x402_payments:
        return JSONResponse({"error": "x402 payment already consumed (replay rejected)"}, status_code=409)

    selected = _eligible_signals(topic=topic, region=region, usage=usage)
    if not selected:
        any_matching = _eligible_signals(topic=topic, region=region, usage=None)
        if any_matching:
            return JSONResponse(
                {
                    "error": f"usage '{usage}' not permitted by signal rights holders",
                    "usage": usage,
                    "matchingSignals": len(any_matching),
                },
                status_code=403,
            )

    ok_pay, pay_err, settlement_tx = _settle_x402_via_facilitator(payment_key, payment_requirements)
    if not ok_pay:
        return JSONResponse({"error": pay_err}, status_code=402)

    used_x402_payments.add(payment_key)
    dividend_pool["totalRevenueUsdt"] = round(dividend_pool["totalRevenueUsdt"] + X402_PRICE_USDT, 6)
    dividend_pool["x402Purchases"] += 1

    # Pay-on-Query attribution: credit ONLY the humans whose signals were selected in THIS query.
    cited_nullifiers: list[str] = []
    for sig in selected:
        sig["queryCitations"] += 1
        sig["status"] = "MONETIZED"
        cited_nullifiers.append(sig["authorNullifier"])
        cited_nullifiers.extend(sig["endorserNullifiers"])

    per_citation_usdt = round(X402_PRICE_USDT / len(cited_nullifiers), 6) if cited_nullifiers else 0.0
    for nullifier in cited_nullifiers:
        claimable_usdt_by_nullifier[nullifier] = round(
            claimable_usdt_by_nullifier.get(nullifier, 0.0) + per_citation_usdt, 6
        )

    _save_narrative_state()
    public_signals = [
        {
            "cid": s["cid"],
            "version": s.get("version", 1),
            "cidPinned": s["cidPinned"],
            "cidUrl": s["cidUrl"],
            "signalType": s["signalType"],
            "topic": s["topic"],
            "region": s["region"],
            "epochId": s["epochId"],
            "authorCommitment": s["authorCommitment"],
            "claimSummary": s["claimSummary"],
            "claimUrl": s["claimUrl"],
            "primarySourceUrl": s["primarySourceUrl"],
            "evidenceRefs": s.get("evidenceRefs", []),
            "confidence": s.get("confidence", "medium"),
            "permissions": s.get("permissions", {"consultation": True, "training": False, "redistribution": False}),
            "content": s["omissionOrContrast"],
            "uniqueHumanVerifiers": 1 + len(s["endorserNullifiers"]),
            "queryCitations": s["queryCitations"],
        }
        for s in selected
    ]
    return {
        "paidUsdt": X402_PRICE_USDT,
        "usage": usage,
        "facilitatorUrl": CELO_X402_FACILITATOR_URL,
        "settlementTransaction": settlement_tx,
        "buyerAgentId": buyer_agent_id,
        "attributionTag": CELO_ATTRIBUTION_TAG,
        "signals": public_signals,
        "verifiedNarratives": public_signals,
        "creditedRecipients": len(set(cited_nullifiers)),
    }


@router.get("/dividends")
def pay_on_query_royalties():
    """Returns Pay-on-Query escrow readiness & batch Textile FX (USDt -> wARS 18 dec) corridor."""
    total_claimable = round(sum(claimable_usdt_by_nullifier.values()), 6)
    return {
        "model": "Pay-on-Query royalties (unused/challenged signals earn $0; pull-claim in wARS)",
        "totalRevenueUsdt": dividend_pool["totalRevenueUsdt"],
        "totalClaimableUsdt": total_claimable,
        "x402Purchases": dividend_pool["x402Purchases"],
        "claimableHumans": len(claimable_usdt_by_nullifier),
        "settlementCorridor": {
            "fromToken": {"symbol": "USDT", "address": CELO_USDT, "decimals": 6},
            "toToken": {"symbol": "wARS", "address": CELO_WARS, "decimals": 18},
            "fxRail": "Textile FX (batch conversion)",
            "textileReactor": TEXTILE_LIMIT_ORDER_REACTOR,
            "escrowContract": "HumanSignalEscrow.sol (pull-claim)",
            "attributionTag": CELO_ATTRIBUTION_TAG,
            "erc8021Suffix": encode_erc8021(CELO_ATTRIBUTION_TAG),
            "ripioRampTemplate": (
                f"https://ramp.ripio.com/?country=AR&chain={CELO_MAINNET_CHAIN_ID}"
                f"&token=WARS&amount=10000&address={CELO_AGENT_WALLET}"
            ),
        },
    }
