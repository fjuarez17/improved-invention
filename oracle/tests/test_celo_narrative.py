"""Tests for HumanSignal Red-Team hardened Pay-on-Query engine on Celo."""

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
CAROL = Account.from_key("0x" + "66" * 32)


@pytest.fixture
def celo_client(monkeypatch, tmp_path):
    monkeypatch.setattr(narrative_celo, "NARRATIVE_STATE_FILE", tmp_path / "celo-signals.json")
    monkeypatch.setattr(narrative_celo, "CELO_VERIFY_ONCHAIN", False)
    narrative_celo.narratives.clear()
    narrative_celo.used_x402_payments.clear()
    narrative_celo.claimable_usdt_by_nullifier.clear()
    narrative_celo.dividend_pool.update(
        totalRevenueUsdt=0.0, distributedUsdt=0.0, x402Purchases=0
    )
    return TestClient(main.app)


def _valid_signal(topic="tarifas", summary_suffix=""):
    return {
        "user": ALICE.address,
        "agentId": 101,
        "humanNullifier": "nullifier-human-alice",
        "consentConfirmed": True,
        "signalType": "source_contrast",
        "topic": topic,
        "region": "AR",
        "claimSummary": f"Cuadro tarifario residencial AMBA noviembre {summary_suffix}".strip(),
        "claimUrl": "https://x.com/ejemplo/status/123456789",
        "primarySourceUrl": "https://www.boletinoficial.gob.ar/detalleAviso/primera/12345",
        "omissionOrContrast": (
            "La resolución oficial publicada en el Boletín Oficial muestra un ajuste del 18% "
            "para usuarios N1 y mantiene sin cambios el bloque N2."
        ),
    }


def test_celo_status_and_pii_warning_without_exposing_raw_nullifier(celo_client):
    res = celo_client.get("/celo/status")
    assert res.status_code == 200
    body = res.json()
    assert body["chainId"] == 42220
    assert body["attributionTag"] == "celo_22457cbb8899"
    assert body["tokens"]["wARS"] == "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D"

    payload = _valid_signal()
    payload["omissionOrContrast"] += " Contactarme en juan@test.com o DNI 35.123.456."
    sub = celo_client.post("/celo/signals/submit", json=payload)
    assert sub.status_code == 200
    data = sub.json()
    assert data["status"] == "PENDING"
    assert data["authorCommitment"].startswith("epc_")
    assert "nullifier-human-alice" not in data["authorCommitment"]
    assert len(data["piiWarnings"]) >= 2


def test_originality_filter_blocks_llm_boilerplate_and_near_duplicates(celo_client):
    llm_slop = _valid_signal(topic="energia")
    llm_slop["omissionOrContrast"] = (
        "En conclusión, es importante destacar que las tarifas podrían subir o bajar según el contexto."
    )
    assert celo_client.post("/celo/signals/submit", json=llm_slop).status_code == 422

    first = celo_client.post("/celo/signals/submit", json=_valid_signal(topic="tarifas", summary_suffix="1"))
    assert first.status_code == 200

    near_copy = _valid_signal(topic="tarifas", summary_suffix="2")
    near_copy["omissionOrContrast"] = (
        "La resolución oficial publicada en el Boletín Oficial muestra un ajuste del 18% "
        "para usuarios N1 y mantiene sin cambios el bloque N2 hoy."
    )
    assert celo_client.post("/celo/signals/submit", json=near_copy).status_code == 422


