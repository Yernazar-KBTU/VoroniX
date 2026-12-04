-- Allow the Gemini integration provider for the per-business API key.
ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_provider_check;
ALTER TABLE integrations
  ADD CONSTRAINT integrations_provider_check CHECK (
    provider IN ('telegram', 'whatsapp', 'instagram', 'claude', 'gemini', 'kaspi', 'google_calendar', 'webhook')
  );
