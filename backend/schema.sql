-- backend/schema.sql -- SCHEMA_FILE_V1 (3.12.2026)
-- Kompletna sema baze Backplane-a. IDEMPOTENTNA: pokrece se pri instalaciji (install.sh)
-- i posle svakog restore-a (scripts/restore_db.sh), pa i backup starije verzije dobije
-- trenutnu semu. Pokretanje: sudo -u postgres psql -d backplane -v ON_ERROR_STOP=1 < schema.sql
-- Nova tabela/kolona/migracija ide OVDE (IF NOT EXISTS / DO-blok), nikad samo rucno u bazu.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_versions (
    version     INTEGER      PRIMARY KEY,
    description TEXT         NOT NULL,
    applied_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenants (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT         NOT NULL,
    slug        TEXT         NOT NULL,
    color       TEXT         NOT NULL DEFAULT '#378ADD',
    description TEXT,
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    alerts_enabled              BOOLEAN NOT NULL DEFAULT FALSE,
    alert_on_offline            BOOLEAN NOT NULL DEFAULT TRUE,
    alert_on_recovery           BOOLEAN NOT NULL DEFAULT TRUE,
    alert_on_warning            BOOLEAN NOT NULL DEFAULT FALSE,
    alert_on_execution_failure  BOOLEAN NOT NULL DEFAULT TRUE,
    alert_on_execution_report   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT tenants_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]$')
);