def test_pay_on_query_credits_only_selected_signals_and_challenged_earns_zero(celo_client):
    # 1. Alice submits two DISTINCT signals: topic="tarifas" and topic="transporte"
    s1 = celo_client.post("/celo/signals/submit", json=_valid_signal(topic="tarifas", summary_suffix="A"))
    sig2 = _valid_signal(topic="transporte", summary_suffix="B")
    sig2["omissionOrContrast"] = (
        "En la terminal de colectivos del corredor norte los tiempos de espera pasaron de 8 a 22 minutos "
        "tras el recorte de frecuencias nocturnas publicado por la secretaría."
    )
    s2 = celo_client.post("/celo/signals/submit", json=sig2)
    cid1, cid2 = s1.json()["cid"], s2.json()["cid"]

    # 2. Anti-Sybil: Alice cannot self-endorse from a second wallet
    sybil = celo_client.post(
        f"/celo/signals/{cid1}/endorse",
        json={
            "user": ALICE_SYBIL.address,
            "agentId": 102,
            "humanNullifier": "nullifier-human-alice",
            "consentConfirmed": True,
            "verificationNote": "Intentando auto-validar desde otra wallet.",
        },
    )
    assert sybil.status_code == 409

    # 3. Bob endorses cid1 -> ELIGIBLE; Carol challenges cid2 -> CHALLENGED ($0)
    ok1 = celo_client.post(
        f"/celo/signals/{cid1}/endorse",
        json={
            "user": BOB.address,
            "agentId": 201,
            "humanNullifier": "nullifier-human-bob",
            "consentConfirmed": True,
            "verificationNote": "Verifiqué la resolución oficial y coincide.",
        },
    )
    assert ok1.status_code == 200
    assert ok1.json()["status"] == "ELIGIBLE"

    # 3b. Reciprocal collusion ring (Alice endorses Bob after Bob endorsed Alice in same epoch) -> 409
    bob_sig = celo_client.post(
        "/celo/signals/submit",
        json={
            "user": BOB.address,
            "agentId": 201,
            "humanNullifier": "nullifier-human-bob",
            "consentConfirmed": True,
            "signalType": "source_contrast",
            "topic": "energia",
            "region": "AR-CBA",
            "claimSummary": "Cuadro tarifario electrico Cordoba noviembre",
            "claimUrl": "https://example.org/energia-cba",
            "primarySourceUrl": "https://www.enre.gov.ar/web/web.nsf/home",
            "omissionOrContrast": "Contraste documental del cuadro tarifario electrico provincial contra resolucion vigente.",
            "verdictType": "omission",
        },
    )
    assert bob_sig.status_code == 200
    collusion = celo_client.post(
        f"/celo/signals/{bob_sig.json()['cid']}/endorse",
        json={
            "user": ALICE.address,
            "agentId": 101,
            "humanNullifier": "nullifier-human-alice",
            "consentConfirmed": True,
            "verificationNote": "Intento de validacion reciproca en la misma epoca.",
        },
    )
    assert collusion.status_code == 409
    assert "reciprocal" in collusion.json()["error"].lower()

    ch2 = celo_client.post(
        f"/celo/signals/{cid2}/challenge",
        json={
            "user": CAROL.address,
            "agentId": 301,
            "humanNullifier": "nullifier-human-carol",
            "consentConfirmed": True,
            "counterSourceUrl": "https://www.argentina.gob.ar/transporte",
            "reason": "La fuente oficial contradice el dato citado en el aporte.",
        },
    )
    assert ch2.status_code == 200
    assert ch2.json()["status"] == "CHALLENGED"

    # 4. Unpaid query -> HTTP 402 v2 with Celo facilitator + builder-code extension + USDT
    unpaid = celo_client.get("/celo/signals/query?topic=tarifas")
    assert unpaid.status_code == 402
    req = unpaid.json()["accepts"][0]
    assert req["x402Version"] == 2
    assert req["network"] == "eip155:42220"
    assert req["facilitatorUrl"] == "https://api.x402.celo.org"
    assert req["asset"] == "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"
    assert req["extensions"]["builder-code"]["info"]["code"] == "celo_22457cbb8899"
    assert req["extensions"]["builder-code"]["info"]["dataSuffix"].endswith(
        "80218021802180218021802180218021"
    )

    # Verify single sendTagged helper appends ERC-8021 to approve and Textile `transactions.swap`
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
    from celoTaggedTx import append_erc8021_suffix
    from runCeloMainnetFlow import LIMIT_ORDER_REACTOR, prepare_textile_tagged_txs

    tagged_approve = append_erc8021_suffix("0x095ea7b300000000", "celo_22457cbb8899")
    assert tagged_approve.endswith("80218021802180218021802180218021")
    # Idempotent: calling twice does not duplicate suffix
    assert append_erc8021_suffix(tagged_approve, "celo_22457cbb8899") == tagged_approve

    mock_rfq = {
        "quoteId": "rfq-test-001",
        "transactions": {
            "swap": {
                "to": LIMIT_ORDER_REACTOR,
                "data": "0x3593564c000000000000000000000000deadbeef",
                "value": "0",
            }
        },
    }
    bundle = prepare_textile_tagged_txs(mock_rfq, "0x095ea7b300000000", "celo_22457cbb8899")
    assert bundle["approve"]["data"].endswith("80218021802180218021802180218021")
    assert bundle["swap"]["to"] == LIMIT_ORDER_REACTOR
    assert bundle["swap"]["data"].endswith("80218021802180218021802180218021")

    # Verify SQLite WAL concurrent store persistence round-trip
    from app.celo_store import CeloStateStore

    reloaded = CeloStateStore().load_all()
    assert cid1 in reloaded["narratives"]
    assert reloaded["narratives"][cid1]["status"] == "ELIGIBLE"

    # 5. Paid Pay-on-Query for topic=tarifas returns ONLY cid1 (never challenged cid2)
    paid = celo_client.get(
        "/celo/signals/query?topic=tarifas",
        headers={"X-Self-Agent-Id": "9822", "X-Payment": "0xtxhash-celo-usdt-0001"},
    )
    assert paid.status_code == 200
    body = paid.json()
    assert len(body["signals"]) == 1
    assert body["signals"][0]["cid"] == cid1
    assert body["signals"][0]["authorCommitment"].startswith("epc_")
    assert "authorNullifier" not in body["signals"][0]

    # 6. Only Alice + Bob (contributors to cid1) earned claimable royalties; Carol = $0
    assert narrative_celo.claimable_usdt_by_nullifier["nullifier-human-alice"] == 0.125
    assert narrative_celo.claimable_usdt_by_nullifier["nullifier-human-bob"] == 0.125
    assert "nullifier-human-carol" not in narrative_celo.claimable_usdt_by_nullifier

    # Replay of same payment rejected
    replay = celo_client.get(
        "/celo/signals/query?topic=tarifas",
        headers={"X-Self-Agent-Id": "9822", "X-Payment": "0xtxhash-celo-usdt-0001"},
    )
    assert replay.status_code == 409

    # 7. Dividends endpoint reports Pay-on-Query escrow + 18-dec wARS corridor
    div = celo_client.get("/celo/dividends").json()
    assert div["claimableHumans"] == 2
    assert div["totalClaimableUsdt"] == 0.25
    assert div["settlementCorridor"]["toToken"]["decimals"] == 18


