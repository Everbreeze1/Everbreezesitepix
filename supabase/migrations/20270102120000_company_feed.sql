-- A company feed: photos taken without picking a project first.
--
-- `photos.project_id` is required, and who may see a photo, its comments, its
-- tags and its file all follow from that project. So the feed is a project row
-- of its own, one per company, with the status `company_feed`. Every rule about
-- photos then applies to it unchanged, and moving a photo from the feed to a
-- job is the same move as between two jobs. The app and the website leave rows
-- with that status out of every list of projects.
--
-- WHO SEES IT: everybody on the company's team, crew with the Restricted role
-- included. Outside collaborators (subcontractors) do not.
--
-- The row is made the first time somebody opens the Camera tab.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app works before and after: until this
-- has run, the Camera tab asks which project the photos are for.

SET lock_timeout = '5s';

-- One feed per company.
CREATE UNIQUE INDEX IF NOT EXISTS projects_one_company_feed
  ON public.projects (created_by) WHERE status = 'company_feed';

-- ---------------------------------------------------------------------------
-- The caller's company feed, made if it is not there yet.
-- NULL for an outside collaborator, who has no company here to post to.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.company_feed_project()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _me uuid := auth.uid();
  _owner uuid;
  _feed uuid;
BEGIN
  IF _me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;

  SELECT t.owner_id INTO _owner
    FROM public.teams t
   WHERE t.id = public.user_team_id(_me);

  IF _owner IS NULL THEN
    IF public.is_subcontractor(_me) THEN RETURN NULL; END IF;
    _owner := _me;
  END IF;

  SELECT p.id INTO _feed
    FROM public.projects p
   WHERE p.created_by = _owner AND p.status = 'company_feed';
  IF _feed IS NOT NULL THEN RETURN _feed; END IF;

  INSERT INTO public.projects (created_by, name, status)
  VALUES (_owner, 'Company feed', 'company_feed')
  ON CONFLICT (created_by) WHERE status = 'company_feed' DO NOTHING;

  SELECT p.id INTO _feed
    FROM public.projects p
   WHERE p.created_by = _owner AND p.status = 'company_feed';
  RETURN _feed;
END $$;

REVOKE ALL ON FUNCTION public.company_feed_project() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_feed_project() TO authenticated;

-- ---------------------------------------------------------------------------
-- Restricted crew reach their own company's feed without being assigned to it.
-- Restated in full from 20260911000000; the second EXISTS is the only change.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_can_reach_project(_user_id uuid, _project_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.project_assignments pa
      JOIN public.projects p          ON p.id = pa.project_id
      JOIN public.team_members viewer ON viewer.user_id = pa.user_id
      JOIN public.team_members owner  ON owner.user_id  = p.created_by
     WHERE pa.user_id = _user_id
       AND pa.project_id = _project_id
       AND viewer.team_id = owner.team_id
  ) OR EXISTS (
    SELECT 1
      FROM public.projects p
      JOIN public.teams t             ON t.owner_id = p.created_by
      JOIN public.team_members viewer ON viewer.team_id = t.id
     WHERE p.id = _project_id
       AND p.status = 'company_feed'
       AND viewer.user_id = _user_id
  )
$$;

REVOKE ALL ON FUNCTION public.member_can_reach_project(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.member_can_reach_project(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- The feed is not a job: it cannot be renamed, finished, archived, put on a
-- pipeline or deleted, any of which would lose everybody's photos or turn it
-- into a project in the list. Deleting the whole account still removes it:
-- that runs with no signed-in user.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.keep_company_feed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'The company feed cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  -- Handed to somebody else, when the person it belonged to leaves. The new
  -- owner may have a feed already, so this one becomes a finished project.
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    NEW.status := 'completed';
    RETURN NEW;
  END IF;

  NEW.status := OLD.status;
  NEW.name := OLD.name;
  NEW.archived := false;
  NEW.deleted_at := NULL;
  NEW.pipeline_stage_id := NULL;
  RETURN NEW;
END $$;

-- Named to run after the other triggers on this table, which go by name.
DROP TRIGGER IF EXISTS zz_keep_company_feed ON public.projects;
CREATE TRIGGER zz_keep_company_feed
  BEFORE UPDATE OR DELETE ON public.projects
  FOR EACH ROW WHEN (OLD.status = 'company_feed')
  EXECUTE FUNCTION public.keep_company_feed();

NOTIFY pgrst, 'reload schema';
