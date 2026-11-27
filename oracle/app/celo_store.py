"""Concurrent storage layer for HumanSignal Celo oracle.

Backend selection (automatic):
1. Supabase PostgREST (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) over httpx — zero C-deps,
   works directly against Postgres tables created by `oracle/migrations/001_humansignal_celo.sql`.
2. SQLite WAL (`CELO_SQLITE_PATH`, default) — ACID concurrent local database using Python stdlib
   `sqlite3` with `PRAGMA journal_mode=WAL` and `busy_timeout=5000`, replacing flat JSON files.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from pathlib import Path
from typing import Any

import httpx


class CeloStateStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.supabase_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
        self.supabase_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        self.sqlite_path = Path(
            os.environ.get("CELO_SQLITE_PATH", "/tmp/humansignal-celo.db")
        )
        self.backend = "supabase_postgres" if (self.supabase_url and self.supabase_key) else "sqlite_wal"
        if self.backend == "sqlite_wal":
            self._init_sqlite()

    def _connect_sqlite(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.sqlite_path), timeout=5.0, check_same_thread=False)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    def _init_sqlite(self) -> None:
        with self._lock:
            self.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
            with self._connect_sqlite() as conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS humansignal_signals (
                        cid TEXT PRIMARY KEY,
                        epoch_id TEXT NOT NULL,
                        author_nullifier TEXT NOT NULL,
                        status TEXT NOT NULL,
                        payload_json TEXT NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS humansignal_x402_payments (
                        payment_key TEXT PRIMARY KEY
                    );
                    CREATE TABLE IF NOT EXISTS humansignal_royalties (
                        human_nullifier TEXT PRIMARY KEY,
                        claimable_usdt REAL NOT NULL DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS humansignal_pool_metrics (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        total_revenue_usdt REAL NOT NULL DEFAULT 0,
                        distributed_usdt REAL NOT NULL DEFAULT 0,
                        x402_purchases INTEGER NOT NULL DEFAULT 0
                    );
                    """
                )

    def _sb_headers(self) -> dict[str, str]:
        return {
            "apikey": self.supabase_key,
            "Authorization": f"Bearer {self.supabase_key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }

    def load_all(self) -> dict[str, Any]:
        with self._lock:
            if self.backend == "supabase_postgres":
                return self._load_supabase()
            return self._load_sqlite()

    def save_all(
        self,
        narratives: dict[str, dict],
        used_payments: set[str],
        claimable_by_nullifier: dict[str, float],
        dividend_pool: dict[str, Any],
    ) -> None:
        with self._lock:
            if self.backend == "supabase_postgres":
                self._save_supabase(narratives, used_payments, claimable_by_nullifier, dividend_pool)
            else:
                self._save_sqlite(narratives, used_payments, claimable_by_nullifier, dividend_pool)

    def _load_sqlite(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "narratives": {},
            "usedX402Payments": [],
            "claimableUsdtByNullifier": {},
            "dividendPool": {"totalRevenueUsdt": 0.0, "distributedUsdt": 0.0, "x402Purchases": 0},
        }
        try:
            with self._connect_sqlite() as conn:
                for cid, payload_json in conn.execute("SELECT cid, payload_json FROM humansignal_signals"):
                    out["narratives"][cid] = json.loads(payload_json)
                out["usedX402Payments"] = [
                    row[0] for row in conn.execute("SELECT payment_key FROM humansignal_x402_payments")
                ]
                for nullifier, amt in conn.execute(
                    "SELECT human_nullifier, claimable_usdt FROM humansignal_royalties"
                ):
                    out["claimableUsdtByNullifier"][nullifier] = float(amt)
                row = conn.execute(
                    "SELECT total_revenue_usdt, distributed_usdt, x402_purchases FROM humansignal_pool_metrics WHERE id = 1"
                ).fetchone()
                if row:
                    out["dividendPool"] = {
                        "totalRevenueUsdt": float(row[0]),
                        "distributedUsdt": float(row[1]),
                        "x402Purchases": int(row[2]),
                    }
        except (sqlite3.Error, ValueError):
            pass
        return out

    def _save_sqlite(
        self,
        narratives: dict[str, dict],
        used_payments: set[str],
        claimable_by_nullifier: dict[str, float],
        dividend_pool: dict[str, Any],
    ) -> None:
        try:
            with self._connect_sqlite() as conn:
                for cid, rec in narratives.items():
                    conn.execute(
                        """
                        INSERT INTO humansignal_signals (cid, epoch_id, author_nullifier, status, payload_json)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(cid) DO UPDATE SET
                            status = excluded.status,
                            payload_json = excluded.payload_json
                        """,
                        (cid, rec.get("epochId", ""), rec.get("authorNullifier", ""), rec.get("status", "PENDING"), json.dumps(rec)),
                    )
                for pkey in used_payments:
                    conn.execute(
                        "INSERT OR IGNORE INTO humansignal_x402_payments (payment_key) VALUES (?)",
                        (pkey,),
                    )
                for nullifier, amt in claimable_by_nullifier.items():
                    conn.execute(
                        """
                        INSERT INTO humansignal_royalties (human_nullifier, claimable_usdt)
                        VALUES (?, ?)
                        ON CONFLICT(human_nullifier) DO UPDATE SET claimable_usdt = excluded.claimable_usdt
                        """,
                        (nullifier, float(amt)),
                    )
                conn.execute(
                    """
                    INSERT INTO humansignal_pool_metrics (id, total_revenue_usdt, distributed_usdt, x402_purchases)
                    VALUES (1, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        total_revenue_usdt = excluded.total_revenue_usdt,
                        distributed_usdt = excluded.distributed_usdt,
                        x402_purchases = excluded.x402_purchases
                    """,
                    (
                        float(dividend_pool.get("totalRevenueUsdt", 0.0)),
                        float(dividend_pool.get("distributedUsdt", 0.0)),
                        int(dividend_pool.get("x402Purchases", 0)),
                    ),
                )
        except sqlite3.Error:
            pass

    def _load_supabase(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "narratives": {},
            "usedX402Payments": [],
            "claimableUsdtByNullifier": {},
            "dividendPool": {"totalRevenueUsdt": 0.0, "distributedUsdt": 0.0, "x402Purchases": 0},
        }
        headers = self._sb_headers()
        try:
            with httpx.Client(timeout=15.0) as client:
                r_sig = client.get(f"{self.supabase_url}/rest/v1/humansignal_signals?select=cid,payload", headers=headers)
                if r_sig.is_success:
                    for row in r_sig.json():
                        out["narratives"][row["cid"]] = row["payload"]
                r_pay = client.get(f"{self.supabase_url}/rest/v1/humansignal_x402_payments?select=payment_key", headers=headers)
                if r_pay.is_success:
                    out["usedX402Payments"] = [row["payment_key"] for row in r_pay.json()]
                r_roy = client.get(f"{self.supabase_url}/rest/v1/humansignal_royalties?select=human_nullifier,claimable_usdt", headers=headers)
                if r_roy.is_success:
                    for row in r_roy.json():
                        out["claimableUsdtByNullifier"][row["human_nullifier"]] = float(row["claimable_usdt"])
                r_pool = client.get(f"{self.supabase_url}/rest/v1/humansignal_pool_metrics?id=eq.1", headers=headers)
                if r_pool.is_success and r_pool.json():
                    row = r_pool.json()[0]
                    out["dividendPool"] = {
                        "totalRevenueUsdt": float(row.get("total_revenue_usdt", 0.0)),
                        "distributedUsdt": float(row.get("distributed_usdt", 0.0)),
                        "x402Purchases": int(row.get("x402_purchases", 0)),
                    }
        except Exception:
            pass
        return out

    def _save_supabase(
        self,
        narratives: dict[str, dict],
        used_payments: set[str],
        claimable_by_nullifier: dict[str, float],
        dividend_pool: dict[str, Any],
    ) -> None:
        headers = self._sb_headers()
        try:
            with httpx.Client(timeout=15.0) as client:
                if narratives:
                    rows = [
                        {
                            "cid": cid,
                            "epoch_id": rec.get("epochId", ""),
                            "author_nullifier": rec.get("authorNullifier", ""),
                            "author_commitment": rec.get("authorCommitment", ""),
                            "signal_type": rec.get("signalType", "source_contrast"),
                            "topic": rec.get("topic", "general"),
                            "region": rec.get("region", "AR"),
                            "status": rec.get("status", "PENDING"),
                            "payload": rec,
                            "endorser_nullifiers": rec.get("endorserNullifiers", []),
                            "challenges": rec.get("challenges", []),
                            "query_citations": int(rec.get("queryCitations", 0)),
                        }
                        for cid, rec in narratives.items()
                    ]
                    client.post(f"{self.supabase_url}/rest/v1/humansignal_signals", headers=headers, json=rows)
                if used_payments:
                    client.post(
                        f"{self.supabase_url}/rest/v1/humansignal_x402_payments",
                        headers=headers,
                        json=[{"payment_key": p} for p in used_payments],
                    )
                if claimable_by_nullifier:
                    client.post(
                        f"{self.supabase_url}/rest/v1/humansignal_royalties",
                        headers=headers,
                        json=[
                            {"human_nullifier": n, "claimable_usdt": round(float(v), 6)}
                            for n, v in claimable_by_nullifier.items()
                        ],
                    )
                client.post(
                    f"{self.supabase_url}/rest/v1/humansignal_pool_metrics",
                    headers=headers,
                    json=[
                        {
                            "id": 1,
                            "total_revenue_usdt": round(float(dividend_pool.get("totalRevenueUsdt", 0.0)), 6),
                            "distributed_usdt": round(float(dividend_pool.get("distributedUsdt", 0.0)), 6),
                            "x402_purchases": int(dividend_pool.get("x402Purchases", 0)),
                        }
                    ],
                )
        except Exception:
            pass
