-- Positions: who on a team may do what, and positions the owner makes up.
--
-- Aj, 2027-01-01, approved "Build it as proposed": Technician and Manager are
-- built in, and on the Team plan an owner or admin can also create positions of
-- their own, each a name and a set of switches.
--
-- HOW A CUSTOM POSITION IS STORED. `team_members.role` stays what it was and
-- `position_id` is added beside it. A person on a custom position always carries
-- the role `standard` or `restricted`, so every older rule that reads `role`
-- treats them as crew, and only the functions below give them more. If the
-- company leaves the Team plan the position stops counting and they are a
-- technician again, still limited to their jobs if they were.
--
-- `member_permissions()` is the one answer, and the API asks it too. The same
-- table for the built-in positions is in packages/shared/src/team-permissions.ts
-- and tests/positions.test.ts compares the two.
--
-- Writes with no signed-in user (the API's service role) are not limited here.
-- Somebody with no team row is a solo account and keeps full control.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog), after 20270103210000.

SET lock_timeout = '5s';

BEGIN;

-- 1. The positions a company makes -------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_positions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id     uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  permissions text[] NOT NULL DEFAULT '{}',
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- Billing, company settings and deleting for good can never be switched on.
  CONSTRAINT team_positions_permissions_check CHECK (permissions <@ ARRAY[
    'view_all_projects', 'create_projects', 'assign_tasks', 'assign_crew',
    'send_contracts', 'share_links', 'trash_anything', 'manage_templates',
    'manage_portfolio', 'manage_own_crew'
  ]::text[])
);

CREATE UNIQUE INDEX IF NOT EXISTS team_positions_name_unique
  ON public.team_positions (team_id, lower(btrim(name)));

-- Read and written by the API only.
ALTER TABLE public.team_positions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_positions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_positions TO service_role;

-- A position cannot disappear from under the people who hold it. NO ACTION, not
-- RESTRICT: it is checked at the end, so closing a company still works.
ALTER TABLE public.team_members ADD COLUMN IF NOT EXISTS position_id uuid;
ALTER TABLE public.team_members DROP CONSTRAINT IF EXISTS team_members_position_id_fkey;
ALTER TABLE public.team_members ADD CONSTRAINT team_members_position_id_fkey
  FOREIGN KEY (position_id) REFERENCES public.team_positions(id) ON DELETE NO ACTION;

ALTER TABLE public.team_invites ADD COLUMN IF NOT EXISTS position_id uuid;
ALTER TABLE public.team_invites DROP CONSTRAINT IF EXISTS team_invites_position_id_fkey;
ALTER TABLE public.team_invites ADD CONSTRAINT team_invites_position_id_fkey
  FOREIGN KEY (position_id) REFERENCES public.team_positions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS team_members_position_idx ON public.team_members (position_id);
CREATE INDEX IF NOT EXISTS team_invites_position_idx ON public.team_invites (position_id);

-- 2. Keep role and position in step ------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_position_role() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _position public.team_positions%ROWTYPE;
  _role text;
BEGIN
  IF NEW.position_id IS NULL THEN RETURN NEW; END IF;

  SELECT * INTO _position FROM public.team_positions WHERE id = NEW.position_id;
  IF NOT FOUND OR _position.team_id IS DISTINCT FROM NEW.team_id THEN
    RAISE EXCEPTION 'That position belongs to another team.' USING ERRCODE = 'check_violation';
  END IF;

  _role := CASE WHEN 'view_all_projects' = ANY (_position.permissions)
                THEN 'standard' ELSE 'restricted' END;

  -- Somebody set a plain role without touching the position: the role wins.
  IF TG_OP = 'UPDATE'
     AND NEW.position_id IS NOT DISTINCT FROM OLD.position_id
     AND NEW.role IS DISTINCT FROM OLD.role
     AND NEW.role::text <> _role THEN
    NEW.position_id := NULL;
    RETURN NEW;
  END IF;

  NEW.role := _role;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_position_role() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS team_members_sync_position ON public.team_members;
CREATE TRIGGER team_members_sync_position
  BEFORE INSERT OR UPDATE ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.sync_position_role();

DROP TRIGGER IF EXISTS team_invites_sync_position ON public.team_invites;
CREATE TRIGGER team_invites_sync_position
  BEFORE INSERT OR UPDATE ON public.team_invites
  FOR EACH ROW EXECUTE FUNCTION public.sync_position_role();

-- Changing a position reaches everybody who holds it.
CREATE OR REPLACE FUNCTION public.apply_position_change() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.team_members SET position_id = position_id WHERE position_id = NEW.id;
  UPDATE public.team_invites SET position_id = position_id WHERE position_id = NEW.id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_position_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS team_positions_apply_change ON public.team_positions;
CREATE TRIGGER team_positions_apply_change
  AFTER UPDATE ON public.team_positions
  FOR EACH ROW EXECUTE FUNCTION public.apply_position_change();