def test_hku_permissions_reject_training_and_support_author_revocation(celo_client):
    payload = _valid_signal(topic="narrativas", summary_suffix="HKU")
    payload["signalType"] = "interpretive_criterion"
    payload["confidence"] = "high"
    payload["evidenceRefs"] = ["https://universoconsultora.com.ar/delfos"]
    payload["permissions"] = {"consultation": True, "training": False, "redistribution": False}
    payload["omissionOrContrast"] = (
        "La expresión en el hilo es irónica según el uso regional rioplatense y el contexto de la conversación."
    )
    sub = celo_client.post("/celo/signals/submit", json=payload)
    assert sub.status_code == 200
    cid = sub.json()["cid"]

    end = celo_client.post(
        f"/celo/signals/{cid}/endorse",
        json={
            "user": BOB.address,
            "agentId": 201,
            "humanNullifier": "nullifier-human-bob",
            "consentConfirmed": True,
            "verificationNote": "Coincido con la lectura irónica en contexto.",
        },
    )
    assert end.status_code == 200

    # Agent requesting training is rejected with 403 and does NOT consume the x402 payment
    denied = celo_client.get(
        "/celo/signals/query?topic=narrativas&usage=training",
        headers={"X-Self-Agent-Id": "9822", "X-Payment": "0xtxhash-hku-0001"},
    )
    assert denied.status_code == 403
    assert "training" in denied.json()["error"]

    # Same x402 payment succeeds for authorized consultation
    allowed = celo_client.get(
        "/celo/signals/query?topic=narrativas&usage=consultation",
        headers={"X-Self-Agent-Id": "9822", "X-Payment": "0xtxhash-hku-0001"},
    )
    assert allowed.status_code == 200
    sig = allowed.json()["signals"][0]
    assert sig["signalType"] == "interpretive_criterion"
    assert sig["confidence"] == "high"
    assert sig["version"] == 1
    assert sig["permissions"]["training"] is False

    # Non-author cannot revoke permissions
    bad_rev = celo_client.post(
        f"/celo/signals/{cid}/permissions",
        json={
            "user": BOB.address,
            "agentId": 201,
            "humanNullifier": "nullifier-human-bob",
            "permissions": {"consultation": False, "training": False, "redistribution": False},
        },
    )
    assert bad_rev.status_code == 403

    # Author revokes future consultation -> version bumps to 2 and blocks subsequent queries
    rev = celo_client.post(
        f"/celo/signals/{cid}/permissions",
        json={
            "user": ALICE.address,
            "agentId": 101,
            "humanNullifier": "nullifier-human-alice",
            "permissions": {"consultation": False, "training": False, "redistribution": False},
        },
    )
    assert rev.status_code == 200
    assert rev.json()["version"] == 2
    assert rev.json()["revocationScope"] == "future_queries_only"

    blocked_after = celo_client.get(
        "/celo/signals/query?topic=narrativas&usage=consultation",
        headers={"X-Self-Agent-Id": "9822", "X-Payment": "0xtxhash-hku-0002"},
    )
    assert blocked_after.status_code == 403

