-- Switch from a markdown-text framework to a URL pointing at the source-of-truth
-- doc (Google Doc, Notion, etc). The Framework tab in the candidate drawer
-- becomes a one-click button that opens the doc in a new tab.

ALTER TABLE roles
  DROP COLUMN IF EXISTS interview_framework;

ALTER TABLE roles
  ADD COLUMN IF NOT EXISTS interview_framework_url TEXT;
