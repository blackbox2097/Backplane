-- ITventar: sema baze (bez inventara -- njega build.sh dodaje iz backend/schema.sql Backplane-a).
-- Moze da se pokrene vise puta. Pokrece je vlasnik baze (uloga itventar).
-- "tenants" = firme; naziv tabele je isti kao u Backplane-u jer se inventar oslanja na njega.
CREATE TABLE IF NOT EXISTS tenants (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT        NOT NULL,
    color       TEXT        NOT NULL DEFAULT '#6366f1',
    active      BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS tenants_name_unique ON tenants (lower(name));

CREATE TABLE IF NOT EXISTS users (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    username       TEXT        NOT NULL,
    password_hash  TEXT        NOT NULL,
    full_name      TEXT,
    role           TEXT        NOT NULL DEFAULT 'user',
    language       TEXT        NOT NULL DEFAULT 'sr',
    active         BOOLEAN     NOT NULL DEFAULT TRUE,
    last_login_at  TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_role_check     CHECK (role IN ('admin', 'user')),
    CONSTRAINT users_language_check CHECK (language IN ('en', 'sr'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users (lower(username));

-- Koje firme korisnik vidi i da li sme da menja inventar (administrator vidi i menja sve).
CREATE TABLE IF NOT EXISTS user_tenants (
    user_id    UUID    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id  UUID    NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    can_edit   BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (user_id, tenant_id)
);

-- Cuva se samo otisak refresh tokena.
CREATE TABLE IF NOT EXISTS user_sessions (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT        NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at  TIMESTAMPTZ NOT NULL
);

-- SESSION_LIMIT_V1: active_at = poslednji rad korisnika (NULL = prijava od pre 0.18.0, vise ne vazi); expires_at se racuna od prijave i ne produzava
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS active_at TIMESTAMPTZ;
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS remember  BOOLEAN NOT NULL DEFAULT FALSE;

-- Pristup Backplane-a (python -m app.cli token): cuva se samo otisak. Vazi samo za inventar i /api/service.
CREATE TABLE IF NOT EXISTS service_tokens (
    name          TEXT        PRIMARY KEY,
    token_hash    TEXT        NOT NULL UNIQUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at  TIMESTAMPTZ
);

-- LOGIN_MFA_V1: drugi korak prijave. totp_secret je sifrovan (ENCRYPTION_KEY); totp_last = poslednji iskoriscen vremenski korak.
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret     TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last       BIGINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending    TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome         BOOLEAN NOT NULL DEFAULT FALSE;      -- ITVENTAR_GUIDE_V1: posle prve prijave, dok ne zatvori prozor koji predlaze uputstvo
ALTER TABLE users ADD COLUMN IF NOT EXISTS news_seen       TEXT;      -- ITVENTAR_NEWS_V1: verzija do koje je procitao "Sta je novo"
CREATE TABLE IF NOT EXISTS user_recovery (       -- rezervni kodovi: samo otisak, iskoriscen se brise
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash  TEXT NOT NULL,
    PRIMARY KEY (user_id, code_hash)
);
-- Pokusaji prijave u poslednjih sat vremena (blokada); uspeh ih brise.
CREATE TABLE IF NOT EXISTS login_attempts (
    id        BIGSERIAL   PRIMARY KEY,
    kind      TEXT        NOT NULL,              -- password | code
    username  TEXT        NOT NULL,
    ip        TEXT        NOT NULL,
    at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON login_attempts (username, at);
CREATE INDEX IF NOT EXISTS idx_attempts_ip   ON login_attempts (ip, at);
-- Pravila za celu instalaciju (jedan red). mfa_all = drugi korak obavezan za sve, ne samo za administratore.
CREATE TABLE IF NOT EXISTS app_policy (
    one      BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
    mfa_all  BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO app_policy DEFAULT VALUES ON CONFLICT DO NOTHING;

-- INVENTORY_TRANSFER_V1 (0.9.0): prijem inventara iz Backplane-a. transfers = poslednji uspeo prenos po firmi (name =
-- koji inventar), transfer_parts = primljeni delovi do zavrsetka.
CREATE TABLE IF NOT EXISTS transfers (
    tenant_id  UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    name       TEXT        NOT NULL,
    counts     JSONB       NOT NULL,
    at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS transfer_parts (
    tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    seq        INTEGER     NOT NULL,
    tbl        TEXT        NOT NULL,
    rows       TEXT        NOT NULL,
    at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, seq)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id             BIGSERIAL   PRIMARY KEY,
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id        UUID        REFERENCES users(id) ON DELETE SET NULL,
    username       TEXT,
    tenant_id      UUID        REFERENCES tenants(id) ON DELETE SET NULL,
    ip_address     TEXT,
    action         TEXT        NOT NULL,
    resource_type  TEXT,
    resource_id    TEXT,
    details        JSONB,
    success        BOOLEAN     NOT NULL DEFAULT TRUE,
    error_message  TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log (occurred_at DESC);
DROP INDEX IF EXISTS idx_audit_login;
