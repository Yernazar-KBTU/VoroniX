-- Allow each business to choose the Gemini API provider for chat replies.
ALTER TABLE business_settings DROP CONSTRAINT IF EXISTS business_settings_ai_engine_check;
ALTER TABLE business_settings
  ADD CONSTRAINT business_settings_ai_engine_check CHECK (ai_engine IN ('voronix', 'claude', 'gemini', 'voronixai'));
