-- tenant/014_dashboards.sql
-- Start panels per role and who-did-what in the audit log.

-- 1. "Client arrived": the master marks it, the visit stays Booked/Confirmed until it is done.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMPTZ;

-- 2. Who made the change: the signed-in user's id. The API sets app.actor on
--    each connection (db/pool.ts), so the row triggers record it without
--    knowing about users. Empty for the AI, webhooks and background jobs.
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor TEXT DEFAULT NULLIF(current_setting('app.actor', true), '');
CREATE INDEX IF NOT EXISTS audit_log_changed_idx ON audit_log (changed_at DESC);

-- 3. Indexes for the panels: a master's own day, the day's schedule by status,
--    new clients of a period, the latest chats.
CREATE INDEX IF NOT EXISTS appointments_master_start_idx ON appointments (master_id, start_at);
CREATE INDEX IF NOT EXISTS appointments_status_start_idx ON appointments (status, start_at);
CREATE INDEX IF NOT EXISTS appointments_created_idx ON appointments (created_at);
CREATE INDEX IF NOT EXISTS clients_created_idx ON clients (created_at);
CREATE INDEX IF NOT EXISTS conversations_updated_idx ON conversations (updated_at DESC);
CREATE INDEX IF NOT EXISTS ai_runs_outcome_created_idx ON ai_runs (outcome, created_at);
