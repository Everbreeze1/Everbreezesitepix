-- Usage ledger for "Change with AI" in the document template editor.
--
-- Aj, 2027-01-01: let people describe how a template should change and have AI
-- make the change, on the second and third plans, with a monthly limit.
--
-- One row per change delivered. The limit is per company, not per person, so
-- it is counted by team_id. Token counts are kept so the real cost of a
-- request can be read from here rather than guessed.
--
-- Written and read by the API with the service role only. RLS is on with no
-- policies, so a browser can neither read it nor add to it.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). Nothing else in the product depends on it.

SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.template_ai_edits (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- The plan at the time, so a later upgrade does not rewrite history.
  plan text NOT NULL,
  input_tokens integer,
  -- Includes the model's thinking, which is billed as output.
  output_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS template_ai_edits_team_idx
  ON public.template_ai_edits(team_id, created_at DESC);

ALTER TABLE public.template_ai_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.template_ai_edits FROM anon, authenticated;
GRANT ALL ON public.template_ai_edits TO service_role;
