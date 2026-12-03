-- core/004_login_identities.sql
-- Sign-in with Apple, Microsoft or a phone number. Each row ties one outside
-- identity (the provider's stable id for the person) to one VoroniX user.
-- Google keeps its own column on users (google_sub) from 001.
CREATE TABLE IF NOT EXISTS user_identities (
  provider   VARCHAR(16)  NOT NULL CHECK (provider IN ('apple', 'microsoft', 'phone')),
  subject    VARCHAR(255) NOT NULL,
  user_id    UUID         NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities (user_id);

-- A user may now have neither a password nor Google: they sign in with one of
-- the identities above. The old rule "password or Google" no longer holds.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_check;

-- One-time codes for phone sign-in. Our server makes and checks them; only a
-- hash is kept. A new code replaces the old one for the same number.
CREATE TABLE IF NOT EXISTS phone_codes (
  phone      VARCHAR(16) PRIMARY KEY CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash  CHAR(64)    NOT NULL,
  attempts   SMALLINT    NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > created_at)
);

-- Phone sign-in through our Telegram bot: the browser waits on a random token
-- (only its hash is kept); the bot fills in the number the person shared.
CREATE TABLE IF NOT EXISTS telegram_logins (
  token_hash CHAR(64)    PRIMARY KEY,
  chat_id    BIGINT,
  phone      VARCHAR(16),
  timezone   VARCHAR(64),
  currency   CHAR(3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS telegram_logins_chat_idx ON telegram_logins (chat_id);