CREATE TABLE IF NOT EXISTS users (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    username        TEXT        NOT NULL,
    password_hash   TEXT,
    full_name       TEXT,
    email           TEXT,
    role            TEXT        NOT NULL DEFAULT 'operator',
    auth_type       TEXT        NOT NULL DEFAULT 'local',
    ldap_dn         TEXT,
    active          BOOLEAN     NOT NULL DEFAULT TRUE,
    last_login_at   TIMESTAMPTZ,
    last_login_ip   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'operator')),
    CONSTRAINT users_auth_type_check CHECK (auth_type IN ('local', 'ldap')),
    CONSTRAINT users_password_or_ldap CHECK (
        (auth_type = 'local' AND password_hash IS NOT NULL) OR
        (auth_type = 'ldap'  AND ldap_dn IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS operator_tenants (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id           UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    perm_view           BOOLEAN     NOT NULL DEFAULT TRUE,
    perm_scripts_run    BOOLEAN     NOT NULL DEFAULT FALSE,
    perm_scripts_manage BOOLEAN     NOT NULL DEFAULT FALSE,
    perm_servers_manage BOOLEAN     NOT NULL DEFAULT FALSE,
    perm_keys_manage    BOOLEAN     NOT NULL DEFAULT FALSE,
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    assigned_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT operator_tenants_unique UNIQUE (operator_id, tenant_id)
);

CREATE TABLE IF NOT EXISTS ldap_configs (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        REFERENCES tenants(id) ON DELETE CASCADE,
    name            TEXT        NOT NULL DEFAULT 'Active Directory',
    url             TEXT        NOT NULL,
    bind_dn         TEXT        NOT NULL,
    bind_password   TEXT        NOT NULL,
    base_dn         TEXT        NOT NULL,
    user_filter     TEXT        NOT NULL DEFAULT '(sAMAccountName={{username}})',
    group_filter    TEXT,
    tls_enabled     BOOLEAN     NOT NULL DEFAULT FALSE,
    tls_verify_cert BOOLEAN     NOT NULL DEFAULT TRUE,
    active          BOOLEAN     NOT NULL DEFAULT TRUE,
    last_tested_at  TIMESTAMPTZ,
    last_test_ok    BOOLEAN,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ssh_keys (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            TEXT        NOT NULL,
    description     TEXT,
    public_key      TEXT,
    private_key_enc TEXT        NOT NULL,
    key_type        TEXT        NOT NULL DEFAULT 'ed25519',
    fingerprint     TEXT,
    key_file_path   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
    last_used_at    TIMESTAMPTZ,
    CONSTRAINT ssh_keys_name_tenant_unique UNIQUE (tenant_id, name),
    CONSTRAINT ssh_keys_type_check CHECK (key_type IN ('ed25519', 'rsa', 'ecdsa')),
    CONSTRAINT ssh_keys_source_check CHECK (private_key_enc IS NOT NULL OR key_file_path IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS servers (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name              TEXT        NOT NULL,
    description       TEXT,
    hostname          TEXT,
    ip_address        INET        NOT NULL,
    os_type           TEXT        NOT NULL DEFAULT 'linux',
    os_name           TEXT,
    tags              TEXT[]      NOT NULL DEFAULT '{}',
    environment       TEXT        NOT NULL DEFAULT 'production',
    ssh_port          INTEGER     NOT NULL DEFAULT 22,
    ssh_user          TEXT,
    ssh_auth_type     TEXT        DEFAULT 'key',
    ssh_key_id        UUID,
    ssh_password      TEXT,
    winrm_port        INTEGER     NOT NULL DEFAULT 5985,
    winrm_https       BOOLEAN     NOT NULL DEFAULT FALSE,
    winrm_auth_type   TEXT        DEFAULT 'local',
    winrm_user        TEXT,
    winrm_password    TEXT,
    status            TEXT        NOT NULL DEFAULT 'unknown',
    last_seen_at      TIMESTAMPTZ,
    last_error        TEXT,
    active            BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by        UUID        REFERENCES users(id) ON DELETE SET NULL,
    sudo_password     TEXT,
    connection_method TEXT        NOT NULL DEFAULT 'auto',
    hv_api_host       TEXT,
    hv_api_port       INTEGER,
    hv_auth_id        TEXT,
    hv_secret_enc     TEXT,
    hv_verify_tls     BOOLEAN     NOT NULL DEFAULT TRUE,
    total_cpu_cores   INTEGER,
    total_ram_mb      INTEGER,
    total_disk_gb     INTEGER,
    virt_type         TEXT,
    poll_interval_sec INTEGER,
    CONSTRAINT servers_os_type_check  CHECK (os_type IN ('linux', 'windows', 'proxmox', 'esxi', 'hyperv')),
    CONSTRAINT servers_status_check   CHECK (status IN ('online', 'offline', 'warning', 'unknown')),
    CONSTRAINT servers_env_check      CHECK (environment IN ('production', 'staging', 'dev')),
    CONSTRAINT servers_poll_interval_check CHECK (poll_interval_sec IS NULL OR poll_interval_sec >= 10),
    CONSTRAINT servers_ssh_auth_check CHECK (os_type <> 'linux' OR ssh_auth_type IN ('key', 'password', 'key_and_password')),
    CONSTRAINT servers_winrm_auth_check CHECK (os_type <> 'windows' OR winrm_auth_type IN ('local', 'domain'))
);
ALTER TABLE servers DROP CONSTRAINT IF EXISTS servers_ssh_key_fk;
ALTER TABLE servers
    ADD CONSTRAINT servers_ssh_key_fk FOREIGN KEY (ssh_key_id) REFERENCES ssh_keys(id) ON DELETE SET NULL NOT VALID;

CREATE TABLE IF NOT EXISTS metrics (
    id              BIGSERIAL   PRIMARY KEY,
    server_id       UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    collected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cpu_percent     NUMERIC(5,2),
    ram_percent     NUMERIC(5,2),
    disk_percent    NUMERIC(5,2),
    uptime_seconds  BIGINT,
    load_avg_1m     NUMERIC(6,2),
    load_avg_5m     NUMERIC(6,2),
    load_avg_15m    NUMERIC(6,2),
    net_rx_kbps     NUMERIC(12,2),
    net_tx_kbps     NUMERIC(12,2),
    process_count   INTEGER,
    disks           JSONB,
    raw_data        JSONB
);
CREATE INDEX IF NOT EXISTS idx_metrics_server_time ON metrics (server_id, collected_at DESC);

CREATE OR REPLACE FUNCTION cleanup_old_metrics() RETURNS void AS $$
BEGIN
    DELETE FROM metrics WHERE collected_at < NOW() - INTERVAL '7 days';
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS scripts (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    description TEXT,
    os_type     TEXT        NOT NULL DEFAULT 'linux',
    content     TEXT        NOT NULL,
    is_builtin  BOOLEAN     NOT NULL DEFAULT FALSE,
    timeout_sec INTEGER,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by  UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT scripts_os_type_check CHECK (os_type IN ('linux', 'windows', 'both')),
    CONSTRAINT scripts_name_tenant_unique UNIQUE (tenant_id, name),
    CONSTRAINT scripts_timeout_check CHECK (timeout_sec IS NULL OR (timeout_sec BETWEEN 60 AND 3600))
);

CREATE TABLE IF NOT EXISTS executions (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    script_id       UUID        REFERENCES scripts(id) ON DELETE SET NULL,
    script_name     TEXT        NOT NULL,
    script_content  TEXT        NOT NULL,
    started_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at     TIMESTAMPTZ,
    status          TEXT        NOT NULL DEFAULT 'running',
    server_count    INTEGER     NOT NULL DEFAULT 0,
    success_count   INTEGER     NOT NULL DEFAULT 0,
    error_count     INTEGER     NOT NULL DEFAULT 0,
    rule_id         UUID,
    trigger_source  TEXT        NOT NULL DEFAULT 'manual',
    CONSTRAINT executions_status_check CHECK (status IN ('running','done','failed','cancelled'))
);


CREATE TABLE IF NOT EXISTS alert_recipients (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email      TEXT        NOT NULL,
    active     BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT alert_recipients_unique UNIQUE (tenant_id, email)
);

CREATE TABLE IF NOT EXISTS smtp_settings (
    id           INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    host         TEXT,
    port         INTEGER     NOT NULL DEFAULT 587,
    username     TEXT,
    password_enc TEXT,
    from_email   TEXT,
    from_name    TEXT        NOT NULL DEFAULT 'Backplane',
    use_tls      BOOLEAN     NOT NULL DEFAULT TRUE,
    configured   BOOLEAN     NOT NULL DEFAULT FALSE,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO smtp_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS execution_results (
    id              BIGSERIAL   PRIMARY KEY,
    execution_id    UUID        NOT NULL REFERENCES executions(id) ON DELETE CASCADE,
    server_id       UUID        REFERENCES servers(id) ON DELETE SET NULL,
    server_name     TEXT        NOT NULL,
    server_ip       TEXT        NOT NULL,
    status          TEXT        NOT NULL DEFAULT 'pending',
    exit_code       INTEGER,
    stdout          TEXT,
    stderr          TEXT,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    duration_ms     INTEGER,
    CONSTRAINT exec_results_status_check CHECK (status IN ('pending','running','success','error','timeout','cancelled'))
);

CREATE TABLE IF NOT EXISTS audit_log (
    id              BIGSERIAL   PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id         UUID        REFERENCES users(id) ON DELETE SET NULL,
    username        TEXT,
    tenant_id       UUID        REFERENCES tenants(id) ON DELETE SET NULL,
    ip_address      TEXT,
    action          TEXT        NOT NULL,
    resource_type   TEXT,
    resource_id     TEXT,
    details         JSONB,
    success         BOOLEAN     NOT NULL DEFAULT TRUE,
    error_message   TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_occurred ON audit_log (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_user     ON audit_log (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_tenant   ON audit_log (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action   ON audit_log (action);
CREATE INDEX IF NOT EXISTS idx_audit_log_login_failed_ip ON audit_log (ip_address, occurred_at) WHERE action = 'auth.login_failed';
CREATE INDEX IF NOT EXISTS idx_audit_log_login_failed ON audit_log (username, occurred_at) WHERE action = 'auth.login_failed';

CREATE TABLE IF NOT EXISTS user_sessions (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token   TEXT        NOT NULL UNIQUE,
    ip_address      TEXT,
    user_agent      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
    revoked_at      TIMESTAMPTZ,
    CONSTRAINT sessions_not_expired CHECK (expires_at > created_at)
);
-- SESSION_LIMIT_V1: active_at = poslednji rad korisnika (NULL = prijava od pre ove izmene, vise ne vazi); expires_at se racuna od prijave i ne produzava
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS active_at TIMESTAMPTZ;
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS remember  BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_sessions_token   ON user_sessions (refresh_token);
-- SECURITY_V1 (28.12.2026): refresh_token je SHA-256 otisak (64 znaka); stari cisti tokeni (96) se prevode na mestu, pa prijave ostaju
UPDATE user_sessions SET refresh_token = encode(sha256(convert_to(refresh_token, 'UTF8')), 'hex') WHERE length(refresh_token) = 96;
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS automation_rules (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    operator_id         UUID        NOT NULL REFERENCES users(id),
    server_id           UUID        REFERENCES servers(id) ON DELETE CASCADE,
    name                TEXT        NOT NULL,
    trigger_type        TEXT        NOT NULL,
    threshold_percent   INTEGER,
    script_id           UUID        NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
    cooldown_minutes    INTEGER     NOT NULL DEFAULT 15,
    enabled             BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT automation_rules_trigger_type_check CHECK (
        trigger_type IN ('offline','recovery','cpu_high','ram_high','disk_high','exec_failed','scheduled_exec_failed')
    )
);
CREATE INDEX IF NOT EXISTS idx_automation_rules_tenant ON automation_rules (tenant_id);
CREATE INDEX IF NOT EXISTS idx_automation_rules_server ON automation_rules (server_id);
-- AUTOMATION_TARGET_V1 (4.12.2026): skripta pravila moze da se izvrsi na drugom serveru
-- (NULL = na serveru na kome se desio dogadjaj, kao ranije)
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS target_server_id UUID REFERENCES servers(id) ON DELETE CASCADE;

ALTER TABLE executions DROP CONSTRAINT IF EXISTS executions_rule_id_fkey;
ALTER TABLE executions
    ADD CONSTRAINT executions_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS automation_last_run (
    rule_id      UUID        NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    server_id    UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    last_run_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (rule_id, server_id)
);

-- AUTO_EVENTS_V1 (10.12.2026): automatizacija nad katalogom dogadjaja (services/events.py).
-- Pravilo = tip dogadjaja + obuhvat (resource_type + resource_ids, prazno = svi u tenantu)
-- + uslovi (JSON) + akcije (JSON, redom). Stare kolone (trigger_type, server_id, script_id,
-- target_server_id, threshold_percent) se vise ne koriste -- prazne se pri prevodu.
CREATE TABLE IF NOT EXISTS automation_groups (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name       TEXT        NOT NULL,
    color      TEXT,
    enabled    BOOLEAN     NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT automation_groups_name_tenant_unique UNIQUE (tenant_id, name)
);
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS event_type    TEXT;
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS resource_type TEXT;
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS resource_ids  UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS conditions    JSONB  NOT NULL DEFAULT '{}';
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS actions       JSONB  NOT NULL DEFAULT '[]';
ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS group_id      UUID REFERENCES automation_groups(id) ON DELETE SET NULL;
ALTER TABLE automation_rules ALTER COLUMN trigger_type DROP NOT NULL;
ALTER TABLE automation_rules ALTER COLUMN script_id DROP NOT NULL;
ALTER TABLE automation_rules DROP CONSTRAINT IF EXISTS automation_rules_trigger_type_check;
UPDATE automation_rules SET
    event_type = CASE trigger_type
        WHEN 'offline'   THEN 'server.status_offline'
        WHEN 'recovery'  THEN 'server.recovery'
        WHEN 'cpu_high'  THEN 'server.cpu'
        WHEN 'ram_high'  THEN 'server.ram'
        WHEN 'disk_high' THEN 'server.disk'
        WHEN 'exec_failed' THEN 'exec.failed'
        WHEN 'scheduled_exec_failed' THEN 'exec.scheduled_failed' END,
    resource_type = 'server',
    resource_ids  = CASE WHEN server_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[server_id] END,
    conditions    = CASE WHEN threshold_percent IS NULL THEN '{}'::jsonb
                         ELSE jsonb_build_object('threshold', threshold_percent) END,
    actions       = jsonb_build_array(jsonb_build_object('type', 'script', 'scriptId', script_id::text,
                        'runOn', COALESCE(target_server_id::text, 'event'))),
    trigger_type = NULL, threshold_percent = NULL, server_id = NULL, target_server_id = NULL, script_id = NULL
 WHERE event_type IS NULL AND trigger_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_automation_rules_event ON automation_rules (tenant_id, event_type);
-- cooldown po resursu bilo kog tipa (kolona server_id = id resursa)
ALTER TABLE automation_last_run DROP CONSTRAINT IF EXISTS automation_last_run_server_id_fkey;
-- istorija dogadjaja (30 dana, audit.cleanup_old_logs)
CREATE TABLE IF NOT EXISTS automation_events (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    occurred_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event_type    TEXT        NOT NULL,
    resource_type TEXT,
    resource_id   UUID,
    resource_name TEXT,
    data          JSONB       NOT NULL DEFAULT '{}',
    results       JSONB       NOT NULL DEFAULT '[]'    -- [{ruleId, ruleName, result, reason, executionId, execStatus}]
);
CREATE INDEX IF NOT EXISTS idx_automation_events_tenant ON automation_events (tenant_id, occurred_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON automation_groups, automation_events TO backplane;
-- AUTO_EVENTS_V2 (10.12.2026): cekanja automatizacije ("traje duze od N min", cekanje na zauzet
-- server). Posao je u deljenom APScheduler-u (schedules.run_at), ovde je da prezivi restart.
CREATE TABLE IF NOT EXISTS automation_pending (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_id       UUID        NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_id      UUID        REFERENCES automation_events(id) ON DELETE SET NULL,
    kind          TEXT        NOT NULL CHECK (kind IN ('delay', 'wait')),
    event_type    TEXT        NOT NULL,
    resource_type TEXT,
    resource_id   UUID,
    resource_key  TEXT        GENERATED ALWAYS AS (COALESCE(resource_id::text, '')) STORED,
    resource_name TEXT,
    data          JSONB       NOT NULL DEFAULT '{}',
    due_at        TIMESTAMPTZ NOT NULL,
    waited_since  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT automation_pending_one UNIQUE (rule_id, resource_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON automation_pending TO backplane;

-- AUTO_STEPS_V1 (11.12.2026): koraci pravila -- pauza "Sacekaj N min" (kind='step', progress =
-- sledeci korak + dosadasnji ishodi + koraci), ogranicenje okidanja na sat, skripta sa listom ciljeva
ALTER TABLE automation_pending DROP CONSTRAINT IF EXISTS automation_pending_kind_check;
ALTER TABLE automation_pending ADD CONSTRAINT automation_pending_kind_check CHECK (kind IN ('delay', 'wait', 'step'));
ALTER TABLE automation_pending ADD COLUMN IF NOT EXISTS progress JSONB;
CREATE TABLE IF NOT EXISTS automation_fires (
    rule_id   UUID        NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    fired_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_automation_fires ON automation_fires (rule_id, fired_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON automation_fires TO backplane;
UPDATE automation_rules SET actions = (
    SELECT jsonb_agg(CASE WHEN a ? 'runOn'
                          THEN (a - 'runOn') || jsonb_build_object('targets',
                               CASE WHEN COALESCE(a->>'runOn', 'event') IN ('', 'event') THEN to_jsonb('event'::text)
                                    ELSE jsonb_build_array(a->>'runOn') END)
                          ELSE a END ORDER BY n)
      FROM jsonb_array_elements(actions) WITH ORDINALITY AS x(a, n))
 WHERE jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) > 0 AND actions::text LIKE '%"runOn"%';

CREATE TABLE IF NOT EXISTS dashboard_dismissals (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id   UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id     UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    dismissed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT dashboard_dismissals_unique UNIQUE (operator_id, server_id)
);
CREATE INDEX IF NOT EXISTS idx_dismissals_operator ON dashboard_dismissals (operator_id);

CREATE TABLE IF NOT EXISTS virtual_machines (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    hypervisor_id     UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    tenant_id         UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    vm_id_on_host     TEXT        NOT NULL,
    name              TEXT        NOT NULL,
    power_state       TEXT        NOT NULL DEFAULT 'unknown',
    cpu_cores         INTEGER,
    ram_mb            INTEGER,
    disk_gb           INTEGER,
    guest_os          TEXT,
    ip_address        TEXT,
    linked_server_id  UUID        REFERENCES servers(id) ON DELETE SET NULL,
    last_seen_at      TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    disk_sizes_gb     INTEGER[],
    vm_type           VARCHAR(20) NOT NULL DEFAULT 'vm',
    CONSTRAINT virtual_machines_hypervisor_id_vm_id_on_host_key UNIQUE (hypervisor_id, vm_id_on_host),
    CONSTRAINT virtual_machines_vm_type_check CHECK (vm_type IN ('vm', 'container'))
);
CREATE INDEX IF NOT EXISTS idx_vm_hypervisor ON virtual_machines (hypervisor_id);
CREATE INDEX IF NOT EXISTS idx_vm_tenant     ON virtual_machines (tenant_id);
-- VMLINK_V1 (20.11.2026): rucno povezivanje -- server moze biti povezan sa najvise jednom VM
CREATE UNIQUE INDEX IF NOT EXISTS uq_vm_linked_server ON virtual_machines (linked_server_id)
    WHERE linked_server_id IS NOT NULL;

-- Docker hostovi i grupisanje kontejnera po stack-u
ALTER TABLE servers ADD COLUMN IF NOT EXISTS is_docker_host BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE virtual_machines ADD COLUMN IF NOT EXISTS stack_name VARCHAR(100);
ALTER TABLE virtual_machines ADD COLUMN IF NOT EXISTS ports TEXT;
ALTER TABLE virtual_machines ADD COLUMN IF NOT EXISTS monitor_override BOOLEAN;
CREATE TABLE IF NOT EXISTS docker_stack_monitoring (
    hypervisor_id UUID         NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    stack_name    VARCHAR(100) NOT NULL,
    enabled       BOOLEAN      NOT NULL DEFAULT false,
    PRIMARY KEY (hypervisor_id, stack_name)
);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenants','users','ldap_configs','servers','ssh_keys','scripts']
    LOOP
        EXECUTE format(
            'DROP TRIGGER IF EXISTS trg_updated_at ON %I;
             CREATE TRIGGER trg_updated_at BEFORE UPDATE ON %I
             FOR EACH ROW EXECUTE FUNCTION set_updated_at();', t, t);
    END LOOP;
END $$;

-- Parcijalni unique indeksi — ogranicenje vazi SAMO za aktivne redove,
-- tako da "obrisano" (active=false) ime/username/slug ponovo postaje slobodno.
CREATE UNIQUE INDEX IF NOT EXISTS tenants_name_active_unique  ON tenants (name) WHERE active = true;
CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_active_unique  ON tenants (slug) WHERE active = true;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_active_unique ON users (username) WHERE active = true;
CREATE UNIQUE INDEX IF NOT EXISTS servers_name_tenant_active_unique ON servers (tenant_id, name) WHERE active = true;

-- ── Dozvola za upravljanje mreznim uredjajima (SNMP modul) ────────────────
ALTER TABLE operator_tenants ADD COLUMN IF NOT EXISTS perm_network_manage BOOLEAN NOT NULL DEFAULT FALSE;

-- NSRV_WARN_V1 (20.11.2026): pragovi upozorenja po serveru (NULL = globalni
-- iz config.py, 0 = ne prati) i prekidac mejla za upozorenja
ALTER TABLE servers ADD COLUMN IF NOT EXISTS warn_cpu_pct  SMALLINT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS warn_ram_pct  SMALLINT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS warn_disk_pct SMALLINT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS email_alerts  BOOLEAN NOT NULL DEFAULT true;

-- ── Raw+rollup retention konfiguracija po serveru (isti duh kao poll_interval_sec) ──
ALTER TABLE servers ADD COLUMN IF NOT EXISTS raw_retention_hours   INTEGER NOT NULL DEFAULT 72;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS rollup_bucket_minutes INTEGER NOT NULL DEFAULT 1;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS rollup_retention_days INTEGER NOT NULL DEFAULT 90;
ALTER TABLE servers DROP CONSTRAINT IF EXISTS servers_retention_check;
ALTER TABLE servers ADD CONSTRAINT servers_retention_check CHECK (
    raw_retention_hours > 0 AND rollup_bucket_minutes > 0 AND rollup_retention_days > 0
);

CREATE TABLE IF NOT EXISTS metrics_rollup (
    id              BIGSERIAL   PRIMARY KEY,
    server_id       UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    bucket_start    TIMESTAMPTZ NOT NULL,
    bucket_minutes  INTEGER     NOT NULL,
    sample_count    INTEGER     NOT NULL,
    cpu_avg NUMERIC(5,2), cpu_min NUMERIC(5,2), cpu_max NUMERIC(5,2),
    ram_avg NUMERIC(5,2), ram_min NUMERIC(5,2), ram_max NUMERIC(5,2),
    disk_avg NUMERIC(5,2), disk_min NUMERIC(5,2), disk_max NUMERIC(5,2),
    net_rx_kbps_avg NUMERIC(12,2), net_tx_kbps_avg NUMERIC(12,2),
    CONSTRAINT metrics_rollup_unique UNIQUE (server_id, bucket_start, bucket_minutes)
);
CREATE INDEX IF NOT EXISTS idx_metrics_rollup_server_time ON metrics_rollup (server_id, bucket_start DESC);

-- ── SNMP: mrezni uredjaji ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS network_devices (
    id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                    TEXT        NOT NULL,
    description             TEXT,
    ip_address              INET        NOT NULL,
    device_type             TEXT        NOT NULL DEFAULT 'other',
    vendor                  TEXT,
    snmp_port               INTEGER     NOT NULL DEFAULT 161,
    snmp_version            TEXT        NOT NULL DEFAULT 'v2c',
    community_enc           TEXT,
    v3_username             TEXT,
    v3_security_level       TEXT,
    v3_auth_protocol        TEXT,
    v3_auth_password_enc    TEXT,
    v3_priv_protocol        TEXT,
    v3_priv_password_enc    TEXT,
    poll_interval_sec       INTEGER     NOT NULL DEFAULT 60,
    raw_retention_hours     INTEGER     NOT NULL DEFAULT 72,
    rollup_bucket_minutes   INTEGER     NOT NULL DEFAULT 60,
    rollup_retention_days   INTEGER     NOT NULL DEFAULT 90,
    status                  TEXT        NOT NULL DEFAULT 'unknown',
    sys_descr               TEXT,
    sys_uptime_ticks        BIGINT,
    last_seen_at            TIMESTAMPTZ,
    last_error              TEXT,
    active                  BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT network_devices_snmp_version_check CHECK (snmp_version IN ('v2c', 'v3')),
    CONSTRAINT network_devices_status_check CHECK (status IN ('online', 'offline', 'warning', 'unknown')),
    CONSTRAINT network_devices_poll_interval_check CHECK (poll_interval_sec >= 10),
    CONSTRAINT network_devices_retention_check CHECK (
        raw_retention_hours > 0 AND rollup_bucket_minutes > 0 AND rollup_retention_days > 0
    )
);
ALTER TABLE network_devices ALTER COLUMN rollup_bucket_minutes SET DEFAULT 60;
-- naziv je jedinstven na svojoj lokaciji: indeks je u delu DEVICE_NAME_V2

-- Lokacija (fizicka/logicka grupa, npr. filijala/sajt) -- prosto tekstualno
-- polje sa autocomplete na frontend-u, ne posebna normalizovana tabela
-- (isti duh kao vendor polje) -- odluka od 11.8.2026, moze se kasnije
-- promoviti u posebnu tabelu ako zatreba.
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS location TEXT;
CREATE INDEX IF NOT EXISTS idx_network_devices_location ON network_devices (tenant_id, location);

-- Model uredjaja (npr. "RB4011", "Catalyst 2960") -- prosto tekstualno polje,
-- isti duh kao vendor/location. Odluka od 11.8.2026.
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS model TEXT;

-- sysObjectID (SNMPv2-MIB) -- za automatsko prepoznavanje modela uredjaja
-- (rack modul / biblioteka modela). SNMP_CLEANUP_R1, 13.11.2026.
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS sys_object_id TEXT;

-- Alarmi za mrezne uredjaje -- odvojeni toggle-i od server alarma (odluka od
-- 11.8.2026, ista podela kao alert_on_offline/recovery/warning za servere).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_network_offline BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_network_recovery BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_network_warning BOOLEAN NOT NULL DEFAULT false;

-- Dashboard "problematicni mrezni uredjaji" panel -- dashboard_dismissals
-- prosiren da podrzi i device_id (pored postojeceg server_id), tacno jedan
-- od ta dva mora biti postavljen. Odluka od 11.8.2026.
ALTER TABLE dashboard_dismissals ALTER COLUMN server_id DROP NOT NULL;
ALTER TABLE dashboard_dismissals ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES network_devices(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_dismissals_device_unique
    ON dashboard_dismissals (operator_id, device_id) WHERE device_id IS NOT NULL;
-- DASH_V2 (15.12.2026): i UPS i NAS u listi problema -- tacno jedan cilj po redu.
-- Strani kljucevi na ups_devices/nas_devices dodaju se ispod, kad te tabele postoje.
ALTER TABLE dashboard_dismissals ADD COLUMN IF NOT EXISTS ups_id UUID;
ALTER TABLE dashboard_dismissals ADD COLUMN IF NOT EXISTS nas_id UUID;
ALTER TABLE dashboard_dismissals ADD COLUMN IF NOT EXISTS service_id UUID;   -- SERVICES_V1
ALTER TABLE dashboard_dismissals ADD COLUMN IF NOT EXISTS domain_id UUID;    -- DOMAINS_V1
ALTER TABLE dashboard_dismissals DROP CONSTRAINT IF EXISTS dashboard_dismissals_target_check;
ALTER TABLE dashboard_dismissals ADD CONSTRAINT dashboard_dismissals_target_check CHECK (
    num_nonnulls(server_id, device_id, ups_id, nas_id, service_id, domain_id) = 1
);
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_dismissals_ups_unique
    ON dashboard_dismissals (operator_id, ups_id) WHERE ups_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_dismissals_nas_unique
    ON dashboard_dismissals (operator_id, nas_id) WHERE nas_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_dismissals_service_unique
    ON dashboard_dismissals (operator_id, service_id) WHERE service_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_dismissals_domain_unique
    ON dashboard_dismissals (operator_id, domain_id) WHERE domain_id IS NOT NULL;
-- "od kada traje" i vracanje sakrivenog problema traze poslednji prelaz resursa
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_log (resource_id, occurred_at DESC) WHERE resource_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS network_device_interfaces (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id       UUID        NOT NULL REFERENCES network_devices(id) ON DELETE CASCADE,
    if_index        INTEGER     NOT NULL,
    if_name         TEXT,
    if_descr        TEXT,
    if_alias        TEXT,
    if_type         TEXT,
    if_speed_bps    BIGINT,
    mac_address     TEXT,
    admin_status    TEXT,
    oper_status     TEXT,
    last_change_at  TIMESTAMPTZ,
    last_polled_at  TIMESTAMPTZ,
    CONSTRAINT network_device_interfaces_unique UNIQUE (device_id, if_index)
);
CREATE INDEX IF NOT EXISTS idx_ndi_device ON network_device_interfaces (device_id);
-- NW_WARN_V1 (20.11.2026): network warning logika
-- warning po interfejsu: 'errors' | 'discards' | NULL
ALTER TABLE network_device_interfaces ADD COLUMN IF NOT EXISTS warning TEXT;
-- vrsta POTVRDJENOG warninga uredjaja (za odluku o mejlu) i prekidac mejla
-- za upozorenja po uredjaju (offline/oporavak idu po tenant prekidacima)
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS warning_kind TEXT;
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS email_alerts BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS network_device_interface_metrics (
    id              BIGSERIAL   PRIMARY KEY,
    interface_id    UUID        NOT NULL REFERENCES network_device_interfaces(id) ON DELETE CASCADE,
    collected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    in_kbps         NUMERIC(12,2),
    out_kbps        NUMERIC(12,2),
    in_errors       BIGINT,
    out_errors      BIGINT,
    in_discards     BIGINT,
    out_discards    BIGINT,
    oper_status     TEXT
);
CREATE INDEX IF NOT EXISTS idx_ndim_iface_time ON network_device_interface_metrics (interface_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS network_device_interface_metrics_rollup (
    id              BIGSERIAL   PRIMARY KEY,
    interface_id    UUID        NOT NULL REFERENCES network_device_interfaces(id) ON DELETE CASCADE,
    bucket_start    TIMESTAMPTZ NOT NULL,
    bucket_minutes  INTEGER     NOT NULL,
    sample_count    INTEGER     NOT NULL,
    in_kbps_avg NUMERIC(12,2), in_kbps_min NUMERIC(12,2), in_kbps_max NUMERIC(12,2),
    out_kbps_avg NUMERIC(12,2), out_kbps_min NUMERIC(12,2), out_kbps_max NUMERIC(12,2),
    in_errors_sum BIGINT, out_errors_sum BIGINT,
    in_discards_sum BIGINT, out_discards_sum BIGINT,
    CONSTRAINT ndim_rollup_unique UNIQUE (interface_id, bucket_start, bucket_minutes)
);
CREATE INDEX IF NOT EXISTS idx_ndim_rollup_iface_time ON network_device_interface_metrics_rollup (interface_id, bucket_start DESC);
CREATE TABLE IF NOT EXISTS pending_notifications (
    id              BIGSERIAL   PRIMARY KEY,
    tenant_id       UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    resource_type   TEXT        NOT NULL,
    resource_id     UUID        NOT NULL,
    resource_name   TEXT        NOT NULL,
    old_status      TEXT        NOT NULL,
    new_status      TEXT        NOT NULL,
    error_message   TEXT,
    cpu_percent     NUMERIC(5,2),
    ram_percent     NUMERIC(5,2),
    disk_percent    NUMERIC(5,2),
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pending_notifications_tenant ON pending_notifications (tenant_id, occurred_at);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_updated_at' AND tgrelid = 'network_devices'::regclass) THEN
        CREATE TRIGGER trg_updated_at BEFORE UPDATE ON network_devices
            FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO backplane;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO backplane;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO backplane;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO backplane;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO backplane;

INSERT INTO schema_versions (version, description)
VALUES (1, 'Inicijalna sema')
ON CONFLICT (version) DO NOTHING;

-- UPS uredjaji -- SOPSTVENA kategorija, ne mrezni uredjaji (nemaju funkciju
-- u mrezi). Odluka 9.11.2026. Prva faza samo NUT izvor (source='nut'),
-- SNMP (RFC 1628 / vendor MIB) se dodaje kad bude uredjaja za test.
CREATE TABLE IF NOT EXISTS ups_devices (
    id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                  TEXT        NOT NULL,
    description           TEXT,
    location              TEXT,
    source                TEXT        NOT NULL DEFAULT 'nut',
    host                  TEXT        NOT NULL,
    port              INTEGER     NOT NULL DEFAULT 3493,
    device_name          TEXT        NOT NULL DEFAULT 'ups',
    username          TEXT,
    password_enc      TEXT,
    poll_interval_sec     INTEGER     NOT NULL DEFAULT 15,
    raw_retention_hours   INTEGER     NOT NULL DEFAULT 72,
    rollup_bucket_minutes INTEGER     NOT NULL DEFAULT 5,
    rollup_retention_days INTEGER     NOT NULL DEFAULT 90,
    status                TEXT        NOT NULL DEFAULT 'unknown',
    ups_status_raw        TEXT,
    replace_battery       BOOLEAN     NOT NULL DEFAULT FALSE,
    manufacturer          TEXT,
    model                 TEXT,
    firmware              TEXT,
    ups_type              TEXT,
    raw_vars              JSONB,
    last_seen_at          TIMESTAMPTZ,
    last_error            TEXT,
    active                BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by            UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT ups_devices_source_check CHECK (source IN ('nut', 'viewpower', 'snmp')),
    CONSTRAINT ups_devices_status_check CHECK (status IN
        ('online', 'warning', 'on_battery', 'low_battery', 'offline', 'unknown')),
    CONSTRAINT ups_devices_poll_interval_check CHECK (poll_interval_sec >= 10),
    CONSTRAINT ups_devices_retention_check CHECK (
        raw_retention_hours > 0 AND rollup_bucket_minutes > 0 AND rollup_retention_days > 0)
);
CREATE INDEX IF NOT EXISTS idx_ups_devices_tenant ON ups_devices (tenant_id);

-- ups_devices_rename_2026_11: neutralna imena kolona (vise izvora: NUT, ViewPower...)
-- i 'viewpower' kao dozvoljen izvor. Idempotentno za postojece instalacije.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ups_devices' AND column_name='nut_port') THEN
    ALTER TABLE ups_devices RENAME COLUMN nut_port TO port;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ups_devices' AND column_name='nut_ups_name') THEN
    ALTER TABLE ups_devices RENAME COLUMN nut_ups_name TO device_name;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ups_devices' AND column_name='nut_username') THEN
    ALTER TABLE ups_devices RENAME COLUMN nut_username TO username;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ups_devices' AND column_name='nut_password_enc') THEN
    ALTER TABLE ups_devices RENAME COLUMN nut_password_enc TO password_enc;
  END IF;
END $$;
ALTER TABLE ups_devices DROP CONSTRAINT IF EXISTS ups_devices_source_check;
ALTER TABLE ups_devices ADD CONSTRAINT ups_devices_source_check CHECK (source IN ('nut', 'viewpower', 'snmp'));
-- 13.11.2026: dnevnik dogadjaja izvora (ViewPower) i poll 15s
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS last_event_id BIGINT;
ALTER TABLE ups_devices ALTER COLUMN poll_interval_sec SET DEFAULT 15;
-- UPS_SNMP_SOURCE (7.12.2026): SNMP izvor (RFC 1628 UPS-MIB, MikroTik profil).
-- Imena kolona ista kao u network_devices -> deli se snmp._build_auth().
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS snmp_version         TEXT NOT NULL DEFAULT 'v2c';
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS community_enc        TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_username          TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_security_level    TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_auth_protocol     TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_auth_password_enc TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_priv_protocol     TEXT;
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS v3_priv_password_enc TEXT;
ALTER TABLE ups_devices DROP CONSTRAINT IF EXISTS ups_devices_snmp_version_check;
ALTER TABLE ups_devices ADD CONSTRAINT ups_devices_snmp_version_check CHECK (snmp_version IN ('v2c', 'v3'));

-- Raw UPS metrike. battery_charge je NULL kad je vrednost nepouzdana
-- (npr. Megatec drajver javlja napon po celiji -> charge 0 uz OL bez LB).
CREATE TABLE IF NOT EXISTS ups_metrics (
    id                  BIGSERIAL   PRIMARY KEY,
    ups_id              UUID        NOT NULL REFERENCES ups_devices(id) ON DELETE CASCADE,
    collected_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status              TEXT,
    battery_charge      NUMERIC(5,1),
    battery_runtime_sec INTEGER,
    battery_voltage     NUMERIC(7,2),
    load_percent        NUMERIC(5,1),
    input_voltage       NUMERIC(6,1),
    output_voltage      NUMERIC(6,1),
    input_frequency     NUMERIC(5,2),
    temperature         NUMERIC(5,1)
);
CREATE INDEX IF NOT EXISTS idx_ups_metrics_ups_time ON ups_metrics (ups_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS ups_metrics_rollup (
    id                  BIGSERIAL   PRIMARY KEY,
    ups_id              UUID        NOT NULL REFERENCES ups_devices(id) ON DELETE CASCADE,
    bucket_start        TIMESTAMPTZ NOT NULL,
    bucket_minutes      INTEGER     NOT NULL,
    sample_count        INTEGER     NOT NULL,
    load_avg NUMERIC(5,1), load_min NUMERIC(5,1), load_max NUMERIC(5,1),
    charge_avg NUMERIC(5,1), charge_min NUMERIC(5,1),
    runtime_min_sec INTEGER,
    input_v_avg NUMERIC(6,1), input_v_min NUMERIC(6,1), input_v_max NUMERIC(6,1),
    output_v_avg NUMERIC(6,1),
    temp_avg NUMERIC(5,1), temp_max NUMERIC(5,1),
    on_battery_samples  INTEGER     NOT NULL DEFAULT 0,
    CONSTRAINT ups_rollup_unique UNIQUE (ups_id, bucket_start, bucket_minutes)
);

-- Alarmi za UPS -- odvojen set toggle-a (odluka 9.11.2026).
-- on_battery pokriva i on_battery i low_battery; ti statusi i oporavak
-- posle baterije idu mejlom ODMAH (mimo digest kasnjenja).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_ups_on_battery BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_ups_offline    BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_ups_recovery   BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_ups_warning    BOOLEAN NOT NULL DEFAULT false;

-- Dozvola za upravljanje UPS uredjajima -- odvojena od perm_network_manage.
ALTER TABLE operator_tenants ADD COLUMN IF NOT EXISTS perm_ups_manage BOOLEAN NOT NULL DEFAULT FALSE;

-- ── NAS (NAS_V1, 7.12.2026) ─────────────────────────────────────────────────
-- Sopstvena kategorija (kao UPS). Izvori su adapteri: 'truenas' (REST API),
-- 'synology', 'qnap' i 'wd' (SNMP). Trenutno stanje pool-ova, diskova i alarma
-- izvora cuva se kao JSONB (zamenjuje se svakim poll-om); istorija u
-- nas_metrics / nas_pool_metrics sa rollup-om od pocetka.
CREATE TABLE IF NOT EXISTS nas_devices (
    id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                  TEXT        NOT NULL,
    description           TEXT,
    location              TEXT,
    source                TEXT        NOT NULL DEFAULT 'truenas',
    host                  TEXT        NOT NULL,
    port                  INTEGER     NOT NULL DEFAULT 443,
    scheme                TEXT        NOT NULL DEFAULT 'https',
    verify_tls            BOOLEAN     NOT NULL DEFAULT FALSE,
    api_key_enc           TEXT,
    poll_interval_sec     INTEGER     NOT NULL DEFAULT 60,
    warn_pool_pct         SMALLINT,               -- NULL = globalni prag, 0 = ne prati
    warn_disk_temp_c      SMALLINT,               -- NULL = globalni prag, 0 = ne prati
    email_alerts          BOOLEAN     NOT NULL DEFAULT TRUE,
    raw_retention_hours   INTEGER     NOT NULL DEFAULT 72,
    rollup_bucket_minutes INTEGER     NOT NULL DEFAULT 60,
    rollup_retention_days INTEGER     NOT NULL DEFAULT 365,
    status                TEXT        NOT NULL DEFAULT 'unknown',
    pool_alarm            BOOLEAN     NOT NULL DEFAULT FALSE,
    version               TEXT,
    hostname              TEXT,
    model                 TEXT,
    cpu_model             TEXT,
    cores                 INTEGER,
    physmem               BIGINT,
    uptime_sec            BIGINT,
    load1                 NUMERIC(7,2),
    max_disk_temp         NUMERIC(5,1),
    pools                 JSONB,
    disks                 JSONB,
    alerts                JSONB,
    seen_alerts           JSONB,
    last_seen_at          TIMESTAMPTZ,
    last_error            TEXT,
    active                BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by            UUID        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT nas_devices_source_check CHECK (source IN ('truenas', 'synology', 'qnap', 'wd')),
    CONSTRAINT nas_devices_scheme_check CHECK (scheme IN ('http', 'https')),
    CONSTRAINT nas_devices_status_check CHECK (status IN ('online', 'warning', 'offline', 'unknown')),
    CONSTRAINT nas_devices_poll_interval_check CHECK (poll_interval_sec >= 15),
    CONSTRAINT nas_devices_retention_check CHECK (
        raw_retention_hours > 0 AND rollup_bucket_minutes > 0 AND rollup_retention_days > 0)
);
CREATE INDEX IF NOT EXISTS idx_nas_devices_tenant ON nas_devices (tenant_id);

CREATE TABLE IF NOT EXISTS nas_metrics (
    id             BIGSERIAL   PRIMARY KEY,
    nas_id         UUID        NOT NULL REFERENCES nas_devices(id) ON DELETE CASCADE,
    collected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status         TEXT,
    load1          NUMERIC(7,2),
    load5          NUMERIC(7,2),
    load15         NUMERIC(7,2),
    max_disk_temp  NUMERIC(5,1),
    cpu_temp       NUMERIC(5,1),
    sys_temp       NUMERIC(5,1)
);
CREATE INDEX IF NOT EXISTS idx_nas_metrics_nas_time ON nas_metrics (nas_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS nas_pool_metrics (
    id             BIGSERIAL   PRIMARY KEY,
    nas_id         UUID        NOT NULL REFERENCES nas_devices(id) ON DELETE CASCADE,
    pool_name      TEXT        NOT NULL,
    collected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    capacity_pct   NUMERIC(5,1),
    allocated      BIGINT,
    size           BIGINT
);
CREATE INDEX IF NOT EXISTS idx_nas_pool_metrics_nas_time ON nas_pool_metrics (nas_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS nas_metrics_rollup (
    id              BIGSERIAL   PRIMARY KEY,
    nas_id          UUID        NOT NULL REFERENCES nas_devices(id) ON DELETE CASCADE,
    bucket_start    TIMESTAMPTZ NOT NULL,
    bucket_minutes  INTEGER     NOT NULL,
    sample_count    INTEGER     NOT NULL,
    load_avg NUMERIC(7,2), load_max NUMERIC(7,2),
    temp_avg NUMERIC(5,1), temp_max NUMERIC(5,1),
    cpu_temp_max NUMERIC(5,1), sys_temp_max NUMERIC(5,1),
    warning_samples INTEGER     NOT NULL DEFAULT 0,
    CONSTRAINT nas_rollup_unique UNIQUE (nas_id, bucket_start, bucket_minutes)
);

CREATE TABLE IF NOT EXISTS nas_pool_metrics_rollup (
    id              BIGSERIAL   PRIMARY KEY,
    nas_id          UUID        NOT NULL REFERENCES nas_devices(id) ON DELETE CASCADE,
    pool_name       TEXT        NOT NULL,
    bucket_start    TIMESTAMPTZ NOT NULL,
    bucket_minutes  INTEGER     NOT NULL,
    sample_count    INTEGER     NOT NULL,
    cap_avg NUMERIC(5,1), cap_max NUMERIC(5,1), alloc_max BIGINT, size_max BIGINT,
    CONSTRAINT nas_pool_rollup_unique UNIQUE (nas_id, pool_name, bucket_start, bucket_minutes)
);
-- NAS_HIST_V1 (8.12.2026): temperature CPU-a i sistema kroz vreme (za postojece baze)
ALTER TABLE nas_metrics        ADD COLUMN IF NOT EXISTS cpu_temp     NUMERIC(5,1);
ALTER TABLE nas_metrics        ADD COLUMN IF NOT EXISTS sys_temp     NUMERIC(5,1);
ALTER TABLE nas_metrics_rollup ADD COLUMN IF NOT EXISTS cpu_temp_max NUMERIC(5,1);
ALTER TABLE nas_metrics_rollup ADD COLUMN IF NOT EXISTS sys_temp_max NUMERIC(5,1);

-- Alarmi za NAS -- odvojen set prekidaca. Pool problem/oporavak ide mejlom
-- ODMAH (jednom po promeni), dogadjaji izvora (WARNING+) u digestu.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_nas_offline  BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_nas_recovery BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_nas_warning  BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_nas_pool     BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_nas_events   BOOLEAN NOT NULL DEFAULT true;

-- Dozvola za upravljanje NAS uredjajima.
ALTER TABLE operator_tenants ADD COLUMN IF NOT EXISTS perm_nas_manage BOOLEAN NOT NULL DEFAULT FALSE;
-- NAS_SYNO_V1 (7.12.2026): Synology izvor (SNMP) -- kolone kao u network_devices
-- (deli se snmp._build_auth); pool_problem_keys = trenutni problemi sa pool-om
-- (svaki NOV salje jedan hitan mejl); info = identitet izvora (temp. sistema, azuriranje...)
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS snmp_version         TEXT NOT NULL DEFAULT 'v2c';
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS community_enc        TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_username          TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_security_level    TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_auth_protocol     TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_auth_password_enc TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_priv_protocol     TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS v3_priv_password_enc TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS pool_problem_keys    JSONB;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS info                 JSONB;
ALTER TABLE nas_devices DROP CONSTRAINT IF EXISTS nas_devices_source_check;
ALTER TABLE nas_devices ADD CONSTRAINT nas_devices_source_check CHECK (source IN ('truenas', 'synology', 'qnap', 'wd'));
ALTER TABLE nas_devices DROP CONSTRAINT IF EXISTS nas_devices_snmp_version_check;
ALTER TABLE nas_devices ADD CONSTRAINT nas_devices_snmp_version_check CHECK (snmp_version IN ('v2c', 'v3'));
GRANT SELECT, INSERT, UPDATE, DELETE ON nas_devices, nas_metrics, nas_pool_metrics,
    nas_metrics_rollup, nas_pool_metrics_rollup TO backplane;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO backplane;

-- ── Infrastruktura: lokacije (sobe), rackovi, uredjaji u racku (13.11.2026) ──
-- Fizicka dokumentacija -- nista ovde ne menja mrezu. Sve je po tenantu.
-- Izgled uredjaja dolazi iz biblioteke modela (backend/app/device_models),
-- infra_devices.model_id je MEKA referenca na id modela (nije FK).

CREATE TABLE IF NOT EXISTS infra_rooms (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    location    TEXT,                       -- zgrada / adresa (isti duh kao network_devices.location)
    floor       TEXT,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT infra_rooms_name_unique UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS infra_racks (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id         UUID        NOT NULL REFERENCES infra_rooms(id) ON DELETE CASCADE,
    name            TEXT        NOT NULL,
    height_u        INTEGER     NOT NULL DEFAULT 42,
    units_from_top  BOOLEAN     NOT NULL DEFAULT FALSE,  -- U1 na vrhu (kako je odstampano na racku)
    sort_order      INTEGER     NOT NULL DEFAULT 0,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT infra_racks_name_unique UNIQUE (room_id, name),
    CONSTRAINT infra_racks_height_check CHECK (height_u BETWEEN 1 AND 60)
);
CREATE INDEX IF NOT EXISTS idx_infra_racks_room ON infra_racks (room_id);

-- Uredjaj u sobi: u racku (rack_id + rack_position) ili "bez mesta" u sobi.
-- rack_position = NAJNIZI broj U koji uredjaj zauzima (nezavisno od smera
-- numeracije racka). Preklapanje se proverava u aplikaciji (u transakciji,
-- uz zakljucan red racka).
-- Veza sa monitoringom: najvise jedna (mreza / server / UPS / NAS); brisanje
-- monitorisanog uredjaja NE brise dokumentaciju (SET NULL).
CREATE TABLE IF NOT EXISTS infra_devices (
    id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    room_id            UUID        NOT NULL REFERENCES infra_rooms(id) ON DELETE CASCADE,
    rack_id            UUID        REFERENCES infra_racks(id) ON DELETE SET NULL,
    rack_position      INTEGER,
    height_u           INTEGER     NOT NULL DEFAULT 1,  -- kopija iz modela pri dodavanju
    model_id           TEXT,
    name               TEXT        NOT NULL,
    serial_number      TEXT,
    notes              TEXT,
    network_device_id  UUID        REFERENCES network_devices(id) ON DELETE SET NULL,
    server_id          UUID        REFERENCES servers(id) ON DELETE SET NULL,
    ups_id             UUID        REFERENCES ups_devices(id) ON DELETE SET NULL,
    nas_id             UUID        REFERENCES nas_devices(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT infra_devices_place_check CHECK ((rack_id IS NULL) = (rack_position IS NULL)),
    CONSTRAINT infra_devices_pos_check CHECK (rack_position IS NULL OR rack_position >= 1),
    CONSTRAINT infra_devices_height_check CHECK (height_u BETWEEN 1 AND 60),
    CONSTRAINT infra_devices_link_check CHECK (num_nonnulls(network_device_id, server_id, ups_id, nas_id) <= 1)
);
CREATE INDEX IF NOT EXISTS idx_infra_devices_room ON infra_devices (room_id);
CREATE INDEX IF NOT EXISTS idx_infra_devices_rack ON infra_devices (rack_id);
CREATE UNIQUE INDEX IF NOT EXISTS infra_devices_netdev_unique ON infra_devices (network_device_id) WHERE network_device_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS infra_devices_server_unique ON infra_devices (server_id) WHERE server_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS infra_devices_ups_unique    ON infra_devices (ups_id) WHERE ups_id IS NOT NULL;
-- RACK_NAS_V1 (8.12.2026): veza sa NAS-om iz monitoringa (za postojece baze)
ALTER TABLE infra_devices ADD COLUMN IF NOT EXISTS nas_id UUID REFERENCES nas_devices(id) ON DELETE SET NULL;
ALTER TABLE infra_devices DROP CONSTRAINT IF EXISTS infra_devices_link_check;
ALTER TABLE infra_devices ADD CONSTRAINT infra_devices_link_check
    CHECK (num_nonnulls(network_device_id, server_id, ups_id, nas_id) <= 1);
CREATE UNIQUE INDEX IF NOT EXISTS infra_devices_nas_unique    ON infra_devices (nas_id) WHERE nas_id IS NOT NULL;

-- Kad rack nestane (ON DELETE SET NULL) pozicija gubi smisao -- brise se i ona,
-- inace bi infra_devices_place_check oborio brisanje racka.
CREATE OR REPLACE FUNCTION infra_devices_clear_position() RETURNS trigger AS $$
BEGIN
    IF NEW.rack_id IS NULL THEN
        NEW.rack_position := NULL;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_infra_devices_clear_position ON infra_devices;
CREATE TRIGGER trg_infra_devices_clear_position
    BEFORE UPDATE OF rack_id ON infra_devices
    FOR EACH ROW EXECUTE FUNCTION infra_devices_clear_position();

GRANT SELECT, INSERT, UPDATE, DELETE ON infra_rooms, infra_racks, infra_devices TO backplane;

-- ── Infrastruktura: podaci o portovima i kablovi (pecovanje) (13.11.2026) ──
-- Portovi se NE prepisuju u bazu -- spisak portova uvek dolazi iz modela.
-- Ovde se cuva samo ono sto korisnik unese (modul u SFP slotu, oznaka) i
-- kablovi. Port se identifikuje kljucem iz modela (port_key): ime porta, a
-- za combo SFP "ime@sfp" (combo deli ime sa RJ45 parom).

CREATE TABLE IF NOT EXISTS infra_port_info (
    device_id   UUID        NOT NULL REFERENCES infra_devices(id) ON DELETE CASCADE,
    port_key    TEXT        NOT NULL,
    module      TEXT,                   -- SFP: 'none' = prazan slot, inace tip modula
    label       TEXT,
    notes       TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (device_id, port_key)
);

-- Kabl ima tacno dva kraja. Strana (front/rear) je bitna samo kod panela
-- (patch / opticki): prednja strana = patch kabl, zadnja = instalacija.
-- Ostali uredjaji imaju samo 'front' (sam port).
CREATE TABLE IF NOT EXISTS infra_cables (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    cable_type  TEXT,
    color       TEXT,
    length_m    NUMERIC(7,2),
    label       TEXT,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT infra_cables_length_check CHECK (length_m IS NULL OR length_m > 0)
);
CREATE INDEX IF NOT EXISTS idx_infra_cables_tenant ON infra_cables (tenant_id);

CREATE TABLE IF NOT EXISTS infra_cable_ends (
    cable_id    UUID        NOT NULL REFERENCES infra_cables(id) ON DELETE CASCADE,
    end_no      SMALLINT    NOT NULL,
    device_id   UUID        NOT NULL REFERENCES infra_devices(id) ON DELETE CASCADE,
    port_key    TEXT        NOT NULL,
    side        TEXT        NOT NULL DEFAULT 'front',
    PRIMARY KEY (cable_id, end_no),
    CONSTRAINT infra_cable_ends_end_check  CHECK (end_no IN (1, 2)),
    CONSTRAINT infra_cable_ends_side_check CHECK (side IN ('front', 'rear')),
    -- jedan kabl po strani porta
    CONSTRAINT infra_cable_ends_port_unique UNIQUE (device_id, port_key, side)
);

-- Kad nestane uredjaj, nestaje i kraj kabla (CASCADE) -- kabl sa jednim
-- krajem nema smisla, brise se ceo.
CREATE OR REPLACE FUNCTION infra_cable_ends_cleanup() RETURNS trigger AS $$
BEGIN
    DELETE FROM infra_cables c WHERE c.id = OLD.cable_id
       AND (SELECT COUNT(*) FROM infra_cable_ends e WHERE e.cable_id = OLD.cable_id) < 2;
    RETURN NULL;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_infra_cable_ends_cleanup ON infra_cable_ends;
CREATE TRIGGER trg_infra_cable_ends_cleanup
    AFTER DELETE ON infra_cable_ends
    FOR EACH ROW EXECUTE FUNCTION infra_cable_ends_cleanup();

GRANT SELECT, INSERT, UPDATE, DELETE ON infra_port_info, infra_cables, infra_cable_ends TO backplane;

-- RACK_NIC_V1 (20.11.2026): mrezni portovi servera u racku (samo Zoom prikaz).
-- server_nics: fizicki NIC-ovi iz monitoringa (poslednje vidjeno stanje).
CREATE TABLE IF NOT EXISTS server_nics (
    server_id     UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    mac           TEXT,
    speed_mbps    INTEGER,
    oper_status   TEXT,
    last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (server_id, name)
);
-- infra_device_nics: rucno dodati portovi stavke u racku (iLO/iDRAC, nemonitorisani)
CREATE TABLE IF NOT EXISTS infra_device_nics (
    device_id  UUID     NOT NULL REFERENCES infra_devices(id) ON DELETE CASCADE,
    name       TEXT     NOT NULL,
    type       TEXT     NOT NULL DEFAULT 'rj45',
    sort       SMALLINT NOT NULL DEFAULT 0,
    PRIMARY KEY (device_id, name),
    CONSTRAINT infra_device_nics_type_check CHECK (type IN ('rj45', 'sfp', 'sfp+', 'sfp28', 'qsfp+'))
);
GRANT SELECT, INSERT, UPDATE, DELETE ON server_nics, infra_device_nics TO backplane;

-- ── Infrastruktura: lokacija (objekat) -> prostorija -> rack (13.11.2026) ──
-- infra_rooms su do sada bile "lokacije"; sada su PROSTORIJE unutar lokacije.
-- Postojece prostorije dobijaju lokaciju po polju "Zgrada / adresa"
-- (infra_rooms.location); bez njega idu u "Glavna lokacija".

CREATE TABLE IF NOT EXISTS infra_sites (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    address     TEXT,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT infra_sites_name_unique UNIQUE (tenant_id, name)
);

ALTER TABLE infra_rooms ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES infra_sites(id) ON DELETE RESTRICT;

INSERT INTO infra_sites (tenant_id, name)
SELECT DISTINCT tenant_id, COALESCE(NULLIF(btrim(location), ''), 'Glavna lokacija')
FROM infra_rooms WHERE site_id IS NULL
ON CONFLICT (tenant_id, name) DO NOTHING;

UPDATE infra_rooms r SET site_id = s.id
FROM infra_sites s
WHERE r.site_id IS NULL AND s.tenant_id = r.tenant_id
  AND s.name = COALESCE(NULLIF(btrim(r.location), ''), 'Glavna lokacija');

ALTER TABLE infra_rooms ALTER COLUMN site_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_infra_rooms_site ON infra_rooms (site_id);

-- naziv prostorije je jedinstven u okviru lokacije (ne vise celog tenanta)
ALTER TABLE infra_rooms DROP CONSTRAINT IF EXISTS infra_rooms_name_unique;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'infra_rooms_site_name_unique') THEN
        ALTER TABLE infra_rooms ADD CONSTRAINT infra_rooms_site_name_unique UNIQUE (site_id, name);
    END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON infra_sites TO backplane;

-- ── RACK_ATTACH_V1: logicka veza stavki u racku (20.11.2026) ──
-- npr. ekstenzija (JBOD) -> NAS/server. Nije kabl: ne ulazi u pecovanje ni trace.
ALTER TABLE infra_devices ADD COLUMN IF NOT EXISTS attached_to_id UUID REFERENCES infra_devices(id) ON DELETE SET NULL;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'infra_devices_attach_self_check') THEN
        ALTER TABLE infra_devices ADD CONSTRAINT infra_devices_attach_self_check
            CHECK (attached_to_id IS NULL OR attached_to_id <> id);
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_infra_devices_attached ON infra_devices (attached_to_id) WHERE attached_to_id IS NOT NULL;

-- ── WEBPROXY_V1: web interfejs uredjaja kroz Backplane (2.12.2026) ──
-- port iz opsega (Nginx) vezan za korisnika, IP i token; istice posle neaktivnosti
CREATE TABLE IF NOT EXISTS web_proxy_sessions (
    port            INTEGER     PRIMARY KEY,
    token           TEXT        NOT NULL,
    client_ip       INET        NOT NULL,
    user_id         UUID        REFERENCES users(id) ON DELETE CASCADE,
    username        TEXT,
    tenant_id       UUID        REFERENCES tenants(id) ON DELETE CASCADE,
    resource_type   TEXT        NOT NULL,
    resource_id     UUID        NOT NULL,
    target_scheme   TEXT        NOT NULL CHECK (target_scheme IN ('http', 'https')),
    target_host     TEXT        NOT NULL,
    target_port     INTEGER     NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_web_proxy_sessions_resource ON web_proxy_sessions (resource_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON web_proxy_sessions TO backplane;

-- web interfejs mreznog uredjaja: NULL = automatski (HTTPS 443 pa HTTP 80)
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS web_scheme TEXT;
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS web_port   INTEGER;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'network_devices_web_check') THEN
        ALTER TABLE network_devices ADD CONSTRAINT network_devices_web_check CHECK (
            (web_scheme IS NULL OR web_scheme IN ('http', 'https')) AND
            (web_port IS NULL OR web_port BETWEEN 1 AND 65535));
    END IF;
END $$;

-- NASWEB_V1: web interfejs NAS-a; NULL = automatski (Synology 5001/5000, QNAP 443/8080, TrueNAS kao API)
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS web_scheme TEXT;
ALTER TABLE nas_devices ADD COLUMN IF NOT EXISTS web_port   INTEGER;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nas_devices_web_check') THEN
        ALTER TABLE nas_devices ADD CONSTRAINT nas_devices_web_check CHECK (
            (web_scheme IS NULL OR web_scheme IN ('http', 'https')) AND
            (web_port IS NULL OR web_port BETWEEN 1 AND 65535));
    END IF;
END $$;

-- ── WEBPROXY_SRV_V1: web interfejs servera + upravljacka kartica (iLO/iDRAC/IPMI) ──
-- web_*: Proxmox/ESXi imaju podrazumevani web (8006/443), ostali samo ako je podeseno
ALTER TABLE servers ADD COLUMN IF NOT EXISTS web_scheme  TEXT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS web_port    INTEGER;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mgmt_ip     INET;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mgmt_scheme TEXT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mgmt_port   INTEGER;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'servers_web_check') THEN
        ALTER TABLE servers ADD CONSTRAINT servers_web_check CHECK (
            (web_scheme  IS NULL OR web_scheme  IN ('http', 'https')) AND
            (mgmt_scheme IS NULL OR mgmt_scheme IN ('http', 'https')) AND
            (web_port  IS NULL OR web_port  BETWEEN 1 AND 65535) AND
            (mgmt_port IS NULL OR mgmt_port BETWEEN 1 AND 65535));
    END IF;
END $$;

-- ── PATCHING_V1: rucni patching servera (2.12.2026) ──
-- patch_require_approval: primenu (ne proveru) mora da odobri superadmin
-- patch_mute_until: dok traje azuriranje (+10 min) nema mejla/automatizacije za promene statusa
ALTER TABLE servers ADD COLUMN IF NOT EXISTS patch_require_approval BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS patch_mute_until TIMESTAMPTZ;
-- WINRM_FB_V1: kojim putem je prosao poslednji uspesan poll (ssh | fallback | winrm)
ALTER TABLE servers ADD COLUMN IF NOT EXISTS conn_via VARCHAR(10);

-- BACKUP_KEY_V1: ENCRYPTION_KEY sifrovan backup lozinkom (scrypt + AES-GCM) -- ide u svaki
-- *.smbak backup; sama backup lozinka se NE cuva. Jedan red (id=1).
CREATE TABLE IF NOT EXISTS backup_settings (
    id          INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    wrapped_key JSONB,
    updated_at  TIMESTAMPTZ,
    updated_by  UUID        REFERENCES users(id) ON DELETE SET NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON backup_settings TO backplane;
CREATE TABLE IF NOT EXISTS patch_runs (
    id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    server_id          UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    os_family          TEXT,                    -- debian | rhel | alpine | windows
    status             TEXT        NOT NULL DEFAULT 'checking',
    packages           JSONB,                   -- rezultat provere
    held_back          JSONB,                   -- apt "kept back"
    selected           JSONB,                   -- NULL = sve
    pause_updaters     BOOLEAN     NOT NULL DEFAULT false,
    paused_units       JSONB,
    blockers           JSONB,                   -- {locks, updaters} pri proveri
    check_output       TEXT,
    apply_output       TEXT,
    error              TEXT,
    failure_reason     JSONB,                   -- {code, title, detail, hint}
    reboot_required    BOOLEAN,
    reboot_packages    JSONB,
    remote             JSONB,                   -- {platform, mode} kad je azuriranje pokrenuto na serveru
    checked_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
    checked_by_name    TEXT,
    requested_by       UUID        REFERENCES users(id) ON DELETE SET NULL,
    requested_by_name  TEXT,
    approved_by        UUID        REFERENCES users(id) ON DELETE SET NULL,
    approved_by_name   TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    check_done_at      TIMESTAMPTZ,
    requested_at       TIMESTAMPTZ,
    started_at         TIMESTAMPTZ,
    completed_at       TIMESTAMPTZ,
    CONSTRAINT patch_runs_status_check CHECK (status IN ('checking', 'check_failed', 'up_to_date', 'available',
        'pending_approval', 'running', 'completed', 'failed', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_patch_runs_server ON patch_runs (server_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patch_runs_tenant ON patch_runs (tenant_id, created_at DESC);
-- najvise jedna provera ili primena u toku po serveru
CREATE UNIQUE INDEX IF NOT EXISTS patch_runs_one_active ON patch_runs (server_id) WHERE status IN ('checking', 'running');
GRANT SELECT, INSERT, UPDATE, DELETE ON patch_runs TO backplane;
-- AUTO_EVENTS_V5 (16.12.2026): sta je vec javljeno dogadjajima "Ima novih azuriranja" i "Potreban
-- restart servera" (services/patch_events.py) -- da se jave jednom, ne pri svakoj proveri
CREATE TABLE IF NOT EXISTS patch_notices (
    server_id  UUID        PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
    updates    JSONB,                   -- poznata azuriranja iz poslednje provere
    reboot_at  TIMESTAMPTZ              -- kad je javljeno da treba restart (NULL = ne treba)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON patch_notices TO backplane;
-- SYSINFO_V1 (16.12.2026): hardver i sistem servera (services/sysinfo.py) -- otvoreni red u listi servera
CREATE TABLE IF NOT EXISTS server_sysinfo (
    server_id     UUID        PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
    info          JSONB,                  -- os, cpu, ramBytes, virtual, disks, volumes (NULL = jos nije procitano)
    collected_at  TIMESTAMPTZ,            -- poslednje uspesno citanje
    error         TEXT                    -- razlog ako poslednje citanje nije uspelo
);
GRANT SELECT, INSERT, UPDATE, DELETE ON server_sysinfo TO backplane;
-- SYSINFO_RAID_V1 (16.12.2026): problemi pool-a/RAID-a koji su vec javljeni mejlom + prekidac po tenantu
ALTER TABLE server_sysinfo ADD COLUMN IF NOT EXISTS alarm_keys JSONB;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_server_pool BOOLEAN NOT NULL DEFAULT true;

-- ── PATCHING_REBOOT_V1: restart posle primene (2.12.2026) ──
-- restart postoji samo posle primene; gde primenu odobrava superadmin, odobrava i restart
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS auto_reboot             BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_status           TEXT;  -- pending_approval|rebooting|done|failed
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_requested_by_name TEXT;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_approved_by_name TEXT;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_started_at       TIMESTAMPTZ;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_done_at          TIMESTAMPTZ;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_error            TEXT;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_downtime_sec     INTEGER;
ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS reboot_boot_id          TEXT;  -- boot id pre restarta (heartbeat)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patch_runs_reboot_status_check') THEN
        ALTER TABLE patch_runs ADD CONSTRAINT patch_runs_reboot_status_check CHECK (
            reboot_status IS NULL OR reboot_status IN ('pending_approval', 'rebooting', 'done', 'failed'));
    END IF;
END $$;

-- ── PATCHING_SCHED_V2: zakazani patching (2.12.2026) ──
-- zamenjuje SCHED_V1 (prozori + politika) iz istog dana -- ciscenje ako je V1 primenjen
ALTER TABLE patch_runs DROP COLUMN IF EXISTS window_run_id;
DROP TABLE IF EXISTS patch_window_runs;
DROP TABLE IF EXISTS patch_policies;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_window_id;
DROP TABLE IF EXISTS patch_windows;
ALTER TABLE servers DROP CONSTRAINT IF EXISTS servers_patch_mode_check;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_mode;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_auto_reboot;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_pause_updaters;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_policy_by_superadmin;
ALTER TABLE servers DROP CONSTRAINT IF EXISTS servers_patch_scope_check;
ALTER TABLE servers DROP COLUMN IF EXISTS patch_scope;
DO $$ BEGIN   -- probna verzija sa poljem "frequency" (nije izlazila van razvoja)
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'patch_schedules' AND column_name = 'frequency') THEN
        ALTER TABLE patch_runs DROP COLUMN IF EXISTS schedule_run_id;
        DROP TABLE IF EXISTS patch_schedule_runs;
        DROP TABLE IF EXISTS patch_schedules;
    END IF;
END $$;


-- server bez automatskog patchinga (nijedan raspored ga ne obuhvata)
ALTER TABLE servers ADD COLUMN IF NOT EXISTS patch_automation_off BOOLEAN NOT NULL DEFAULT false;


ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS triggered_by    TEXT NOT NULL DEFAULT 'user';  -- user | schedule

-- ── SCHED_UNIFIED_V1: objedinjeno zakazivanje (3.12.2026) ──────────────────
-- Jedna tabela rasporeda za sve kategorije (script | patch) + zajednicka istorija.
-- Zamenjuje scheduled_jobs (skripte) i patch_schedules/patch_schedule_runs (patching);
-- postojeci redovi se prenose SA ISTIM ID-jevima, stare tabele se zatim brisu (DROP_OLD_V1).
-- cron: standardnih 5 polja (dan u nedelji 0/7 = nedelja, kao u cron-u); dan u mesecu
-- moze i "2nd-wed" / "last-sat". run_once_at = jednokratno (umesto crona).
-- patching params: action, duration_min, auto_reboot, pause_updaters, max_parallel
CREATE TABLE IF NOT EXISTS schedules (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category          TEXT        NOT NULL CHECK (category IN ('script', 'patch')),
    name              TEXT        NOT NULL,
    cron_expression   TEXT,
    run_once_at       TIMESTAMPTZ,
    active            BOOLEAN     NOT NULL DEFAULT true,
    notify_on_failure BOOLEAN     NOT NULL DEFAULT true,
    notify_always     BOOLEAN     NOT NULL DEFAULT false,
    script_id         UUID        REFERENCES scripts(id) ON DELETE CASCADE,   -- skripte
    server_ids        UUID[]      NOT NULL DEFAULT '{}',                       -- skripte; patching: izabrani serveri ('{}' = svi)
    server_id         UUID        REFERENCES servers(id) ON DELETE CASCADE,   -- PATCH_MULTI_V1: vise se ne koristi (sve je u server_ids)
    params            JSONB       NOT NULL DEFAULT '{}',
    set_by_superadmin BOOLEAN     NOT NULL DEFAULT false,
    created_by        UUID        REFERENCES users(id) ON DELETE SET NULL,
    updated_by_name   TEXT,
    last_run_at       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT schedules_name_tenant_unique UNIQUE (tenant_id, name),
    CONSTRAINT schedules_when_check CHECK ((cron_expression IS NULL) <> (run_once_at IS NULL)),
    CONSTRAINT schedules_script_check CHECK (category <> 'script' OR script_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_schedules_tenant ON schedules (tenant_id, category);
DROP TRIGGER IF EXISTS trg_updated_at ON schedules;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON schedules FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE, DELETE ON schedules TO backplane;

CREATE TABLE IF NOT EXISTS schedule_runs (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    schedule_id   UUID        REFERENCES schedules(id) ON DELETE SET NULL,
    category      TEXT        NOT NULL,
    schedule_name TEXT        NOT NULL,
    server_name   TEXT,                           -- patching: izabrani serveri
    occurrence    TIMESTAMPTZ NOT NULL,           -- planirani pocetak
    ends_at       TIMESTAMPTZ,                    -- patching: kraj trajanja
    manual        BOOLEAN     NOT NULL DEFAULT false,
    status        TEXT        NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled', 'interrupted', 'skipped')),
    summary       JSONB,                          -- patching: [{server, result, note, runId}]
    execution_id  UUID        REFERENCES executions(id) ON DELETE SET NULL,   -- skripte
    emailed       BOOLEAN     NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at    TIMESTAMPTZ,
    finished_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS schedule_runs_once ON schedule_runs (schedule_id, occurrence);
CREATE INDEX IF NOT EXISTS idx_schedule_runs_tenant ON schedule_runs (tenant_id, occurrence DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON schedule_runs TO backplane;

ALTER TABLE patch_runs ADD COLUMN IF NOT EXISTS schedule_run_id UUID;

-- migracija (idempotentna: radi samo dok stare tabele postoje pod starim imenom)
DO $$ BEGIN
    IF to_regclass('public.scheduled_jobs') IS NOT NULL THEN
        INSERT INTO schedules (id, tenant_id, category, name, cron_expression, active, notify_on_failure,
                               notify_always, script_id, server_ids, created_by, last_run_at, created_at, updated_at)
        SELECT id, tenant_id, 'script', name, cron_expression, active, notify_on_failure,
               notify_always, script_id, server_ids, created_by, last_run_at, created_at, updated_at
          FROM scheduled_jobs
        ON CONFLICT (id) DO NOTHING;
        -- poslednje izvrsavanje skripte postaje prvi red istorije
        INSERT INTO schedule_runs (tenant_id, schedule_id, category, schedule_name, occurrence, status,
                                   execution_id, started_at, finished_at)
        SELECT sj.tenant_id, sj.id, 'script', sj.name, COALESCE(e.started_at, sj.last_run_at),
               CASE e.status WHEN 'running' THEN 'interrupted' ELSE e.status END,
               e.id, e.started_at, e.finished_at
          FROM scheduled_jobs sj JOIN executions e ON e.id = sj.last_execution_id
        ON CONFLICT (schedule_id, occurrence) DO NOTHING;
        IF to_regclass('public.scheduled_jobs_old') IS NULL THEN
            ALTER TABLE scheduled_jobs RENAME TO scheduled_jobs_old;
        ELSE
            DROP TABLE scheduled_jobs;
        END IF;
    END IF;

    IF to_regclass('public.patch_schedules') IS NOT NULL THEN
        INSERT INTO schedules (id, tenant_id, category, name, cron_expression, active, notify_on_failure,
                               notify_always, server_id, params, set_by_superadmin, created_by,
                               updated_by_name, last_run_at, created_at, updated_at)
        SELECT p.id, p.tenant_id, 'patch',
               CASE WHEN p.rn > 1 OR EXISTS (SELECT 1 FROM schedules x WHERE x.tenant_id = p.tenant_id AND x.name = p.name)
                    THEN p.name || ' (patching' || CASE WHEN p.rn > 1 THEN ' ' || p.rn ELSE '' END || ')'
                    ELSE p.name END,
               p.cron_expression, p.active, p.notify_on_failure, p.notify_always, p.server_id,
               jsonb_build_object('action', p.action, 'duration_min', p.duration_min, 'auto_reboot', p.auto_reboot,
                                  'pause_updaters', p.pause_updaters, 'max_parallel', p.max_parallel),
               p.set_by_superadmin, p.created_by, p.updated_by_name, p.last_run_at, p.created_at, p.updated_at
          FROM (SELECT *, row_number() OVER (PARTITION BY tenant_id, name ORDER BY created_at) AS rn
                  FROM patch_schedules) p
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF to_regclass('public.patch_schedule_runs') IS NOT NULL THEN
        INSERT INTO schedule_runs (id, tenant_id, schedule_id, category, schedule_name, server_name, occurrence,
                                   ends_at, manual, status, summary, emailed, created_at, started_at, finished_at)
        SELECT r.id, r.tenant_id, CASE WHEN EXISTS (SELECT 1 FROM schedules x WHERE x.id = r.schedule_id) THEN r.schedule_id END,
               'patch', r.schedule_name, r.server_name, r.occurrence, r.ends_at, r.manual, r.status, r.summary,
               r.emailed, r.created_at, r.started_at, r.finished_at
          FROM patch_schedule_runs r
        ON CONFLICT (id) DO NOTHING;
        ALTER TABLE patch_runs DROP CONSTRAINT IF EXISTS patch_runs_schedule_run_id_fkey;
        UPDATE patch_runs SET schedule_run_id = NULL
         WHERE schedule_run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM schedule_runs x WHERE x.id = patch_runs.schedule_run_id);
        IF to_regclass('public.patch_schedule_runs_old') IS NULL THEN
            ALTER TABLE patch_schedule_runs RENAME TO patch_schedule_runs_old;
        ELSE
            DROP TABLE patch_schedule_runs;
        END IF;
    END IF;

    IF to_regclass('public.patch_schedules') IS NOT NULL THEN
        IF to_regclass('public.patch_schedules_old') IS NULL THEN
            ALTER TABLE patch_schedules RENAME TO patch_schedules_old;
        ELSE
            DROP TABLE patch_schedules;
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patch_runs_schedule_run_id_fkey') THEN
        ALTER TABLE patch_runs ADD CONSTRAINT patch_runs_schedule_run_id_fkey
            FOREIGN KEY (schedule_run_id) REFERENCES schedule_runs(id) ON DELETE SET NULL;
    END IF;
END $$;

-- PATCH_MULTI_V1 (10.12.2026): izabrani serveri su lista server_ids; stari red jednog servera -> lista od jednog
UPDATE schedules SET server_ids = ARRAY[server_id], server_id = NULL
 WHERE category = 'patch' AND server_id IS NOT NULL;

-- PATCH_PLAIN_V1 (21.12.2026): raspored patchinga vise ne utice na obuhvat drugog. Do sada je server iz aktivnog rasporeda za
-- izabrane servere bio izuzet iz rasporeda za ceo tenant. Da nadogradnja ne pocne da instalira tamo gde do sada nije:
-- raspored koji INSTALIRA na svim serverima, a neke je preskakao, postaje raspored za one koje je zaista obuhvatao
-- (ako nije nijedan -- pauzira se). "Samo provera" ne instalira nista, pa samo pocinje da vazi za sve. Radi se jednom.
DO $$
DECLARE r RECORD; covered UUID[]; skipped INT;
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 110) THEN RETURN; END IF;
    CREATE TEMP TABLE _own ON COMMIT DROP AS
        SELECT DISTINCT unnest(server_ids) AS id FROM schedules WHERE category = 'patch' AND active;
    FOR r IN SELECT sc.id, sc.name, sc.active, sc.tenant_id, t.name AS tenant FROM schedules sc JOIN tenants t ON t.id = sc.tenant_id
              WHERE sc.category = 'patch' AND sc.server_ids = '{}' AND (CASE jsonb_typeof(sc.params) WHEN 'string' THEN (sc.params#>>'{}')::jsonb ELSE sc.params END)->>'action' IN ('auto_security', 'auto_all') LOOP
        SELECT coalesce(array_agg(s.id ORDER BY s.name) FILTER (WHERE o.id IS NULL), '{}'), count(o.id) INTO covered, skipped
          FROM servers s LEFT JOIN _own o ON o.id = s.id
         WHERE s.tenant_id = r.tenant_id AND s.active AND s.os_type IN ('linux', 'windows', 'hyperv');
        IF skipped = 0 THEN CONTINUE; END IF;
        IF cardinality(covered) > 0 THEN
            UPDATE schedules SET server_ids = covered WHERE id = r.id;
            RAISE WARNING '[%] %: "Svi serveri" -> izabrani serveri (%), isti koje je i do sada obuhvatao', r.tenant, r.name, cardinality(covered);
        ELSIF r.active THEN
            UPDATE schedules SET active = false WHERE id = r.id;
            RAISE WARNING '[%] %: pauziran, jer do sada nije obuhvatao nijedan server', r.tenant, r.name;
        END IF;
    END LOOP;
    INSERT INTO schema_versions (version, description) VALUES (110, 'PATCH_PLAIN_V1: rasporedi patchinga su nezavisni');
END $$;

-- DROP_OLD_V1 (3.12.2026, pred 1.0): stare tabele zakazivanja vise ne trebaju -- podaci su gore
-- preneti u schedules/schedule_runs (i kad se vraca backup starije verzije: prvo migracija, pa brisanje)
DROP TABLE IF EXISTS scheduled_jobs_old;
DROP TABLE IF EXISTS patch_schedule_runs_old;
DROP TABLE IF EXISTS patch_schedules_old;

-- I18N_V1 (9.12.2026): jezik interfejsa po korisniku ('en' podrazumevano, 'sr').
-- Nalozi koji su postojali pre prevoda radili su na srpskom -> pri dodavanju kolone dobijaju 'sr'
-- (vazi i za vracanje starijeg backup-a); novi nalozi dobijaju 'en'.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'users' AND column_name = 'language') THEN
        ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en'
            CONSTRAINT users_language_check CHECK (language IN ('en', 'sr'));
        UPDATE users SET language = 'sr';
    END IF;
END $$;

-- I18N_V1 (9.12.2026): jezik mejlova po primaocu alarma ('en' podrazumevano, 'sr').
-- Primaoci koji su postojali pre prevoda dobijali su srpske mejlove -> pri dodavanju kolone 'sr'.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'alert_recipients' AND column_name = 'language') THEN
        ALTER TABLE alert_recipients ADD COLUMN language TEXT NOT NULL DEFAULT 'en'
            CONSTRAINT alert_recipients_language_check CHECK (language IN ('en', 'sr'));
        UPDATE alert_recipients SET language = 'sr';
    END IF;
END $$;

-- ── DASH_V2: sakriveni problemi se brisu sa UPS-om / NAS-om (15.12.2026) ──
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_dismissals_ups_fkey') THEN
        ALTER TABLE dashboard_dismissals ADD CONSTRAINT dashboard_dismissals_ups_fkey
            FOREIGN KEY (ups_id) REFERENCES ups_devices(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_dismissals_nas_fkey') THEN
        ALTER TABLE dashboard_dismissals ADD CONSTRAINT dashboard_dismissals_nas_fkey
            FOREIGN KEY (nas_id) REFERENCES nas_devices(id) ON DELETE CASCADE;
    END IF;
END $$;

-- Dozvola za upravljanje inventarom.
ALTER TABLE operator_tenants ADD COLUMN IF NOT EXISTS perm_inventory_manage BOOLEAN NOT NULL DEFAULT FALSE;

-- >>> INVENTAR: deo izmedju oznaka koristi i ITventar (itventar/build.sh) -- samo inv_ tabele i tenants
-- ── INVENTORY_V1 (16.12.2026): inventar racunara, po tenantu ──
-- Samostalan modul: od ostatka koristi samo tenants i dozvole, da kasnije moze da se izdvoji u posebnu
-- aplikaciju sa sinhronizacijom. Zato: UUID kljucevi, updated_at i deleted_at umesto pravog brisanja.
-- inv_refs = spiskovi (osobe, mesta, lokacije, odeljenja); osobe nisu nalozi aplikacije.
CREATE TABLE IF NOT EXISTS inv_refs (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL,
    name        TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at  TIMESTAMPTZ,
    CONSTRAINT inv_refs_kind_check CHECK (kind IN ('person', 'place', 'location', 'department'))
);
CREATE UNIQUE INDEX IF NOT EXISTS inv_refs_name_unique ON inv_refs (tenant_id, kind, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS inv_devices (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    asset_id       TEXT,                          -- nalepnica: GGMMDD + oznaka vrste + -NNN
    kind           TEXT        NOT NULL DEFAULT 'DT',
    status         TEXT        NOT NULL DEFAULT 'free',
    holder_id      UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,   -- osoba ili mesto
    location_id    UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    department_id  UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    manufacturer   TEXT,
    model          TEXT,
    serial_number  TEXT,
    cpu            TEXT,
    ram            TEXT,
    disk           TEXT,
    os             TEXT,
    entered_on     DATE,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at     TIMESTAMPTZ,
    CONSTRAINT inv_devices_kind_check   CHECK (kind IN ('LT', 'DT', 'SR', 'MN', 'PR', 'SC', 'MF', 'UP', 'NS', 'SW', 'RT', 'FW', 'AP', 'NT', 'IP', 'MO', 'BR')),
    CONSTRAINT inv_devices_status_check CHECK (status IN ('assigned', 'free', 'service', 'retired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS inv_devices_asset_unique ON inv_devices (tenant_id, lower(asset_id))
    WHERE deleted_at IS NULL AND asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inv_devices_tenant ON inv_devices (tenant_id) WHERE deleted_at IS NULL;
ALTER TABLE inv_devices DROP COLUMN IF EXISTS backup;   -- izbaceno 16.12.2026 (nije deo inventara)

-- Istorija zaduzenja: trajna (audit log se brise posle 30 dana). from_on NULL = pocetak nepoznat (uvoz).
CREATE TABLE IF NOT EXISTS inv_assignments (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    device_id      UUID        NOT NULL REFERENCES inv_devices(id) ON DELETE CASCADE,
    holder_id      UUID        NOT NULL REFERENCES inv_refs(id) ON DELETE CASCADE,
    location_id    UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    department_id  UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    from_on        DATE,
    to_on          DATE,
    open           BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inv_assignments_device ON inv_assignments (device_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_assignments_one_open ON inv_assignments (device_id) WHERE open;

GRANT SELECT, INSERT, UPDATE, DELETE ON inv_refs, inv_devices, inv_assignments TO backplane;

-- ── INVENTORY_DOCS_V1 (16.12.2026): revers i razduzenje ──
-- Podaci firme za zaglavlje dokumenata, po tenantu. logo = PNG/JPEG (sredjen u aplikaciji).
CREATE TABLE IF NOT EXISTS inv_company (
    tenant_id   UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT,
    address     TEXT,                   -- do tri reda
    logo        BYTEA,
    language    TEXT        NOT NULL DEFAULT 'sr',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT inv_company_language_check CHECK (language IN ('en', 'sr'))
);

-- content = sve sto pise na dokumentu u trenutku izdavanja (firma, logo, osoba, stavke), da ponovljena
-- stampa bude ista; stavke nose i stanje uredjaja pre dokumenta (za ponistavanje). Broj: GGMMDD-N, zajednicki niz.
CREATE TABLE IF NOT EXISTS inv_documents (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL,
    number      TEXT        NOT NULL,
    doc_date    DATE        NOT NULL,
    holder_id   UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    content     JSONB       NOT NULL,
    created_by  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    voided_at   TIMESTAMPTZ,
    voided_by   TEXT,
    CONSTRAINT inv_documents_kind_check CHECK (kind IN ('issue', 'return')),
    CONSTRAINT inv_documents_number_unique UNIQUE (tenant_id, number)
);
ALTER TABLE inv_assignments ADD COLUMN IF NOT EXISTS issue_doc_id  UUID REFERENCES inv_documents(id) ON DELETE SET NULL;
ALTER TABLE inv_assignments ADD COLUMN IF NOT EXISTS return_doc_id UUID REFERENCES inv_documents(id) ON DELETE SET NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON inv_company, inv_documents TO backplane;

-- ── INVENTORY_PARTS_V1 (17.12.2026): rezervni delovi po kolicini ──
-- quantity = zbir delta iz inv_part_moves (menja je samo services/inventory_parts.py). min_qty NULL = bez upozorenja.
CREATE TABLE IF NOT EXISTS inv_parts (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name           TEXT        NOT NULL,
    category       TEXT,
    manufacturer   TEXT,
    part_number    TEXT,
    serial_number  TEXT,
    location_id    UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    quantity       INTEGER     NOT NULL DEFAULT 0,
    min_qty        INTEGER,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at     TIMESTAMPTZ,
    CONSTRAINT inv_parts_quantity_check CHECK (quantity >= 0)
);
CREATE TABLE IF NOT EXISTS inv_part_moves (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    part_id         UUID        NOT NULL REFERENCES inv_parts(id) ON DELETE CASCADE,
    kind            TEXT        NOT NULL,
    delta           INTEGER     NOT NULL,
    quantity_after  INTEGER     NOT NULL,
    moved_on        DATE        NOT NULL,
    device_id       UUID        REFERENCES inv_devices(id) ON DELETE SET NULL,   -- uredjaj u koji je deo ugradjen
    note            TEXT,
    created_by      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT inv_part_moves_kind_check CHECK (kind IN ('in', 'out', 'count'))
);
CREATE INDEX IF NOT EXISTS idx_inv_part_moves_part ON inv_part_moves (part_id);
CREATE INDEX IF NOT EXISTS idx_inv_part_moves_device ON inv_part_moves (device_id) WHERE device_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON inv_parts, inv_part_moves TO backplane;

-- ── INVENTORY_LICENSES_V1 (17.12.2026): licence za softver (samo evidencija) ──
-- key_enc = sifrovan kljuc (services/crypto.py). seats NULL = broj mesta nije unet, expires_on NULL = bez isteka.
CREATE TABLE IF NOT EXISTS inv_licenses (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    manufacturer  TEXT,
    vendor        TEXT,
    key_enc       TEXT,
    seats         INTEGER,
    purchased_on  DATE,
    expires_on    DATE,
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at    TIMESTAMPTZ
);
-- LICENSE_RENEWAL_V1: none = ne obnavlja se sama (expires_on je istek); month/year = expires_on je datum obnavljanja
ALTER TABLE inv_licenses ADD COLUMN IF NOT EXISTS renewal TEXT NOT NULL DEFAULT 'none';
ALTER TABLE inv_licenses DROP CONSTRAINT IF EXISTS inv_licenses_renewal_check;
ALTER TABLE inv_licenses ADD CONSTRAINT inv_licenses_renewal_check CHECK (renewal IN ('none', 'month', 'year'));
-- Aktivna dodela (released_on NULL) = jedno zauzeto mesto; na uredjaj, osobu/mesto ili oboje.
CREATE TABLE IF NOT EXISTS inv_license_assignments (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    license_id   UUID        NOT NULL REFERENCES inv_licenses(id) ON DELETE CASCADE,
    device_id    UUID        REFERENCES inv_devices(id) ON DELETE SET NULL,
    holder_id    UUID        REFERENCES inv_refs(id) ON DELETE SET NULL,
    assigned_on  DATE        NOT NULL,
    released_on  DATE,
    created_by   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inv_license_assignments_license ON inv_license_assignments (license_id);
CREATE INDEX IF NOT EXISTS idx_inv_license_assignments_device ON inv_license_assignments (device_id) WHERE device_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON inv_licenses, inv_license_assignments TO backplane;

-- ── INVENTORY_PURCHASES_V1 (17.12.2026): nabavke; jedan racun (PDF) za vise stavki ──
CREATE TABLE IF NOT EXISTS inv_purchases (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    vendor        TEXT        NOT NULL,
    number        TEXT,                        -- broj racuna
    purchased_on  DATE        NOT NULL,
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at    TIMESTAMPTZ
);
-- data NULL = fajl je uklonjen (red ostaje zbog sinhronizacije)
CREATE TABLE IF NOT EXISTS inv_purchase_files (
    purchase_id  UUID        PRIMARY KEY REFERENCES inv_purchases(id) ON DELETE CASCADE,
    tenant_id    UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name         TEXT        NOT NULL,
    size         INTEGER     NOT NULL,
    sha256       TEXT        NOT NULL,
    data         BYTEA,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE inv_devices    ADD COLUMN IF NOT EXISTS purchase_id UUID REFERENCES inv_purchases(id) ON DELETE SET NULL;
ALTER TABLE inv_licenses   ADD COLUMN IF NOT EXISTS purchase_id UUID REFERENCES inv_purchases(id) ON DELETE SET NULL;
ALTER TABLE inv_part_moves ADD COLUMN IF NOT EXISTS purchase_id UUID REFERENCES inv_purchases(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inv_devices_purchase    ON inv_devices (purchase_id)    WHERE purchase_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inv_licenses_purchase   ON inv_licenses (purchase_id)   WHERE purchase_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inv_part_moves_purchase ON inv_part_moves (purchase_id) WHERE purchase_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON inv_purchases, inv_purchase_files TO backplane;

-- ── INVENTORY_REV_V1 (16.12.2026): priprema za sinhronizaciju i zastita od istovremene izmene ──
-- rev = redni broj izmene, zajednicki za sve inv_ tabele; dodeljuje ga okidac. Upisi u inventar jednog tenanta
-- idu jedan po jedan (advisory lock do kraja transakcije), pa ko vidi rev N vidi i sve manje od N.
CREATE SEQUENCE IF NOT EXISTS inv_change_seq;
GRANT USAGE, SELECT ON SEQUENCE inv_change_seq TO backplane;

CREATE OR REPLACE FUNCTION inv_set_rev() RETURNS trigger AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('inventory:' || NEW.tenant_id::text));
    NEW.rev := nextval('inv_change_seq');
    RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ponisten revers: red istorije se oznacava, ne brise (druga strana mora da sazna za brisanje)
ALTER TABLE inv_assignments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['inv_refs', 'inv_devices', 'inv_assignments', 'inv_documents', 'inv_company', 'inv_parts', 'inv_part_moves', 'inv_licenses', 'inv_license_assignments', 'inv_purchases', 'inv_purchase_files'] LOOP
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS rev BIGINT', t);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_rev ON %I', t, t);
        EXECUTE format('CREATE TRIGGER trg_%s_rev BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION inv_set_rev()', t, t);
        EXECUTE format('UPDATE %I SET rev = 0 WHERE rev IS NULL', t);   -- okidac upisuje pravi broj
        EXECUTE format('ALTER TABLE %I ALTER COLUMN rev SET NOT NULL', t);
        EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_rev ON %I (tenant_id, rev)', t, t);
    END LOOP;
END $$;

-- ── INVENTORY_KINDS_V1 (17.12.2026): monitori, stampaci, skeneri, multifunkcijski, UPS i NAS ──
-- Koja polja ima koja vrsta: SPECS u services/inventory.py. NAS koristi i postojecu kolonu disk.
ALTER TABLE inv_devices
    ADD COLUMN IF NOT EXISTS screen_size  TEXT,
    ADD COLUMN IF NOT EXISTS resolution   TEXT,
    ADD COLUMN IF NOT EXISTS print_tech   TEXT,
    ADD COLUMN IF NOT EXISTS color        TEXT,
    ADD COLUMN IF NOT EXISTS paper        TEXT,
    ADD COLUMN IF NOT EXISTS toner        TEXT,
    ADD COLUMN IF NOT EXISTS scan_type    TEXT,
    ADD COLUMN IF NOT EXISTS power        TEXT,
    ADD COLUMN IF NOT EXISTS battery_type TEXT,
    ADD COLUMN IF NOT EXISTS battery_on   DATE,
    ADD COLUMN IF NOT EXISTS bays         TEXT,
    -- INVENTORY_PHONES_V1 (21.12.2026): IP telefoni, mobilni i brojevi. Kod broja (BR): model = broj, manufacturer = operater, serial_number = SIM
    ADD COLUMN IF NOT EXISTS extension    TEXT,
    ADD COLUMN IF NOT EXISTS imei         TEXT,
    ADD COLUMN IF NOT EXISTS plan         TEXT,
    ADD COLUMN IF NOT EXISTS contract_on  DATE;
ALTER TABLE inv_devices DROP CONSTRAINT IF EXISTS inv_devices_kind_check;
ALTER TABLE inv_devices ADD CONSTRAINT inv_devices_kind_check CHECK (kind IN ('LT', 'DT', 'SR', 'MN', 'PR', 'SC', 'MF', 'UP', 'NS', 'SW', 'RT', 'FW', 'AP', 'NT', 'IP', 'MO', 'BR'));
-- oznake vrsta u ID-u koje se razlikuju od podrazumevanih, npr. {"LT": "NB"}
ALTER TABLE inv_company ADD COLUMN IF NOT EXISTS codes JSONB NOT NULL DEFAULT '{}';

-- ── INVENTORY_FIRMS_V1 (18.12.2026): prenos iz firme u firmu (services/inventory_firms.py) ──
-- Stari zapis ostaje kao status 'moved' (licenca: moved_out); moved_firm = druga firma, moved_peer = zapis u njoj.
ALTER TABLE inv_devices  ADD COLUMN IF NOT EXISTS moved_firm TEXT, ADD COLUMN IF NOT EXISTS moved_on DATE, ADD COLUMN IF NOT EXISTS moved_peer UUID;
ALTER TABLE inv_licenses ADD COLUMN IF NOT EXISTS moved_firm TEXT, ADD COLUMN IF NOT EXISTS moved_on DATE, ADD COLUMN IF NOT EXISTS moved_peer UUID,
                         ADD COLUMN IF NOT EXISTS moved_out BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE inv_devices DROP CONSTRAINT IF EXISTS inv_devices_status_check;
ALTER TABLE inv_devices ADD CONSTRAINT inv_devices_status_check CHECK (status IN ('assigned', 'free', 'service', 'writeoff', 'retired', 'moved'));
-- INVENTORY_WRITEOFF_V1 (23.12.2026): otpis u dva koraka, writeoff = za otpis, retired = otpisan. Otpisani pre toga nemaju datum.
ALTER TABLE inv_devices
    ADD COLUMN IF NOT EXISTS writeoff_on   DATE,
    ADD COLUMN IF NOT EXISTS writeoff_note TEXT,
    ADD COLUMN IF NOT EXISTS retired_on    DATE;
-- <<< INVENTAR

-- ── ITVENTAR_HOST_V1 (17.12.2026): ITventar server (Docker) i tenanti ciji inventar vodi ITventar ──
CREATE TABLE IF NOT EXISTS itventar_host (
    id           BOOLEAN     PRIMARY KEY DEFAULT TRUE CHECK (id),
    host         TEXT,
    ssh_port     INTEGER     NOT NULL DEFAULT 22,
    private_key  TEXT        NOT NULL,              -- sifrovan
    public_key   TEXT        NOT NULL,
    host_key     TEXT,                              -- "tip base64", zapamcen pri prvom povezivanju
    https_port   INTEGER,
    cert         TEXT,                              -- sertifikat ITventar servera (stize preko SSH-a)
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS itventar_links (
    tenant_id         UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    slug              TEXT        NOT NULL,
    hostname          TEXT        NOT NULL,         -- firma.itventar.rs
    remote_tenant_id  UUID        NOT NULL,
    token             TEXT        NOT NULL,         -- sifrovan
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (slug, remote_tenant_id)
);
-- INVENTORY_FIRMS_V1 (18.12.2026): main = tenant vidi sve firme klijenta osim onih dodeljenih drugim tenantima (ostali redovi:
-- jedna firma = remote_tenant_id; kod main je to firma koja se prva otvara). Postojece veze: najstarija po klijentu postaje main.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'itventar_links' AND column_name = 'main') THEN
        ALTER TABLE itventar_links ADD COLUMN main BOOLEAN NOT NULL DEFAULT FALSE;
        UPDATE itventar_links l SET main = TRUE WHERE tenant_id = (SELECT tenant_id FROM itventar_links x WHERE x.slug = l.slug ORDER BY created_at, tenant_id LIMIT 1);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS itventar_links_one_main ON itventar_links (slug) WHERE main;
GRANT SELECT, INSERT, UPDATE, DELETE ON itventar_host, itventar_links TO backplane;

-- INVENTORY_TRANSFER_V1 (18.12.2026): inventar povezanog tenanta vodi ITventar, pa se original ovde vise ne menja. Okidac ide posle
-- trg_*_rev (redosled po imenu), koji ceka bravu prenosa; tako i izmena zapoceta tokom prenosa vidi vezu. Promene koje pravi sama
-- baza (brisanje tenanta) prolaze.
CREATE OR REPLACE FUNCTION inv_linked() RETURNS trigger AS $$
BEGIN
    IF pg_trigger_depth() = 1 AND EXISTS (SELECT 1 FROM itventar_links WHERE tenant_id = NEW.tenant_id) THEN
        RAISE EXCEPTION 'itventar_linked';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['inv_refs', 'inv_devices', 'inv_assignments', 'inv_documents', 'inv_company', 'inv_parts', 'inv_part_moves', 'inv_licenses', 'inv_license_assignments', 'inv_purchases', 'inv_purchase_files'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_zz_linked ON %I', t, t);
        EXECUTE format('CREATE TRIGGER trg_%s_zz_linked BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION inv_linked()', t, t);
    END LOOP;
END $$;

-- PLANNER_V1 (21.12.2026): rucne stavke kalendara. Datum i vreme su lokalni (bez zone), pa letnje racunanje ne pomera termine.
-- tenant_id NULL = licna stavka, vidi je samo autor. Stanje pojedinacnog termina (zavrseno / preskoceno) je u calendar_item_dates.
CREATE TABLE IF NOT EXISTS calendar_items (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        REFERENCES tenants(id) ON DELETE CASCADE,
    title           TEXT        NOT NULL,
    notes           TEXT,
    start_date      DATE        NOT NULL,
    start_time      TIME,                               -- NULL = ceo dan
    duration_min    INTEGER     NOT NULL DEFAULT 60,    -- samo uz start_time
    days            INTEGER     NOT NULL DEFAULT 1,     -- samo za ceo dan: koliko dana zaredom
    rec_unit        TEXT        CHECK (rec_unit IN ('day', 'week', 'month', 'year')),   -- NULL = ne ponavlja se
    rec_every       INTEGER     NOT NULL DEFAULT 1,
    rec_until       DATE,                               -- poslednji dan ponavljanja (ukljucen)
    created_by      UUID        REFERENCES users(id) ON DELETE CASCADE,
    created_by_name TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_calendar_items_tenant ON calendar_items (tenant_id);
CREATE INDEX IF NOT EXISTS idx_calendar_items_author ON calendar_items (created_by) WHERE tenant_id IS NULL;
DROP TRIGGER IF EXISTS trg_updated_at ON calendar_items;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON calendar_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TABLE IF NOT EXISTS calendar_item_dates (
    item_id      UUID        NOT NULL REFERENCES calendar_items(id) ON DELETE CASCADE,
    occ          DATE        NOT NULL,                  -- prvi dan termina po pravilu ponavljanja
    skipped      BOOLEAN     NOT NULL DEFAULT false,    -- obrisan ili izdvojen u posebnu stavku
    done_at      TIMESTAMPTZ,
    done_by_name TEXT,
    PRIMARY KEY (item_id, occ)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_items, calendar_item_dates TO backplane;

-- REMINDERS_V1 (21.12.2026): podsetnici za rucne stavke kalendara. reminders = koliko minuta pre pocetka (stavka za ceo dan: pre 08:00
-- prvog dana). Podsetnik ide autoru i remind_users. calendar_alerts je i istorija za zvonce i zastita od dvostrukog slanja.
ALTER TABLE calendar_items ADD COLUMN IF NOT EXISTS reminders INTEGER[] NOT NULL DEFAULT '{}';
ALTER TABLE calendar_items ADD COLUMN IF NOT EXISTS remind_users UUID[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS calendar_alerts (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id     UUID        NOT NULL REFERENCES calendar_items(id) ON DELETE CASCADE,
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    occ         DATE        NOT NULL,                  -- termin na koji se odnosi
    minutes     INTEGER     NOT NULL,                  -- koji podsetnik
    starts_at   TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at     TIMESTAMPTZ,
    UNIQUE (item_id, user_id, occ, minutes)
);
CREATE INDEX IF NOT EXISTS idx_calendar_alerts_user ON calendar_alerts (user_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_alerts TO backplane;

-- APP_NAME_V1 (22.12.2026): Server Manager -> Backplane. Ime posiljaoca mejla se menja samo ako je bilo podrazumevano, i samo jednom.
ALTER TABLE smtp_settings ALTER COLUMN from_name SET DEFAULT 'Backplane';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 120) THEN RETURN; END IF;
    UPDATE smtp_settings SET from_name = 'Backplane' WHERE from_name = 'Server Manager';
    INSERT INTO schema_versions (version, description) VALUES (120, 'APP_NAME_V1: aplikacija se zove Backplane');
END $$;

-- ── SERVICES_V1 (22.12.2026): nadzor sajtova i servisa ──
-- kind: http (target = URL), tcp (target = ime/IP + port), dns (target = ime + record_type).
-- keyword: ocekivani tekst na stranici, odnosno ocekivana vrednost DNS zapisa.
-- dns_server: NULL = DNS servera aplikacije, 'public' = javni, inace IP adresa.
CREATE TABLE IF NOT EXISTS service_checks (
    id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                  TEXT        NOT NULL,
    description           TEXT,
    kind                  TEXT        NOT NULL CHECK (kind IN ('http', 'tcp', 'dns')),
    target                TEXT        NOT NULL,
    port                  INTEGER     CHECK (port BETWEEN 1 AND 65535),
    record_type           TEXT,
    keyword               TEXT,
    expected_status       TEXT,                               -- '200' ili '200, 401'; NULL = 200-399
    verify_tls            BOOLEAN     NOT NULL DEFAULT TRUE,
    cert_warn_days        INTEGER,                            -- NULL = globalno (service_cert_warn_days), 0 = ne prati
    dns_server            TEXT,
    poll_interval_sec     INTEGER     NOT NULL DEFAULT 60 CHECK (poll_interval_sec >= 30),
    timeout_sec           INTEGER     NOT NULL DEFAULT 10 CHECK (timeout_sec BETWEEN 1 AND 30),
    email_alerts          BOOLEAN     NOT NULL DEFAULT TRUE,  -- gasi samo mejl za upozorenja, kao kod NAS-a
    raw_retention_hours   INTEGER     NOT NULL DEFAULT 72,
    rollup_bucket_minutes INTEGER     NOT NULL DEFAULT 60,
    rollup_retention_days INTEGER     NOT NULL DEFAULT 365,
    status                TEXT        NOT NULL DEFAULT 'unknown' CHECK (status IN ('online', 'warning', 'offline', 'unknown')),
    active                BOOLEAN     NOT NULL DEFAULT TRUE,  -- zajednicki upiti Dashboard-a je traze; brisanje je stvarno
    last_error            TEXT,
    last_checked_at       TIMESTAMPTZ,
    last_seen_at          TIMESTAMPTZ,                        -- poslednja uspesna provera
    response_ms           INTEGER,
    cert_expires_at       TIMESTAMPTZ,
    cert_issuer           TEXT,
    info                  JSONB,                              -- ip, http_status, final_url, answers
    created_by            UUID        REFERENCES users(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_service_checks_tenant ON service_checks (tenant_id);
CREATE TABLE IF NOT EXISTS service_metrics (
    service_id  UUID        NOT NULL REFERENCES service_checks(id) ON DELETE CASCADE,
    checked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ok          BOOLEAN     NOT NULL,
    response_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_service_metrics_time ON service_metrics (service_id, checked_at DESC);
CREATE TABLE IF NOT EXISTS service_metrics_rollup (
    service_id     UUID        NOT NULL REFERENCES service_checks(id) ON DELETE CASCADE,
    bucket_start   TIMESTAMPTZ NOT NULL,
    bucket_minutes INTEGER     NOT NULL,
    sample_count   INTEGER     NOT NULL,
    ok_count       INTEGER     NOT NULL,
    ms_avg         NUMERIC(8,1),                              -- samo uspesne provere
    ms_max         INTEGER,
    PRIMARY KEY (service_id, bucket_start, bucket_minutes)
);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_service_offline  BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_service_recovery BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_service_warning  BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE operator_tenants ADD COLUMN IF NOT EXISTS perm_services_manage BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_dismissals_service_fkey') THEN
        ALTER TABLE dashboard_dismissals ADD CONSTRAINT dashboard_dismissals_service_fkey
            FOREIGN KEY (service_id) REFERENCES service_checks(id) ON DELETE CASCADE;
    END IF;
END $$;
-- PATCH_MUTE_V2 (24.12.2026): serveri na kojima servis radi (utisavanje tokom patchinga) i mute_from = poslednje stanje
-- za koje korisnik zna, dok je promena utisana (services/mute.py)
ALTER TABLE service_checks ADD COLUMN IF NOT EXISTS server_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE service_checks ADD COLUMN IF NOT EXISTS mute_from TEXT;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS mute_from TEXT;
GRANT SELECT, INSERT, UPDATE, DELETE ON service_checks, service_metrics, service_metrics_rollup TO backplane;

-- ── DOMAINS_V1 (23.12.2026): nadzor domena ──
-- Lista se izvodi iz service_checks (services/domains.py sync()); manual = dodat rucno, npr. domen samo za mejl.
CREATE TABLE IF NOT EXISTS domains (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            TEXT        NOT NULL,                       -- malim slovima, IDN u punycode obliku
    manual          BOOLEAN     NOT NULL DEFAULT FALSE,
    active          BOOLEAN     NOT NULL DEFAULT TRUE,          -- FALSE = "Ne prati" (tudji domen)
    emails          TEXT,                                       -- primaoci umesto primalaca tenanta, razdvojeni zarezom
    dkim_selectors  TEXT,                                       -- NULL = probaju se uobicajeni
    expires_manual  DATE,                                       -- samo kad registar ne objavljuje istek
    status          TEXT        NOT NULL DEFAULT 'unknown' CHECK (status IN ('online', 'warning', 'offline', 'unknown')),
    last_error      TEXT,
    registered      BOOLEAN,
    registrar       TEXT,
    registered_on   DATE,
    expires_on      DATE,
    registry_status JSONB,
    records         JSONB,                                      -- poslednji potvrdjeni zapisi (domain_check.records)
    pending         JSONB,                                      -- primecena promena koja ceka drugu proveru
    notified_days   INTEGER,                                    -- poslednji prag za koji je poslato upozorenje na istek
    whois_error     TEXT,
    dns_error       TEXT,
    whois_at        TIMESTAMPTZ,
    dns_at          TIMESTAMPTZ,
    whois_next_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    dns_next_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, name)
);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_domain_expiry BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS alert_domain_change BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE pending_notifications ADD COLUMN IF NOT EXISTS recipients TEXT;   -- NULL = primaoci tenanta
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_dismissals_domain_fkey') THEN
        ALTER TABLE dashboard_dismissals ADD CONSTRAINT dashboard_dismissals_domain_fkey
            FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE;
    END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON domains TO backplane;

-- ── TOPOLOGY_V1 (24.12.2026): mapa mreze ──
-- topo_scans.graph = rezultat poslednjeg skeniranja (services/topology.py): uredjaji van nadzora, veze i broj klijenata.
-- Zamenjuje ga svako uspesno skeniranje; rucne izmene su u ostalim tabelama i skeniranje ih ne dira.
CREATE TABLE IF NOT EXISTS topo_scans (
    tenant_id     UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    running       BOOLEAN     NOT NULL DEFAULT FALSE,
    started_at    TIMESTAMPTZ,
    started_by    TEXT,
    finished_at   TIMESTAMPTZ,                               -- poslednje uspesno
    error         TEXT,
    devices       INTEGER     NOT NULL DEFAULT 0,
    failed        JSONB       NOT NULL DEFAULT '[]',         -- [{name, error}] uredjaji koji nisu odgovorili
    graph         JSONB
);
-- jedna mapa po lokaciji (network_devices.location; '' = bez lokacije)
CREATE TABLE IF NOT EXISTS topo_maps (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location      TEXT        NOT NULL,
    root          TEXT,                                      -- pocetna tacka; NULL = automatski
    PRIMARY KEY (tenant_id, location)
);
-- polozaj uredjaja. node: n:<uuid> mrezni uredjaj, v: server, h: NAS, u: UPS, x:<kljuc> van nadzora, s:<kljuc> deljeni segment
CREATE TABLE IF NOT EXISTS topo_positions (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location      TEXT        NOT NULL,
    node          TEXT        NOT NULL,
    x             REAL        NOT NULL,
    y             REAL        NOT NULL,
    PRIMARY KEY (tenant_id, location, node)
);
CREATE TABLE IF NOT EXISTS topo_groups (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location      TEXT        NOT NULL,
    name          TEXT        NOT NULL DEFAULT '',
    color         TEXT        NOT NULL DEFAULT 'indigo',
    nodes         TEXT[]      NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_topo_groups_map ON topo_groups (tenant_id, location);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_scans, topo_maps, topo_positions, topo_groups TO backplane;

-- ── TOPOLOGY_EDIT_V1 (24.12.2026): rucne izmene na mapi, jace od skeniranja (services/topology_edit.py) ──
-- uredjaj van nadzora koji je korisnik dodao; na mapi m:<id>
CREATE TABLE IF NOT EXISTS topo_devices (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location      TEXT        NOT NULL,
    name          TEXT        NOT NULL,
    kind          TEXT        NOT NULL DEFAULT 'other',
    ip            TEXT
);
CREATE INDEX IF NOT EXISTS idx_topo_devices_tenant ON topo_devices (tenant_id);
-- jedan red po paru uredjaja (a < b). hidden = veza koju je skeniranje naslo, a korisnik obrisao
CREATE TABLE IF NOT EXISTS topo_links (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    a             TEXT        NOT NULL,
    b             TEXT        NOT NULL,
    pa            TEXT,                                      -- port na a
    pb            TEXT,
    speed         BIGINT,                                    -- NULL = iz nadzora
    medium        TEXT,                                      -- fiber | copper | wifi; NULL = iz skeniranja
    hidden        BOOLEAN     NOT NULL DEFAULT FALSE,
    PRIMARY KEY (tenant_id, a, b),
    CHECK (a < b)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_devices, topo_links TO backplane;
-- automatski okviri (vise krajnjih uredjaja iza istog) koje je korisnik razdvojio: pack:<uredjaj>[:<grupa>]
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS split TEXT[] NOT NULL DEFAULT '{}';

-- ── SCAN_LOCATION_V1 (24.12.2026): skeniranje jedne lokacije ──
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;
-- poslednje procitano sa svakog uredjaja (susedi, MAC tabele). NULL = nije odgovorio dok je skenirana druga lokacija
CREATE TABLE IF NOT EXISTS topo_reads (
    device_id     UUID        PRIMARY KEY REFERENCES network_devices(id) ON DELETE CASCADE,
    data          JSONB,
    read_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- naziv koji je korisnik dao uredjaju van nadzora (x:); uredjaji iz nadzora se menjaju u svojoj tabeli
CREATE TABLE IF NOT EXISTS topo_names (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    node          TEXT        NOT NULL,
    name          TEXT        NOT NULL,
    PRIMARY KEY (tenant_id, node)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_reads, topo_names TO backplane;

-- ── TOPOLOGY_NODES_V1 (24.12.2026): izmene uredjaja na mapi ──
CREATE TABLE IF NOT EXISTS topo_nodes (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    node          TEXT        NOT NULL,
    location      TEXT,                                      -- mapa na koju je prebacen; NULL = automatski
    hidden        BOOLEAN     NOT NULL DEFAULT FALSE,
    same          TEXT,                                      -- x: uredjaj van nadzora je zapravo ovaj iz nadzora
    PRIMARY KEY (tenant_id, node)
);
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS title TEXT;               -- naziv taba; NULL = naziv lokacije
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS sort INTEGER;
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS changes JSONB;            -- razlike izmedju poslednja dva skeniranja
ALTER TABLE topo_reads ADD COLUMN IF NOT EXISTS sees JSONB;              -- {uredjaj: port} za sve sto ovaj uredjaj vidi
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_nodes TO backplane;
-- SCAN_REVIEW_V1 (28.12.2026): ponovno skeniranje ne menja mapu samo, nego ceka potvrdu. {new, region, changes, at}
ALTER TABLE topo_maps ADD COLUMN IF NOT EXISTS pending JSONB;

-- ── TOPOLOGY_MULTI_V1 (25.12.2026): vise veza po uredjaju, i vise kablova izmedju ista dva ──
-- n = redni broj kabla izmedju a i b (0 = glavni, on zamenjuje skeniranu vezu); n > 0 postoji samo uz n = 0
ALTER TABLE topo_links ADD COLUMN IF NOT EXISTS n SMALLINT NOT NULL DEFAULT 0;
-- dodatna veza servera, NAS-a ili UPS-a: ono sto je skeniranje naslo ostaje pored nje
ALTER TABLE topo_links ADD COLUMN IF NOT EXISTS extra BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ BEGIN
    IF (SELECT cardinality(conkey) FROM pg_constraint WHERE conrelid = 'topo_links'::regclass AND contype = 'p') = 3 THEN
        ALTER TABLE topo_links DROP CONSTRAINT topo_links_pkey, ADD CONSTRAINT topo_links_pkey PRIMARY KEY (tenant_id, a, b, n);
    END IF;
END $$;

-- ── TOPOLOGY_SITES_V1 (25.12.2026): veze izmedju lokacija ──
-- medium jos moze da bude i dac ili vpn. away = veza ka uredjaju na drugoj mapi: ne odredjuje na kojoj je mapi koji uredjaj
ALTER TABLE topo_links ADD COLUMN IF NOT EXISTS away BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE topo_nodes ADD COLUMN IF NOT EXISTS kind TEXT;               -- vrsta koju je korisnik dao uredjaju van nadzora (x:)

-- ── LOCATIONS_V1 (25.12.2026): spisak lokacija i uredjaji bez nadzora ──
-- naziv je isti tekst kao network_devices.location (i ups/nas); promena naziva se upisuje svuda (services/locations.py)
CREATE TABLE IF NOT EXISTS network_locations (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    sort          INTEGER,                                   -- NULL = posle slozenih, po abecedi
    PRIMARY KEY (tenant_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON network_locations TO backplane;
-- monitored = false: uredjaj je samo u popisu i na mapi, ne proverava se i ne ulazi u statistiku; status mu je uvek 'unknown'
ALTER TABLE network_devices ADD COLUMN IF NOT EXISTS monitored BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE network_devices ALTER COLUMN ip_address DROP NOT NULL;

-- DEVICE_NAME_V2 (25.12.2026): isti naziv moze da postoji na razlicitim lokacijama tenanta
DROP INDEX IF EXISTS network_devices_name_tenant_active_unique;
CREATE UNIQUE INDEX IF NOT EXISTS network_devices_name_location_unique
    ON network_devices (tenant_id, (COALESCE(btrim(location), '')), name) WHERE active;
-- naziv za mejl, log i spiskove van stranice uredjaja: lokacija se dodaje samo kad isti naziv postoji i drugde u tenantu
CREATE OR REPLACE FUNCTION network_device_label(d network_devices) RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT d.name || CASE WHEN btrim(d.location) <> '' AND EXISTS (
        SELECT 1 FROM network_devices o WHERE o.tenant_id = d.tenant_id AND o.name = d.name AND o.active AND o.id <> d.id)
        THEN ' (' || btrim(d.location) || ')' ELSE '' END
$$;

-- LINK_NAME_V1 (29.12.2026): naziv veze (cemu sluzi). Odvojeno od topo_links, jer naziv ne sme da pretvori skeniranu vezu u rucnu.
-- Kljuc je kao u topo_links: a < b (po bajtovima, kao pair() u topology_edit.py) i redni broj kabla
CREATE TABLE IF NOT EXISTS topo_link_names (
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    a             TEXT        NOT NULL,
    b             TEXT        NOT NULL,
    n             SMALLINT    NOT NULL DEFAULT 0,
    name          TEXT        NOT NULL,
    PRIMARY KEY (tenant_id, a, b, n)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_link_names TO backplane;
-- LINK_BUNDLE_V1 (29.12.2026): vise kablova izmedju ista dva uredjaja koji rade zajedno (LAG i slicno); n = redni brojevi kablova, kao u topo_links
CREATE TABLE IF NOT EXISTS topo_link_groups (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    a             TEXT        NOT NULL,
    b             TEXT        NOT NULL,
    n             SMALLINT[]  NOT NULL,
    name          TEXT        NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_topo_link_groups ON topo_link_groups (tenant_id, a, b);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_link_groups TO backplane;
-- uredjaj na mapi je dobio drugu oznaku: nazivi i grupe njegovih veza idu sa njim
CREATE OR REPLACE FUNCTION topo_move_names(tid UUID, was TEXT, now_id TEXT) RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO topo_link_names (tenant_id, a, b, n, name)
        SELECT tenant_id, LEAST(x COLLATE "C", now_id COLLATE "C"), GREATEST(x COLLATE "C", now_id COLLATE "C"), n, name
          FROM (SELECT *, CASE WHEN a = was THEN b ELSE a END AS x FROM topo_link_names WHERE tenant_id = tid AND was IN (a, b)) q WHERE x <> now_id ON CONFLICT DO NOTHING;
    DELETE FROM topo_link_names WHERE tenant_id = tid AND was IN (a, b);
    UPDATE topo_link_groups g SET a = LEAST(q.x COLLATE "C", now_id COLLATE "C"), b = GREATEST(q.x COLLATE "C", now_id COLLATE "C")
      FROM (SELECT id, CASE WHEN a = was THEN b ELSE a END AS x FROM topo_link_groups WHERE tenant_id = tid AND was IN (a, b)) q WHERE g.id = q.id AND q.x <> now_id;
    DELETE FROM topo_link_groups WHERE tenant_id = tid AND was IN (a, b);
$$;

-- Uredjaj dodat na mapi (topo_devices, m:<id>) prelazi u network_devices bez nadzora (n:<id>, isti id), sa vezama, mestom i grupom.
-- false = u listi vec postoji uredjaj sa tim nazivom na istoj lokaciji, nista nije menjano.
CREATE OR REPLACE FUNCTION topo_to_list(dev UUID) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE d topo_devices; ip INET; note TEXT; was TEXT := 'm:' || dev; now_id TEXT := 'n:' || dev;
BEGIN
    SELECT * INTO d FROM topo_devices WHERE id = dev;
    IF NOT FOUND OR EXISTS (SELECT 1 FROM network_devices x WHERE x.tenant_id = d.tenant_id AND x.name = d.name AND COALESCE(btrim(x.location), '') = btrim(d.location) AND x.active) THEN RETURN false; END IF;
    BEGIN ip := NULLIF(btrim(d.ip), '')::inet; EXCEPTION WHEN OTHERS THEN note := d.ip; END;
    INSERT INTO network_devices (id, tenant_id, name, description, ip_address, device_type, location, monitored)
        VALUES (dev, d.tenant_id, d.name, note, ip, CASE WHEN d.kind IN ('router', 'switch', 'ap') THEN d.kind ELSE 'other' END, NULLIF(btrim(d.location), ''), false);
    IF btrim(d.location) <> '' THEN INSERT INTO network_locations (tenant_id, name) VALUES (d.tenant_id, btrim(d.location)) ON CONFLICT DO NOTHING; END IF;
    INSERT INTO topo_links (tenant_id, a, b, pa, pb, speed, medium, hidden, n, extra, away)
        SELECT q.tenant_id, LEAST(x COLLATE "C", now_id COLLATE "C"), GREATEST(x COLLATE "C", now_id COLLATE "C"), CASE WHEN x COLLATE "C" < now_id COLLATE "C" THEN px ELSE pn END,
               CASE WHEN x COLLATE "C" < now_id COLLATE "C" THEN pn ELSE px END, speed, medium, hidden, q.n, extra, away
          FROM (SELECT l.*, CASE WHEN l.a = was THEN l.b ELSE l.a END AS x, CASE WHEN l.a = was THEN l.pb ELSE l.pa END AS px, CASE WHEN l.a = was THEN l.pa ELSE l.pb END AS pn
                  FROM topo_links l WHERE l.tenant_id = d.tenant_id AND was IN (l.a, l.b)) q;
    DELETE FROM topo_links l WHERE l.tenant_id = d.tenant_id AND was IN (l.a, l.b);
    PERFORM topo_move_names(d.tenant_id, was, now_id);
    UPDATE topo_positions SET node = now_id WHERE tenant_id = d.tenant_id AND node = was;
    UPDATE topo_groups SET nodes = array_replace(nodes, was, now_id) WHERE tenant_id = d.tenant_id AND was = ANY(nodes);
    UPDATE topo_maps SET root = now_id WHERE tenant_id = d.tenant_id AND root = was;
    UPDATE topo_maps SET split = ARRAY(SELECT replace(s, was, now_id) FROM unnest(split) s) WHERE tenant_id = d.tenant_id AND array_to_string(split, '|') LIKE '%' || was || '%';
    UPDATE topo_nodes SET node = now_id WHERE tenant_id = d.tenant_id AND node = was;
    DELETE FROM topo_devices WHERE id = dev;
    RETURN true;
END $$;

INSERT INTO network_locations (tenant_id, name, sort)
    SELECT q.tenant_id, q.name, min(m.sort) FROM (
        SELECT tenant_id, btrim(location) AS name FROM network_devices WHERE active
        UNION SELECT tenant_id, location FROM topo_devices UNION SELECT tenant_id, location FROM topo_nodes) q
    LEFT JOIN topo_maps m ON m.tenant_id = q.tenant_id AND m.location = q.name
    WHERE q.name <> '' GROUP BY 1, 2 ON CONFLICT DO NOTHING;

-- ruteri, svicevi i AP-ovi koji su do sada postojali samo na mapi
DO $$ DECLARE r RECORD; BEGIN
    FOR r IN SELECT id FROM topo_devices WHERE kind IN ('router', 'switch', 'ap') LOOP PERFORM topo_to_list(r.id); END LOOP;
END $$;

-- SERVER_TRUST_V1 (28.12.2026): cime se server predstavio pri prvoj vezi (services/trust.py)
ALTER TABLE servers ADD COLUMN IF NOT EXISTS trust JSONB NOT NULL DEFAULT '{}';

-- ── TOPOLOGY_HISTORY_V1 (25.12.2026): ranije veze na mapi ──
-- ended IS NULL = veza jos vazi. Nazivi, adrese i lokacije su prepisani, da ostanu i kad se uredjaj obrise (services/topology_history.py)
CREATE TABLE IF NOT EXISTS topo_link_history (
    id            BIGSERIAL   PRIMARY KEY,
    tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    a             TEXT        NOT NULL,                      -- oznaka uredjaja kao u topo_links; '' = iz loga, uredjaj vise ne postoji
    b             TEXT        NOT NULL,
    an            TEXT,
    bn            TEXT,
    aip           TEXT,
    bip           TEXT,
    al            TEXT,
    bl            TEXT,
    pa            TEXT,
    pb            TEXT,
    medium        TEXT,
    proof         TEXT,
    since         TIMESTAMPTZ,                               -- NULL = postojala je pre nego sto je istorija uvedena
    ended         TIMESTAMPTZ,
    reason        TEXT,                                      -- manual | port | device | scan | other
    by            TEXT
);
CREATE INDEX IF NOT EXISTS idx_topo_link_history ON topo_link_history (tenant_id, ended);
GRANT SELECT, INSERT, UPDATE, DELETE ON topo_link_history TO backplane;
GRANT USAGE, SELECT ON SEQUENCE topo_link_history_id_seq TO backplane;

-- ── OUTAGES_V1 (29.12.2026): trajna evidencija prekida, osnova za izvestaje ──
-- Logovi (audit_log) se brisu posle 30 dana, a ovo ostaje. Upisuje baza na svaku promenu statusa, pa nijedan put u kodu ne moze da se zaboravi.
-- Naziv i lokacija su prepisani, da ostanu i kad se uredjaj obrise. state: offline | battery (UPS na bateriji). ended_at IS NULL = jos traje.
CREATE TABLE IF NOT EXISTS outages (
    id             BIGSERIAL   PRIMARY KEY,
    tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind           TEXT        NOT NULL,                      -- server | network_device | ups | nas | service, kao resource_type u audit_log
    resource_id    UUID        NOT NULL,
    name           TEXT        NOT NULL,
    location       TEXT,
    state          TEXT        NOT NULL CHECK (state IN ('offline', 'battery')),
    started_at     TIMESTAMPTZ NOT NULL,
    ended_at       TIMESTAMPTZ,
    error          TEXT,                                      -- sta je provera javila
    planned        BOOLEAN     NOT NULL DEFAULT FALSE,        -- u toku patchinga ili restarta, ili je tako oznaceno rucno
    planned_until  TIMESTAMPTZ,                               -- planirani deo; NULL uz planned = ceo prekid
    note           TEXT,                                      -- razlog, upisuje korisnik
    note_by        TEXT,
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);
-- OUTAGE_UPTIME_V1: ran = da li je uredjaj radio za vreme prekida, po uptime-u koji javi po povratku. TRUE = radio, pukla je samo veza; FALSE = bio je ugasen
-- ili restartovan; NULL = ne zna se. counts = rucna odluka da li ulazi u izvestaj; NULL = po uptime-u.
ALTER TABLE outages ADD COLUMN IF NOT EXISTS ran BOOLEAN;
ALTER TABLE outages ADD COLUMN IF NOT EXISTS counts BOOLEAN;
-- OUTAGE_BOOT_V1: kad je ugasen uredjaj ponovo pokrenut. Veza do njega moze da se vrati mnogo kasnije (ended_at), a izvestaj racuna samo do pokretanja.
ALTER TABLE outages ADD COLUMN IF NOT EXISTS booted_at TIMESTAMPTZ;
-- PLANNED_PROOF_V1: 'manual' = korisnik je rucno ukljucio ili iskljucio "planirano", pa se to ne proverava dalje (services/planned.py)
ALTER TABLE outages ADD COLUMN IF NOT EXISTS planned_by TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_outages_open ON outages (resource_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_outages_tenant ON outages (tenant_id, started_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON outages TO backplane;
GRANT USAGE, SELECT ON SEQUENCE outages_id_seq TO backplane;

-- Kad sam nadzor nije radio (app = aplikacija ugasena, internet = server bez interneta), za to vreme se o uredjajima ne zna nista
CREATE TABLE IF NOT EXISTS monitor_gaps (
    id          BIGSERIAL   PRIMARY KEY,
    kind        TEXT        NOT NULL CHECK (kind IN ('app', 'internet')),
    started_at  TIMESTAMPTZ NOT NULL,
    ended_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_monitor_gaps ON monitor_gaps (started_at);
CREATE TABLE IF NOT EXISTS monitor_heartbeat (
    id   INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    at   TIMESTAMPTZ NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON monitor_gaps, monitor_heartbeat TO backplane;
GRANT USAGE, SELECT ON SEQUENCE monitor_gaps_id_seq TO backplane;

CREATE OR REPLACE FUNCTION outage_state(st TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN st = 'offline' THEN 'offline' WHEN st IN ('on_battery', 'low_battery') THEN 'battery' END;
$$;

-- OUTAGE_UPTIME_V1: kad je uredjaj poslednji put pokrenut i kad je to izmereno; bez reda = ne javlja uptime (UPS, servisi). d = red uredjaja.
CREATE OR REPLACE FUNCTION device_boot(kind TEXT, d JSONB) RETURNS TABLE (boot TIMESTAMPTZ, at TIMESTAMPTZ) LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF kind = 'server' THEN
        RETURN QUERY SELECT m.collected_at - make_interval(secs => m.uptime_seconds), m.collected_at FROM metrics m
                      WHERE m.server_id = (d->>'id')::uuid AND m.uptime_seconds > 0 ORDER BY m.collected_at DESC LIMIT 1;
    ELSIF kind = 'network_device' AND (d->>'sys_uptime_ticks')::bigint > 0 THEN
        RETURN QUERY SELECT (d->>'last_seen_at')::timestamptz - make_interval(secs => (d->>'sys_uptime_ticks')::bigint / 100.0), (d->>'last_seen_at')::timestamptz;
    ELSIF kind = 'nas' AND (d->>'uptime_sec')::bigint > 0 THEN
        RETURN QUERY SELECT (d->>'last_seen_at')::timestamptz - make_interval(secs => (d->>'uptime_sec')::bigint), (d->>'last_seen_at')::timestamptz;
    END IF;
END $$;

-- TG_ARGV[0] = kind. Greska ovde nikad ne sme da zaustavi nadzor.
CREATE OR REPLACE FUNCTION track_outage() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    d JSONB; seen TIMESTAMPTZ; mute TIMESTAMPTZ; was TEXT := outage_state(OLD.status); st TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN st := outage_state(NEW.status); END IF;
    IF was IS NOT DISTINCT FROM st THEN RETURN NULL; END IF;
    BEGIN
        IF was = 'offline' AND TG_OP = 'UPDATE' THEN
            IF NEW.status IN ('online', 'warning') THEN
                UPDATE outages o SET ran = b.boot <= o.started_at, booted_at = CASE WHEN b.boot > o.started_at THEN b.boot END FROM device_boot(TG_ARGV[0], to_jsonb(NEW)) b
                 WHERE o.resource_id = NEW.id AND o.ended_at IS NULL AND b.at > o.started_at;
            END IF;
        END IF;
        UPDATE outages SET ended_at = GREATEST(NOW(), started_at) WHERE resource_id = OLD.id AND ended_at IS NULL;
        IF st IS NOT NULL THEN
            d := to_jsonb(NEW);
            seen := (d->>'last_seen_at')::timestamptz;
            IF seen IS NOT NULL THEN                          -- uredjaj koji nikad nije radio nije "pao"
                IF TG_ARGV[0] = 'server' THEN
                    mute := (d->>'patch_mute_until')::timestamptz;
                ELSIF TG_ARGV[0] = 'service' THEN
                    SELECT max(patch_mute_until) INTO mute FROM servers
                     WHERE id IN (SELECT x::uuid FROM jsonb_array_elements_text(COALESCE(NULLIF(d->'server_ids', 'null'::jsonb), '[]'::jsonb)) x);
                END IF;
                IF mute <= NOW() THEN mute := NULL; END IF;
                -- izmena uredjaja vraca status na 'unknown': isti prekid se nastavlja ako se u medjuvremenu nije javio
                IF st = 'offline' AND OLD.status = 'unknown' THEN
                    UPDATE outages SET ended_at = NULL WHERE id = (SELECT id FROM outages WHERE resource_id = NEW.id ORDER BY started_at DESC, id DESC LIMIT 1)
                       AND state = 'offline' AND started_at >= seen;
                    IF FOUND THEN RETURN NULL; END IF;
                END IF;
                -- pad se potvrdi tek posle vise provera, pa pocetak je poslednja uspesna provera, ako je skorasnja
                INSERT INTO outages (tenant_id, kind, resource_id, name, location, state, started_at, error, planned, planned_until)
                VALUES (NEW.tenant_id, TG_ARGV[0], NEW.id, NEW.name, NULLIF(d->>'location', ''), st,
                        CASE WHEN st = 'offline' AND seen > NOW() - interval '30 minutes' AND seen <= NOW() THEN seen ELSE NOW() END,
                        CASE WHEN st = 'offline' THEN left(d->>'last_error', 500) END, mute IS NOT NULL, mute)
                ON CONFLICT DO NOTHING;
            END IF;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Evidencija prekida (% %): %', TG_ARGV[0], OLD.id, SQLERRM;
    END;
    RETURN NULL;
END $$;

DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('servers', 'server'), ('network_devices', 'network_device'), ('ups_devices', 'ups'), ('nas_devices', 'nas'), ('service_checks', 'service')) v(t, k) LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_outage ON %I', r.t);
        EXECUTE format('CREATE TRIGGER trg_outage AFTER UPDATE OF status ON %I FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION track_outage(%L)', r.t, r.k);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_outage_del ON %I', r.t);
        EXECUTE format('CREATE TRIGGER trg_outage_del AFTER DELETE ON %I FOR EACH ROW EXECUTE FUNCTION track_outage(%L)', r.t, r.k);
    END LOOP;
END $$;

-- Jednom: prekidi iz Logova (poslednjih 30 dana) i oni koji traju
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 130) THEN RETURN; END IF;
    CREATE TEMP TABLE now_st ON COMMIT DROP AS
        SELECT id, tenant_id, 'server' AS kind, name, NULL::text AS location, status, last_seen_at, last_error FROM servers
        UNION ALL SELECT id, tenant_id, 'network_device', name, location, status, last_seen_at, last_error FROM network_devices
        UNION ALL SELECT id, tenant_id, 'ups', name, location, status, last_seen_at, last_error FROM ups_devices
        UNION ALL SELECT id, tenant_id, 'nas', name, location, status, last_seen_at, last_error FROM nas_devices
        UNION ALL SELECT id, tenant_id, 'service', name, NULL, status, last_seen_at, last_error FROM service_checks;
    INSERT INTO outages (tenant_id, kind, resource_id, name, location, state, started_at, ended_at, error, planned)
    SELECT e.tenant_id, e.resource_type, e.rid, COALESCE(n.name, e.name, '?'), n.location, e.st, e.at, e.till, left(e.err, 500), e.patching
      FROM (SELECT *, lead(at) OVER (PARTITION BY rid ORDER BY at, id) AS till
              FROM (SELECT a.id, a.tenant_id, a.resource_type, a.resource_id::uuid AS rid, a.occurred_at AS at, a.error_message AS err, a.details->>'name' AS name,
                           COALESCE((a.details->>'patching')::boolean, FALSE) AS patching, outage_state(a.details->>'to') AS st,
                           lag(outage_state(a.details->>'to')) OVER (PARTITION BY a.resource_id ORDER BY a.occurred_at, a.id) AS prev
                      FROM audit_log a
                     WHERE a.resource_type IN ('server', 'network_device', 'ups', 'nas', 'service') AND a.details ? 'to' AND a.tenant_id IS NOT NULL
                       AND a.action ~ '^(server|networkdevice|ups|nas|service)\.(status_|recovery$)' AND a.resource_id ~ '^[0-9a-f-]{36}$') q
             WHERE st IS DISTINCT FROM prev) e
      LEFT JOIN now_st n ON n.id = e.rid
     WHERE e.st IS NOT NULL AND (e.till IS NOT NULL OR outage_state(n.status) = e.st) AND e.tenant_id IN (SELECT id FROM tenants)
    ON CONFLICT DO NOTHING;
    -- kratki prekidi napajanja iz dnevnika UPS-a
    INSERT INTO outages (tenant_id, kind, resource_id, name, state, started_at, ended_at)
    SELECT a.tenant_id, 'ups', a.resource_id::uuid, COALESCE(a.details->>'name', '?'), 'battery', a.occurred_at - make_interval(secs => (a.details->>'duration')::int), a.occurred_at
      FROM audit_log a WHERE a.action = 'ups.power_blip' AND a.details->>'duration' ~ '^\d{1,6}$' AND a.tenant_id IN (SELECT id FROM tenants);
    INSERT INTO outages (tenant_id, kind, resource_id, name, location, state, started_at, error)
    SELECT tenant_id, kind, id, name, location, outage_state(status), last_seen_at, CASE WHEN status = 'offline' THEN left(last_error, 500) END
      FROM now_st WHERE outage_state(status) IS NOT NULL AND last_seen_at IS NOT NULL
    ON CONFLICT DO NOTHING;
    INSERT INTO schema_versions (version, description) VALUES (130, 'OUTAGES_V1: evidencija prekida, preneti prekidi iz Logova');
END $$;

-- ── REPORTS_V1 (29.12.2026): izvestaji za klijente ──
ALTER TABLE ups_devices ADD COLUMN IF NOT EXISTS battery_on DATE;       -- UPS_BATTERY_V1: kad je baterija zamenjena, upisuje korisnik
CREATE TABLE IF NOT EXISTS report_settings (
    id          INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    logo        BYTEA,                                                  -- logo nase firme, za sve tenante
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS report_months (
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    month       DATE        NOT NULL,
    lang        TEXT        NOT NULL CHECK (lang IN ('sr', 'en')),
    advice      JSONB       NOT NULL DEFAULT '[]',                      -- preporuke kako ih je korisnik sredio
    saved_by    TEXT,
    saved_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, month, lang)
);
ALTER TABLE report_months ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';      -- REPORT_WORK_V1: slobodan tekst za klijenta. Godisnji izvestaj je u redu sa month = 31.12.
-- REPORT_WORK_V1 (31.12.2026): intervencije koje korisnik upisuje. Vezane su za datum, pa isti unos vazi za dvonedeljni, mesecni i godisnji izvestaj.
CREATE TABLE IF NOT EXISTS report_interventions (
    id          BIGSERIAL   PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    day         DATE        NOT NULL,
    remote      BOOLEAN     NOT NULL,                                   -- FALSE = na lokaciji
    text        TEXT        NOT NULL,
    created_by  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_report_interventions ON report_interventions (tenant_id, day);
-- REPORT_ARCHIVE_V1 (31.12.2026): napravljeni PDF-ovi, cuvaju se godinu dana. period: 2026-12, 2026 ili 2w:<poslednji dan>; ponovo napravljen zamenjuje stari
CREATE TABLE IF NOT EXISTS report_archive (
    id          BIGSERIAL   PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period      TEXT        NOT NULL,
    lang        TEXT        NOT NULL CHECK (lang IN ('sr', 'en')),
    start_on    DATE        NOT NULL,
    end_on      DATE        NOT NULL,
    pdf         BYTEA       NOT NULL,
    created_by  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, period, lang)
);
-- TV_REPORT_V1 (31.12.2026): TeamViewer konekcije za izvestaj (services/teamviewer.py)
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS tv_token_enc TEXT;
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS tv_read_to TIMESTAMPTZ;         -- dokle je sve preuzeto
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS tv_error TEXT;                  -- greska poslednjeg preuzimanja
CREATE TABLE IF NOT EXISTS tv_connections (
    id          TEXT        PRIMARY KEY,                                -- id iz TeamViewer-a
    user_id     TEXT        NOT NULL,
    user_name   TEXT        NOT NULL,
    device_id   TEXT        NOT NULL,
    device_name TEXT        NOT NULL,
    group_keys  TEXT[]      NOT NULL DEFAULT '{}',                      -- old:<id> i managed:<id>; prazno = bez grupe, ne ulazi u izvestaj
    groups      JSONB       NOT NULL DEFAULT '[]',                      -- key, name, managed
    started_at  TIMESTAMPTZ NOT NULL,
    ended_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_tv_connections ON tv_connections (started_at);
CREATE TABLE IF NOT EXISTS report_tv (                                  -- ciji korisnici i koje grupe ulaze u izvestaj tenanta
    tenant_id   UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    users       TEXT[]      NOT NULL DEFAULT '{}',
    groups      TEXT[]      NOT NULL DEFAULT '{}',
    updated_by  TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE report_tv ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;      -- REPORT_MODULE_V1: ceo deo ukljucen u izvestaj tenanta; izbor ostaje i kad je iskljucen
-- ZM_REPORT_V1 (31.12.2026): Zammad tiketi za izvestaj (services/zammad.py)
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS zm_url TEXT;
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS zm_token_enc TEXT;
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS zm_read_to TIMESTAMPTZ;
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS zm_error TEXT;
ALTER TABLE report_settings ADD COLUMN IF NOT EXISTS zm_orgs JSONB;                 -- sve organizacije, i one bez tiketa: id, name
CREATE TABLE IF NOT EXISTS zm_tickets (
    id          BIGINT      PRIMARY KEY,                                -- id iz Zammad-a
    number      TEXT        NOT NULL,
    title       TEXT        NOT NULL,
    org_id      TEXT,
    org_name    TEXT        NOT NULL DEFAULT '',
    state       TEXT        NOT NULL,                                   -- vrsta stanja: new, open, pending ..., closed, merged
    opened_at   TIMESTAMPTZ NOT NULL,
    closed_at   TIMESTAMPTZ,                                            -- poslednje zatvaranje; NULL dok nije resen
    hidden      BOOLEAN     NOT NULL DEFAULT FALSE                      -- korisnik ga je izbacio iz izvestaja
);
CREATE INDEX IF NOT EXISTS idx_zm_tickets ON zm_tickets (org_id, opened_at);
CREATE TABLE IF NOT EXISTS report_zm (                                  -- koje organizacije ulaze u izvestaj tenanta
    tenant_id   UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    orgs        TEXT[]      NOT NULL DEFAULT '{}',
    updated_by  TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON report_settings, report_months, report_interventions, report_archive, tv_connections, report_tv, zm_tickets, report_zm TO backplane;
GRANT USAGE, SELECT ON SEQUENCE report_interventions_id_seq, report_archive_id_seq TO backplane;

-- OUTAGE_UPTIME_V1, jednom: raniji prekidi po sadasnjem uptime-u. Pokrenut pre prekida = radio je sve vreme; pokrenut u toku prekida = bio je ugasen;
-- pokrenut kasnije = za taj prekid se vise ne zna.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 131) THEN RETURN; END IF;
    UPDATE outages o SET ran = b.boot <= o.started_at
      FROM (SELECT id, 'server' AS kind, to_jsonb(s) AS d FROM servers s UNION ALL SELECT id, 'network_device', to_jsonb(n) FROM network_devices n UNION ALL SELECT id, 'nas', to_jsonb(a) FROM nas_devices a) x
           CROSS JOIN LATERAL device_boot(x.kind, x.d) b
     WHERE o.resource_id = x.id AND o.state = 'offline' AND o.ran IS NULL AND o.ended_at IS NOT NULL AND b.at > o.started_at AND b.boot <= o.ended_at;
    INSERT INTO schema_versions (version, description) VALUES (131, 'OUTAGE_UPTIME_V1: raniji prekidi provereni po uptime-u');
END $$;

-- OUTAGE_BOOT_V1, jednom: vreme pokretanja za ranije prekide, gde se jos zna (uredjaj posle toga nije ponovo pokretan).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 132) THEN RETURN; END IF;
    UPDATE outages o SET booted_at = b.boot
      FROM (SELECT id, 'server' AS kind, to_jsonb(s) AS d FROM servers s UNION ALL SELECT id, 'network_device', to_jsonb(n) FROM network_devices n UNION ALL SELECT id, 'nas', to_jsonb(a) FROM nas_devices a) x
           CROSS JOIN LATERAL device_boot(x.kind, x.d) b
     WHERE o.resource_id = x.id AND o.state = 'offline' AND o.ran = FALSE AND o.booted_at IS NULL AND b.boot > o.started_at AND b.boot <= o.ended_at;
    INSERT INTO schema_versions (version, description) VALUES (132, 'OUTAGE_BOOT_V1: ugasen uredjaj se racuna do ponovnog pokretanja');
END $$;

-- PLANNED_PROOF_V1, jednom: rucne oznake od ranije. Triger uvek upise planned_until, a prekidi preneti iz Logova su stariji od evidencije (130).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM schema_versions WHERE version = 133) THEN RETURN; END IF;
    UPDATE outages SET planned_by = 'manual' WHERE planned AND planned_until IS NULL AND planned_by IS NULL
       AND (note_by IS NOT NULL OR started_at >= (SELECT applied_at FROM schema_versions WHERE version = 130));
    INSERT INTO schema_versions (version, description) VALUES (133, 'PLANNED_PROOF_V1: planirani radovi se proveravaju');
END $$;

-- ERRORLOG_V1 (30.12.2026): Logovi gresaka (services/error_logs.py). Red = isti problem na istom serveru; ceo log ostaje na serveru.
ALTER TABLE servers ADD COLUMN IF NOT EXISTS error_logs BOOLEAN NOT NULL DEFAULT TRUE;       -- da li se cita
CREATE TABLE IF NOT EXISTS error_logs (
    id          BIGSERIAL   PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    server_id   UUID        NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    key         TEXT        NOT NULL,                      -- md5 izvora i poruke bez promenljivih delova; isti na svim serverima
    source      TEXT        NOT NULL,                      -- program, "Provider ID" ili docker:<kontejner>
    msg         TEXT        NOT NULL,                      -- poruka bez promenljivih delova; rule:<id> = zbirni red
    rule        TEXT        NOT NULL DEFAULT '',           -- id iz error_rules.py; prazno = neprepoznato
    category    TEXT        NOT NULL,
    auto_level  TEXT        NOT NULL CHECK (auto_level IN ('critical', 'important', 'watch', 'noise')),
    many        INTEGER,                                   -- watch postaje important kad ih je toliko od juce
    count       BIGINT      NOT NULL,
    quiet       BIGINT      NOT NULL DEFAULT 0,            -- od toga oko gasenja i podizanja servera
    first_at    TIMESTAMPTZ NOT NULL,
    last_at     TIMESTAMPTZ NOT NULL,
    samples     JSONB       NOT NULL DEFAULT '[]',         -- poslednjih nekoliko: at (epoch), text, source
    state       TEXT        NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'seen', 'resolved')),
    reopened    BOOLEAN     NOT NULL DEFAULT FALSE,        -- ponovilo se posle "reseno"
    resolved_at TIMESTAMPTZ,
    UNIQUE (server_id, key)
);
CREATE INDEX IF NOT EXISTS idx_error_logs_tenant ON error_logs (tenant_id, last_at DESC);
CREATE TABLE IF NOT EXISTS error_log_days (
    problem_id  BIGINT      NOT NULL REFERENCES error_logs(id) ON DELETE CASCADE,
    day         DATE        NOT NULL,
    n           INTEGER     NOT NULL,
    PRIMARY KEY (problem_id, day)
);
CREATE TABLE IF NOT EXISTS error_log_reads (
    server_id   UUID        PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
    read_to     BIGINT,                                    -- dokle je procitano, po satu servera (epoch)
    read_at     TIMESTAMPTZ,
    error       TEXT,
    error_at    TIMESTAMPTZ,
    limited     BOOLEAN     NOT NULL DEFAULT FALSE,        -- korisnik na serveru ne vidi ceo journal
    skipped     INTEGER     NOT NULL DEFAULT 0             -- unosa preko granice u poslednjem citanju
);
-- odluka korisnika o hitnosti: jedan server, ceo tenant (server_id NULL) ili svi (oba NULL). Uze pravilo ima prednost
CREATE TABLE IF NOT EXISTS error_log_rules (
    id          BIGSERIAL   PRIMARY KEY,
    key         TEXT        NOT NULL,
    tenant_id   UUID        REFERENCES tenants(id) ON DELETE CASCADE,
    server_id   UUID        REFERENCES servers(id) ON DELETE CASCADE,
    level       TEXT        NOT NULL CHECK (level IN ('critical', 'important', 'watch', 'noise')),
    created_by  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (server_id IS NULL OR tenant_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_error_log_rules ON error_log_rules (key, COALESCE(tenant_id::text, ''), COALESCE(server_id::text, ''));
DROP VIEW IF EXISTS error_log_view;
CREATE VIEW error_log_view AS
SELECT p.*, COALESCE(d.n, 0)::int AS recent, r.level AS user_level, r.scope,
       COALESCE(r.level, CASE WHEN p.count = p.quiet THEN 'noise' WHEN p.auto_level = 'watch' AND d.n >= p.many THEN 'important' ELSE p.auto_level END) AS level
  FROM error_logs p
  LEFT JOIN LATERAL (SELECT sum(n) AS n FROM error_log_days WHERE problem_id = p.id AND day >= CURRENT_DATE - 1) d ON TRUE
  LEFT JOIN LATERAL (SELECT u.level, CASE WHEN u.server_id IS NOT NULL THEN 'server' WHEN u.tenant_id IS NOT NULL THEN 'tenant' ELSE 'all' END AS scope
                       FROM error_log_rules u WHERE u.key = p.key AND (u.server_id = p.server_id OR (u.server_id IS NULL AND (u.tenant_id = p.tenant_id OR u.tenant_id IS NULL)))
                      ORDER BY u.server_id NULLS LAST, u.tenant_id NULLS LAST LIMIT 1) r ON TRUE;
GRANT SELECT, INSERT, UPDATE, DELETE ON error_logs, error_log_days, error_log_reads, error_log_rules TO backplane;
GRANT SELECT ON error_log_view TO backplane;
GRANT USAGE, SELECT ON SEQUENCE error_logs_id_seq, error_log_rules_id_seq TO backplane;
