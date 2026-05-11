-- Captures the candidate's answer to "Where did you hear about this job
-- opportunity?" plus an LLM-categorized bucket label (e.g. "Cameron's YouTube",
-- "Alessandro's Twitter", "Friend referral"). Powers the Sources donut on the
-- inbox so we can see which channels are driving talent and segment by creator.

ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS referral_source_raw TEXT,
  ADD COLUMN IF NOT EXISTS referral_source_bucket TEXT;

CREATE INDEX IF NOT EXISTS candidates_referral_bucket_idx
  ON candidates (referral_source_bucket);
