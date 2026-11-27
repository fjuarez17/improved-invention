"""Tests for the separated Celo Human Narrative Verification & Data-UBI endpoints."""

import sys
from pathlib import Path

import pytest
from eth_account import Account
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import main, narrative_celo  # noqa: E402

ALICE = Account.from_key("0x" + "33" * 32)
ALICE_SYBIL = Account.from_key("0x" + "44" * 32)
BOB = Account.from_key("0x" + "55" * 32)


@pytest.fixture
def celo_client(monkeypatch, tmp_path):
    monkeypatch.setattr(narrative_celo, "NARRATIVE_STATE_FILE", tmp_path / "celo-state.json")
    narrative_celo.narratives.clear()
    narrative_celo.used_x402_payments.clear()
    narrative_celo.dividend_pool.update(
        totalRevenueUsdt=0.0, distributedUsdt=0.0, x402Purchases=0
    )
    return TestClient(main.app)


def _valid_submission():
    return {
        "user": ALICE.address,
        "agentId": 101,
        "humanNullifier": "nullifier-human-alice",
        "consentConfirmed": True,
        "claimSummary": "Viral post afirma que el subsidio energético cayó 80% en noviembre.",
        "claimUrl": "https://x.com/ejemplo/status/123456789",
        "primarySourceUrl": "https://www.boletinoficial.gob.ar/detalleAviso/primera/12345",
        "omissionOrContrast": (
            "La resolución oficial publicada en el Boletín Oficial muestra un ajuste del 18% "
            "para usuarios N1 y mantiene sin cambios el bloque N2, contradiciendo el 80% viral."
        ),
        "verdictType": "contradiction",
    }


def test_celo_status_exposes_agent_wallet_tag_and_corridor(celo_client):
    res = celo_client.get("/celo/status")
    assert res.status_code == 200
    body = res.json()
    assert body["chainId"] == 42220
    assert body["attributionTag"] == "celo_22457cbb8899"
    assert body["erc8021Suffix"] == (
        "0x63656c6f5f323234353763626238383939110080218021802180218021802180218021"
    )
    assert body["agentWallet"] == "0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554"
    assert body["tokens"]["wARS"] == "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D"


def test_narrative_requires_explicit_consent_and_independent_primary_source(celo_client):
    no_consent = _valid_submission()
    no_consent["consentConfirmed"] = False
    assert celo_client.post("/celo/narratives/submit", json=no_consent).status_code == 400

    same_url = _valid_submission()
    same_url["primarySourceUrl"] = same_url["claimUrl"]
    assert celo_client.post("/celo/narratives/submit", json=same_url).status_code == 400


def test_cross_validation_blocks_sybil_and_unlocks_x402_data_ubi_dividends(celo_client):
    # 1. Alice submits primary-source narrative audit
    sub = celo_client.post("/celo/narratives/submit", json=_valid_submission())
    assert sub.status_code == 200
    cid = sub.json()["cid"]
    assert sub.json()["status"] == "pending_cross_check"

    # 2. Alice tries to self-endorse from a SECOND wallet with same Self humanNullifier -> 409
    sybil = celo_client.post(
        f"/celo/narratives/{cid}/endorse",
        json={
            "user": ALICE_SYBIL.address,
            "agentId": 102,
            "humanNullifier": "nullifier-human-alice",
            "consentConfirmed": True,
            "verificationNote": "Confirmo el boletín oficial desde otra wallet.",
        },
    )
    assert sybil.status_code == 409

    # 3. Independent human Bob endorses -> narrative becomes verified
    ok = celo_client.post(
        f"/celo/narratives/{cid}/endorse",
        json={
            "user": BOB.address,
            "agentId": 201,
            "humanNullifier": "nullifier-human-bob",
            "consentConfirmed": True,
            "verificationNote": "Verifiqué la resolución en el Boletín Oficial y coincide.",
        },
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "verified"

    # 4. Buyer without Self Agent ID / x402 payment receives HTTP 402 with Celo USDT details
    unpaid = celo_client.get("/celo/narratives/feed")
    assert unpaid.status_code == 402
    req = unpaid.json()["accepts"][0]
    assert req["network"] == "celo"
    assert req["asset"] == "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"
    assert req["payTo"] == "0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554"
    assert req["attributionTag"] == "celo_22457cbb8899"

    # 5. Verified buyer pays via x402 -> unlocks verified narrative & funds Data-UBI pool
    paid = celo_client.get(
        "/celo/narratives/feed",
        headers={
            "X-Self-Agent-Id": "9822",
            "X-Payment": "0xtxhash-celo-usdt-0001",
        },
    )
    assert paid.status_code == 200
    assert len(paid.json()["verifiedNarratives"]) == 1
    assert paid.json()["verifiedNarratives"][0]["uniqueHumanVerifiers"] == 2

    # Replay of same x402 payment -> 409
    replay = celo_client.get(
        "/celo/narratives/feed",
        headers={
            "X-Self-Agent-Id": "9822",
            "X-Payment": "0xtxhash-celo-usdt-0001",
        },
    )
    assert replay.status_code == 409

    # 6. Insolvency-proof Data-UBI splits 0.25 USDT across 2 active verified humans (Alice + Bob)
    div = celo_client.get("/celo/dividends").json()
    assert div["activeVerifiedHumans"] == 2
    assert div["distributableUsdt"] == 0.25
    assert div["perHumanDividendUsdt"] == 0.125
    assert div["settlementCorridor"]["toToken"]["symbol"] == "wARS"
