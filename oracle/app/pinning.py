"""Publishing the reasoning trace so the CID in the event points at something.

A CID nobody stores proves nothing. When a pinning backend is configured the trace
is uploaded and the returned CID goes on-chain; otherwise the deterministic
stand-in is used and the response says so, so the demo never claims IPFS.
"""

import hashlib
import json
import os

import httpx

PINATA_JWT = os.environ.get("PINATA_JWT", "")
PINATA_URL = "https://api.pinata.cloud/pinning/pinJSONToIPFS"
IPFS_API_URL = os.environ.get("IPFS_API_URL", "")  # e.g. http://127.0.0.1:5001
PIN_TIMEOUT = float(os.environ.get("ORACLE_PIN_TIMEOUT", "20"))
GATEWAY = os.environ.get("IPFS_GATEWAY", "https://ipfs.io/ipfs")


def deterministic_cid(text: str) -> str:
    """Reproducible stand-in with CID shape; identical to the BNB agent's output."""
    return f"bafy{hashlib.sha256(text.encode()).hexdigest()[:46]}"


def pinning_enabled() -> bool:
    return bool(PINATA_JWT or IPFS_API_URL)


def trace_document(reasoning: str) -> dict:
    """Only the trace: the CID must depend on the reasoning alone, or the same text
    resubmitted by another wallet would get a fresh CID and be paid twice."""
    return {"protocol": "CalchAI Proof of Reasoning", "reasoning": reasoning}


def pin_json_document(document: dict) -> tuple[str, bool]:
    """Pins an arbitrary JSON document directly (used by HumanSignal on Celo)."""
    serialized = json.dumps(document, sort_keys=True, ensure_ascii=False)
    try:
        if PINATA_JWT:
            response = httpx.post(
                PINATA_URL,
                json={"pinataContent": document},
                headers={"Authorization": f"Bearer {PINATA_JWT}"},
                timeout=PIN_TIMEOUT,
            )
            response.raise_for_status()
            return response.json()["IpfsHash"], True
        if IPFS_API_URL:
            response = httpx.post(
                f"{IPFS_API_URL.rstrip('/')}/api/v0/add",
                files={"file": ("signal.json", serialized.encode())},
                timeout=PIN_TIMEOUT,
            )
            response.raise_for_status()
            return response.json()["Hash"], True
    except (httpx.HTTPError, KeyError, ValueError):
        pass
    return deterministic_cid(serialized), False


def pin_trace(reasoning: str) -> tuple[str, bool]:
    """Returns (cid, pinned). Falls back to the deterministic CID on any failure."""
    cid, pinned = pin_json_document(trace_document(reasoning))
    if not pinned:
        return deterministic_cid(reasoning), False
    return cid, True


def gateway_url(cid: str, pinned: bool) -> str | None:
    return f"{GATEWAY.rstrip('/')}/{cid}" if pinned else None
