-- Candidate scoring: application + interview, combined into overall_score for ranking.
ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS application_score NUMERIC(3,1),
  ADD COLUMN IF NOT EXISTS application_score_summary TEXT,
  ADD COLUMN IF NOT EXISTS application_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS interview_score NUMERIC(3,1),
  ADD COLUMN IF NOT EXISTS interview_scored_at TIMESTAMPTZ,
  -- Computed by app code on write: weighted combo of application + interview
  -- when both exist; falls back to whichever exists. Stored as a column so the
  -- pipeline / inbox can ORDER BY it efficiently.
  ADD COLUMN IF NOT EXISTS overall_score NUMERIC(3,1);

-- Index for the order-by-score queries we'll be doing on every page load.
CREATE INDEX IF NOT EXISTS candidates_overall_score_idx ON candidates (overall_score DESC NULLS LAST);
