-- New pipeline stage: "Decision Needed" — sits between test_project and hired.
-- Used for candidates whose test project is in but a final yes/no hasn't been
-- made yet. Keeps the Test Project column from doubling as a holding pen.

ALTER TYPE pipeline_stage ADD VALUE IF NOT EXISTS 'decision_needed' AFTER 'test_project';
