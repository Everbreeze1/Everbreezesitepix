-- A team member does not pick their own job title.
--
-- Aj, 2027-01-01: that "should be done by the manager or the one that opened
-- their account". The profile page writes the signed-in person's own `profiles`
-- row directly, so locking the box alone would not stop anybody, and phones on
-- an older app version still send the title with every save.
--
-- Owners, admins, managers and solo accounts (no team row) keep their own title
-- editable. Everybody else's is set on the Team page, through the API's service
-- role, which has no signed-in user and is not limited here.
--
-- The old title is kept quietly rather than refused, so saving a new name from
-- an older app still works.
--
-- `canSetOwnJobTitle()` in packages/shared/src/team-permissions.ts is the same
-- rule for the screens. If one changes, change both.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app and website work before and after.

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.protect_own_job_title() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.team_members m
    WHERE m.user_id = auth.uid()
      AND m.role::text NOT IN ('owner', 'admin', 'manager')
  ) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- An upsert lands here first, then in the UPDATE branch, which restores it.
    NEW.job_title := NULL;
  ELSE
    NEW.job_title := OLD.job_title;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_own_job_title() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_protect_own_job_title ON public.profiles;
CREATE TRIGGER profiles_protect_own_job_title
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_own_job_title();