-- 3. The one answer -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.built_in_permissions(_role text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE _role
    WHEN 'owner' THEN ARRAY['billing', 'manage_users', 'destructive_actions', 'manage_own_crew', 'view_all_projects', 'create_projects', 'assign_tasks', 'assign_crew', 'send_contracts', 'share_links', 'trash_anything', 'manage_templates', 'manage_portfolio']
    WHEN 'admin' THEN ARRAY['billing', 'manage_users', 'destructive_actions', 'manage_own_crew', 'view_all_projects', 'create_projects', 'assign_tasks', 'assign_crew', 'send_contracts', 'share_links', 'trash_anything', 'manage_templates', 'manage_portfolio']
    WHEN 'manager' THEN ARRAY['manage_own_crew', 'view_all_projects', 'create_projects', 'assign_tasks', 'assign_crew', 'send_contracts', 'share_links', 'trash_anything', 'manage_templates', 'manage_portfolio']
    WHEN 'restricted' THEN ARRAY['assigned_projects_only', 'share_links']
    ELSE ARRAY['view_all_projects', 'create_projects', 'share_links']
  END;
$$;
REVOKE ALL ON FUNCTION public.built_in_permissions(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.member_permissions(_user_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN p.id IS NOT NULL
         AND m.role::text NOT IN ('owner', 'admin', 'manager')
         AND (t.is_internal OR (
           t.plan::text = 'team'
           AND t.subscription_status::text IN ('active', 'trialing', 'past_due')
         ))
        THEN p.permissions || CASE WHEN 'view_all_projects' = ANY (p.permissions)
               THEN '{}'::text[] ELSE ARRAY['assigned_projects_only'] END
        ELSE public.built_in_permissions(m.role::text)
      END
      FROM public.team_members m
      JOIN public.teams t ON t.id = m.team_id
      LEFT JOIN public.team_positions p ON p.id = m.position_id
      WHERE m.user_id = _user_id
      LIMIT 1
    ),
    public.built_in_permissions('owner')
  );
$$;
REVOKE ALL ON FUNCTION public.member_permissions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.member_permissions(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.member_can(_user_id uuid, _permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _permission = ANY (public.member_permissions(_user_id));
$$;
REVOKE ALL ON FUNCTION public.member_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_can(uuid, text) TO authenticated, service_role;

-- 4. Rules that named the roles themselves now ask it -------------------------
CREATE OR REPLACE FUNCTION public.can_assign_tasks(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.member_can(_user_id, 'assign_tasks');
$$;

CREATE OR REPLACE FUNCTION public.can_manage_portfolio(_user_id uuid, _team_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members m
    WHERE m.user_id = _user_id AND m.team_id = _team_id
  ) AND public.member_can(_user_id, 'manage_portfolio');
$$;

-- Restated from 20261008000000; only the list of roles became the question.
CREATE OR REPLACE FUNCTION public.can_author_templates(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id
    WHERE tm.user_id = _user_id
      AND (
        t.is_internal
        OR (
          t.plan IN ('pro', 'team')
          AND t.subscription_status IN ('active', 'trialing', 'past_due')
        )
      )
  ) AND public.member_can(_user_id, 'manage_templates');
$$;

-- Managers could open the label editor but the database ignored their changes,
-- and a technician could rename any label they had made.
DROP POLICY IF EXISTS "Managers can update labels" ON public.labels;
CREATE POLICY "Managers can update labels" ON public.labels
  FOR UPDATE TO authenticated
  USING (
    public.member_can(auth.uid(), 'manage_templates')
    AND (created_by = auth.uid() OR team_id = public.user_team_id(auth.uid()))
  )
  WITH CHECK (
    public.member_can(auth.uid(), 'manage_templates')
    AND (created_by = auth.uid() OR team_id = public.user_team_id(auth.uid()))
  );
DROP POLICY IF EXISTS "Managers can delete labels" ON public.labels;
CREATE POLICY "Managers can delete labels" ON public.labels
  FOR DELETE TO authenticated
  USING (
    public.member_can(auth.uid(), 'manage_templates')
    AND (created_by = auth.uid() OR team_id = public.user_team_id(auth.uid()))
  );

-- 5. Trash, and deleting for good ---------------------------------------------
-- A technician moves only their own photos, videos and jobs to Trash and back.
-- Only an owner or admin deletes photos and jobs for good. The nightly clean-up
-- of Trash has no signed-in user and carries on.
CREATE OR REPLACE FUNCTION public.enforce_trash_rights() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _me uuid := auth.uid();
  -- The column that says whose it is: uploaded_by or created_by.
  _whose text := TG_ARGV[0];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF _me IS NULL THEN RETURN OLD; END IF;
    IF TG_TABLE_NAME IN ('photos', 'projects') THEN
      IF NOT public.member_can(_me, 'destructive_actions') THEN
        RAISE EXCEPTION 'Only an owner or admin can delete this for good.'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF (to_jsonb(OLD) ->> _whose) IS DISTINCT FROM _me::text
          AND NOT public.member_can(_me, 'trash_anything') THEN
      RAISE EXCEPTION 'Only the person who recorded this, an owner or a manager can delete it.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF _me IS NULL THEN RETURN NEW; END IF;
  IF public.member_can(_me, 'trash_anything') THEN RETURN NEW; END IF;

  -- Claiming somebody's work as your own would unlock the rule below.
  IF (to_jsonb(NEW) ->> _whose) IS DISTINCT FROM (to_jsonb(OLD) ->> _whose) THEN
    RAISE EXCEPTION 'Only an owner or manager can change who this belongs to.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (to_jsonb(NEW) ->> 'deleted_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'deleted_at')
     AND (to_jsonb(OLD) ->> _whose) IS DISTINCT FROM _me::text THEN
    RAISE EXCEPTION 'Only the person who added this, an owner or a manager can move it to Trash.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_trash_rights() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photos_trash_rights ON public.photos;
CREATE TRIGGER photos_trash_rights
  BEFORE UPDATE OF deleted_at, uploaded_by ON public.photos
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('uploaded_by');
DROP TRIGGER IF EXISTS photos_delete_rights ON public.photos;
CREATE TRIGGER photos_delete_rights
  BEFORE DELETE ON public.photos
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('uploaded_by');

DROP TRIGGER IF EXISTS projects_trash_rights ON public.projects;
CREATE TRIGGER projects_trash_rights
  BEFORE UPDATE OF deleted_at, created_by ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('created_by');
DROP TRIGGER IF EXISTS projects_delete_rights ON public.projects;
CREATE TRIGGER projects_delete_rights
  BEFORE DELETE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('created_by');

-- Recordings have no Trash, so deleting one is the whole question.
DROP TRIGGER IF EXISTS videos_trash_rights ON public.videos;
CREATE TRIGGER videos_trash_rights
  BEFORE UPDATE OF uploaded_by OR DELETE ON public.videos
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('uploaded_by');
DROP TRIGGER IF EXISTS walkthroughs_trash_rights ON public.walkthroughs;
CREATE TRIGGER walkthroughs_trash_rights
  BEFORE UPDATE OF created_by OR DELETE ON public.walkthroughs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trash_rights('created_by');

-- 6. Creating jobs --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_create_project() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     -- Made for the whole company by whoever opens the camera first.
     OR NEW.status::text = 'company_feed'
     OR public.member_can(auth.uid(), 'create_projects') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Your position cannot create jobs. Ask an owner or manager.'
    USING ERRCODE = 'check_violation';
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_create_project() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS projects_create_rights ON public.projects;
CREATE TRIGGER projects_create_rights
  BEFORE INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_create_project();

-- 7. Links for customers ----------------------------------------------------------
-- Turning a link on needs the switch. Turning one off never does.
CREATE OR REPLACE FUNCTION public.enforce_share_rights() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.member_can(auth.uid(), 'share_links') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Your position cannot share links with customers. Ask an owner or manager.'
    USING ERRCODE = 'check_violation';
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_share_rights() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photo_shares_share_rights ON public.photo_shares;
CREATE TRIGGER photo_shares_share_rights
  BEFORE INSERT ON public.photo_shares
  FOR EACH ROW EXECUTE FUNCTION public.enforce_share_rights();

DROP TRIGGER IF EXISTS projects_share_rights ON public.projects;
CREATE TRIGGER projects_share_rights
  BEFORE UPDATE OF share_revoked_at ON public.projects
  FOR EACH ROW WHEN (OLD.share_revoked_at IS NOT NULL AND NEW.share_revoked_at IS NULL)
  EXECUTE FUNCTION public.enforce_share_rights();

-- A new report's link works from the moment it is made, so for somebody who may
-- not share, it starts switched off.
CREATE OR REPLACE FUNCTION public.start_unshared() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.member_can(auth.uid(), 'share_links') THEN
    NEW.revoked_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.start_unshared() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  _table text;
BEGIN
  FOREACH _table IN ARRAY ARRAY[
    'project_reports', 'project_pages', 'project_checklists', 'project_workflows'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', _table || '_start_unshared', _table);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON public.%I
         FOR EACH ROW WHEN (NEW.revoked_at IS NULL)
         EXECUTE FUNCTION public.start_unshared()',
      _table || '_start_unshared', _table);
  END LOOP;

  FOREACH _table IN ARRAY ARRAY[
    'photo_shares', 'project_reports', 'project_pages', 'project_checklists', 'project_workflows'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', _table || '_reshare_rights', _table);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OF revoked_at ON public.%I
         FOR EACH ROW WHEN (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL)
         EXECUTE FUNCTION public.enforce_share_rights()',
      _table || '_reshare_rights', _table);
  END LOOP;

  FOREACH _table IN ARRAY ARRAY['walkthroughs', 'walkthrough_summaries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', _table || '_share_rights', _table);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OF share_token ON public.%I
         FOR EACH ROW WHEN (NEW.share_token IS NOT NULL
                            AND NEW.share_token IS DISTINCT FROM OLD.share_token)
         EXECUTE FUNCTION public.enforce_share_rights()',
      _table || '_share_rights', _table);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- === VERIFY =================================================================
-- Expect one row per person, each with their permissions:
-- SELECT role, position_id, public.member_permissions(user_id) FROM public.team_members;
