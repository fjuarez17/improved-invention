#!/usr/bin/env python3
"""End-to-end simulation of the 1.50 USDt cognitive sovereignty flow on Celo.

Combines:
1. Live read-only checks on Celo Mainnet (ERC-8004 agentId 10233, Textile FX /v2/rfq/preview
   quote for 1.50 USDt -> wARS, and api.x402.celo.org /supported).
2. Full local functional execution of the FastAPI oracle (HKU submission, peer endorsement,
   403 rejection on unauthorized `usage=training`, 6 x 0.25 USDt = 1.50 USDt paid consultations,
   author permission revocation, and wARS royalty split modeling).

Explicitly labeled as a simulation: no mainnet funds are moved by this script.
"""

from __future__ import annotations

import json
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import httpx
from eth_account import Account
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "oracle"))
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from app import main as oracle_main  # noqa: E402
from app import narrative_celo  # noqa: E402
from celoTaggedTx import DEFAULT_ATTRIBUTION_TAG, to_data_suffix  # noqa: E402

TEXTILE_API_URL = "https://api.textilecredit.com"
FACILITATOR_URL = "https://api.x402.celo.org"
USDT_ADDRESS = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"
WARS_ADDRESS = "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D"

SIM_AMOUNT_USDT = 1.50
SIM_AMOUNT_ATOMIC = int(round(SIM_AMOUNT_USDT * 1_000_000))
QUERY_PRICE_USDT = 0.25
QUERY_COUNT = int(round(SIM_AMOUNT_USDT / QUERY_PRICE_USDT))


def fetch_live_textile_preview(sell_amount_atomic: int) -> dict:
    res = httpx.post(
        f"{TEXTILE_API_URL}/v2/rfq/preview",
        json={
            "chainId": 42220,
            "sellToken": USDT_ADDRESS,
            "buyToken": WARS_ADDRESS,
            "sellAmount": str(sell_amount_atomic),
        },
        timeout=20.0,
    )
    res.raise_for_status()
    return res.json().get("data", {})


