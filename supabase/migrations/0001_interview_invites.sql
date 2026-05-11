-- Interview invite flow: new "interview_booked" stage between
-- interview_requested and hired, plus timestamps and an email audit log.
--
-- Apply in Supabase SQL editor:
--   https://supabase.com/dashboard/project/umhxmbrmaivbaxnvxike/sql
--
-- IMPORTANT: Run this file as TWO SEPARATE queries. Postgres won't let you
-- add a new enum value and use it in the same transaction.

-- ─── QUERY 1 (run alone) ──────────────────────────────────────────────────
ALTER TYPE pipeline_stage ADD VALUE IF NOT EXISTS 'interview_booked' AFTER 'interview_requested';

-- ─── QUERY 2 (run after Query 1 commits) ──────────────────────────────────
ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS invited_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS booked_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS interview_at  TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS email_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id UUID REFERENCES candidates(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL,
  to_email     TEXT NOT NULL,
  subject      TEXT NOT NULL,
  body         TEXT,
  resend_id    TEXT,
  sent_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  error        TEXT
);

CREATE INDEX IF NOT EXISTS email_log_candidate_id_idx ON email_log(candidate_id);
CREATE INDEX IF NOT EXISTS email_log_kind_sent_at_idx ON email_log(kind, sent_at DESC);

ALTER TABLE email_log ENABLE ROW LEVEL SECURITY;
