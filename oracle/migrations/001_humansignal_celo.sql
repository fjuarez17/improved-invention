-- HumanSignal Celo Mainnet — Postgres / Supabase Schema (001)
-- Replaces flat JSON state with ACID concurrent tables.
-- Safe to apply via Supabase SQL Editor or `psql "$DATABASE_URL" -f 001_humansignal_celo.sql`.

CREATE TABLE IF NOT EXISTS public.humansignal_signals (
    cid TEXT PRIMARY KEY,
    epoch_id TEXT NOT NULL,
    author_nullifier TEXT NOT NULL,
    author_commitment TEXT NOT NULL,
    signal_type TEXT NOT NULL CHECK (signal_type IN ('direct_observation', 'source_contrast', 'hypothesis')),
    topic TEXT NOT NULL,
    region TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'ELIGIBLE', 'CHALLENGED', 'MONETIZED')),
    payload JSONB NOT NULL,
    endorser_nullifiers JSONB NOT NULL DEFAULT '[]'::jsonb,
    challenges JSONB NOT NULL DEFAULT '[]'::jsonb,
    query_citations INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_humansignal_signals_status_topic
    ON public.humansignal_signals (status, topic, region);

CREATE INDEX IF NOT EXISTS idx_humansignal_signals_epoch_author
    ON public.humansignal_signals (epoch_id, author_nullifier);

CREATE TABLE IF NOT EXISTS public.humansignal_x402_payments (
    payment_key TEXT PRIMARY KEY,
    settlement_tx TEXT,
    buyer_agent_id BIGINT,
    amount_usdt NUMERIC(18, 6) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.humansignal_royalties (
    human_nullifier TEXT PRIMARY KEY,
    claimable_usdt NUMERIC(18, 6) NOT NULL DEFAULT 0 CHECK (claimable_usdt >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.humansignal_pool_metrics (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    total_revenue_usdt NUMERIC(18, 6) NOT NULL DEFAULT 0,
    distributed_usdt NUMERIC(18, 6) NOT NULL DEFAULT 0,
    x402_purchases INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.humansignal_pool_metrics (id, total_revenue_usdt, distributed_usdt, x402_purchases)
VALUES (1, 0, 0, 0)
ON CONFLICT (id) DO NOTHING;

-- Protect private nullifier tables behind service_role only (never exposed to anon clients)
ALTER TABLE public.humansignal_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.humansignal_x402_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.humansignal_royalties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.humansignal_pool_metrics ENABLE ROW LEVEL SECURITY;
