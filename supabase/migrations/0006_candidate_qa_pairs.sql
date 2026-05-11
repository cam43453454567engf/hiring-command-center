-- Store the candidate's actual question/answer pairs from the source application
-- form, in submission order. Lets the drawer render the questions the candidate
-- was actually asked (which differ per role on the unified Typeform) instead of
-- a fixed schema of regex-extracted columns that mis-label cross-role answers.

ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS qa_pairs JSONB;