def run_simulation() -> dict:
    preview = fetch_live_textile_preview(SIM_AMOUNT_ATOMIC)
    buy_wars_atomic = int(preview["buyAmount"])
    buy_wars = buy_wars_atomic / 1e18
    fee_usdt = int(preview.get("feeAmount", "0")) / 1e6

    sup = httpx.get(f"{FACILITATOR_URL}/supported", timeout=20.0).json()
    v2_assets = [
        a["symbol"]
        for k in sup.get("kinds", [])
        if k.get("x402Version") == 2 and k.get("network") == "eip155:42220"
        for a in k.get("extra", {}).get("supportedAssets", [])
    ]

    # Run isolated local oracle functional flow
    with tempfile.TemporaryDirectory() as tmpdir:
        narrative_celo.NARRATIVE_STATE_FILE = Path(tmpdir) / "sim-150.json"
        narrative_celo.CELO_VERIFY_ONCHAIN = False
        narrative_celo.narratives.clear()
        narrative_celo.used_x402_payments.clear()
        narrative_celo.claimable_usdt_by_nullifier.clear()
        narrative_celo.dividend_pool.update(
            totalRevenueUsdt=0.0, distributedUsdt=0.0, x402Purchases=0
        )

        client = TestClient(oracle_main.app)
        expert = Account.from_key("0x" + "11" * 32)
        reviewer = Account.from_key("0x" + "22" * 32)

        # 1. Submit everyday-life HKU (interpretive_criterion with strict permissions)
        sub_res = client.post(
            "/celo/signals/submit",
            json={
                "user": expert.address,
                "agentId": 101,
                "humanNullifier": "sim-human-experto-barrio",
                "consentConfirmed": True,
                "signalType": "interpretive_criterion",
                "topic": "transporte-tarifas",
                "region": "AR-AMBA",
                "claimSummary": "El cartel de la parada 142 cambio de esquina por obra municipal y afecta el ramal nocturno",
                "claimUrl": "https://x.com/ejemplo-cotidiano/status/20261205",
                "primarySourceUrl": "https://www.argentina.gob.ar/sube/preguntas-frecuentes/tarifa-social-federal",
                "evidenceRefs": ["https://universoconsultora.com.ar/delfos"],
                "confidence": "high",
                "permissions": {
                    "consultation": True,
                    "training": False,
                    "redistribution": False,
                },
                "omissionOrContrast": (
                    "La IA generalista repite el recorrido oficial publicado, pero en la esquina de "
                    "Av. Rivadavia y Medrano la parada fue movida dos cuadras hacia el oeste por obra "
                    "y el ramal nocturno solo para si se hace sena antes del semaforo."
                ),
                "verdictType": "omission",
            },
        )
        assert sub_res.status_code == 200, sub_res.text
        cid = sub_res.json()["cid"]

        # 2. Independent human peer endorsement -> ELIGIBLE
        end_res = client.post(
            f"/celo/signals/{cid}/endorse",
            json={
                "user": reviewer.address,
                "agentId": 202,
                "humanNullifier": "sim-human-revisor-independiente",
                "consentConfirmed": True,
                "verificationNote": "Constate en persona el corrimiento de la parada y el aviso municipal.",
            },
        )
        assert end_res.status_code == 200, end_res.text

        # 3. Sovereignty test: agent requesting `usage=training` is blocked with HTTP 403
        training_res = client.get(
            "/celo/signals/query?topic=transporte-tarifas&usage=training",
            headers={"X-Self-Agent-Id": "10233", "X-Payment": "0xsim-tx-training-denied"},
        )
        assert training_res.status_code == 403, training_res.text

        # 4. 6 paid consultations x 0.25 USDt = 1.50 USDt total
        query_txs = []
        for idx in range(1, QUERY_COUNT + 1):
            q_res = client.get(
                "/celo/signals/query?topic=transporte-tarifas&usage=consultation",
                headers={
                    "X-Self-Agent-Id": "10233",
                    "X-Payment": f"0xsim-x402-query-{idx:02d}-usdt-025",
                },
            )
            assert q_res.status_code == 200, q_res.text
            q_body = q_res.json()
            query_txs.append(
                {
                    "queryIndex": idx,
                    "paidUsdt": q_body["paidUsdt"],
                    "usage": q_body["usage"],
                    "creditedRecipients": q_body["creditedRecipients"],
                    "citationsOnSignal": q_body["signals"][0]["queryCitations"],
                }
            )

        div_after = client.get("/celo/dividends").json()
        expert_usdt = narrative_celo.claimable_usdt_by_nullifier["sim-human-experto-barrio"]
        reviewer_usdt = narrative_celo.claimable_usdt_by_nullifier["sim-human-revisor-independiente"]

        # 5. Author revokes future consultations -> version 2, subsequent query returns 403
        rev_res = client.post(
            f"/celo/signals/{cid}/permissions",
            json={
                "user": expert.address,
                "agentId": 101,
                "humanNullifier": "sim-human-experto-barrio",
                "permissions": {
                    "consultation": False,
                    "training": False,
                    "redistribution": False,
                },
            },
        )
        assert rev_res.status_code == 200, rev_res.text
        post_rev_res = client.get(
            "/celo/signals/query?topic=transporte-tarifas&usage=consultation",
            headers={"X-Self-Agent-Id": "10233", "X-Payment": "0xsim-x402-query-07-blocked"},
        )
        assert post_rev_res.status_code == 403, post_rev_res.text

    report = {
        "mode": "SIMULATION_WITH_LIVE_TEXTILE_PREVIEW",
        "disclaimer": "No mainnet funds moved. Textile FX quote and facilitator status are live read-only queries; oracle queries and splits are local functional simulation.",
        "timestampUtc": datetime.now(timezone.utc).isoformat(),
        "celoMainnetContext": {
            "chainId": 42220,
            "erc8004AgentId": 10233,
            "attributionTag": DEFAULT_ATTRIBUTION_TAG,
            "erc8021Suffix": to_data_suffix(DEFAULT_ATTRIBUTION_TAG),
            "facilitatorSupportsUsdt": "USDT" in v2_assets,
            "facilitatorSupportsWars": "wARS" in v2_assets,
        },
        "liveTextileFxPreview": {
            "sellToken": "USDT",
            "buyToken": "wARS",
            "sellAmountUsdt": SIM_AMOUNT_USDT,
            "buyAmountWars": round(buy_wars, 4),
            "impliedRateWarsPerUsdt": round(buy_wars / SIM_AMOUNT_USDT, 4),
            "takerFeeUsdt": fee_usdt,
            "rfqMinimumUsdt": 1.0,
        },
        "functionalFlowAudit": {
            "hkuCid": cid,
            "signalType": "interpretive_criterion",
            "initialPermissions": {"consultation": True, "training": False, "redistribution": False},
            "trainingRequestHttpStatus": training_res.status_code,
            "paidConsultationsCount": QUERY_COUNT,
            "totalRevenueUsdt": div_after["totalRevenueUsdt"],
            "queries": query_txs,
            "revocationVersion": rev_res.json()["version"],
            "revocationScope": rev_res.json()["revocationScope"],
            "postRevocationHttpStatus": post_rev_res.status_code,
        },
        "economicsComparison": {
            "currentDemoSplit_100pctContributors": {
                "expertUsdt": expert_usdt,
                "reviewerUsdt": reviewer_usdt,
                "expertWarsAtLiveRate": round(buy_wars * 0.5, 4),
                "reviewerWarsAtLiveRate": round(buy_wars * 0.5, 4),
                "platformMarginUsdt": 0.0,
                "auditNote": "Demuestra reparto puro, pero no deja margen operativo para sostener infraestructura.",
            },
            "recommendedB2BSplit_80_20": {
                "expertUsdt": round(SIM_AMOUNT_USDT * 0.40, 4),
                "reviewerUsdt": round(SIM_AMOUNT_USDT * 0.40, 4),
                "platformOpsUsdt": round(SIM_AMOUNT_USDT * 0.20, 4),
                "expertWarsAtLiveRate": round(buy_wars * 0.40, 4),
                "reviewerWarsAtLiveRate": round(buy_wars * 0.40, 4),
                "auditNote": "80% a titulares (40% autor + 40% revisor) y 20% a operacion/gas/facilitador; viable junto a abono B2B.",
            },
        },
    }
    return report


if __name__ == "__main__":
    result = run_simulation()
    out_path = REPO_ROOT / "docs" / "simulacion-150-usdt.json"
    out_path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2, ensure_ascii=False))
