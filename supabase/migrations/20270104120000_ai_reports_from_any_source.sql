-- Count every AI report, whatever it was written from.
--
-- Aj, 2027-01-02: AI reports are 3 a month on Starter, 100 a month per person
-- on Pro and unlimited on Team, and a whole-job report, a report from picked
-- photos and a report from a walkthrough all count the same.
--
-- The ledger only took walkthrough reports, because walkthrough_id was
-- required. Dropping that lets the other two be recorded in the same place.
--
-- Until this has run, the API cannot record those two kinds and lets them
-- through uncounted, as it does today. Nothing breaks either way.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog).

SET lock_timeout = '5s';

ALTER TABLE public.auto_report_generations ALTER COLUMN walkthrough_id DROP NOT NULL;
