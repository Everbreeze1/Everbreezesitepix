-- The Portfolio is for owners, admins and managers only.
--
-- Aj, 2027-01-01, signed in as a standard team member: "I can see the portfolio
-- and i can edit it. that shouldnt happen." Any teammate could read all of it,
-- create a project page in it, and edit or publish the pages they created.
--
-- `can(role, "manage_portfolio")` in packages/shared/src/team-permissions.ts is
-- the same rule for the website, the phone app and the API. If one changes,
-- change both. Customers are not affected: the public pages are read by the API
-- with the service role.
--
-- It also lets managers save, which these policies refused until now.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog).

SET lock_timeout = '5s';

BEGIN;

CREATE OR REPLACE FUNCTION public.can_manage_portfolio(_user_id uuid, _team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members m
    WHERE m.user_id = _user_id
      AND m.team_id = _team_id
      AND m.role::text IN ('owner', 'admin', 'manager')
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_portfolio(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_portfolio(uuid, uuid) TO authenticated, service_role;

-- The site -------------------------------------------------------------------
DROP POLICY IF EXISTS "Team members view their portfolio" ON public.portfolios;
DROP POLICY IF EXISTS "Owners and admins manage the portfolio" ON public.portfolios;
DROP POLICY IF EXISTS "Managers run the portfolio" ON public.portfolios;
CREATE POLICY "Managers run the portfolio" ON public.portfolios
  FOR ALL TO authenticated
  USING (public.can_manage_portfolio(auth.uid(), team_id))
  WITH CHECK (public.can_manage_portfolio(auth.uid(), team_id));

-- Its project pages ----------------------------------------------------------
DROP POLICY IF EXISTS "Team members view showcases" ON public.showcases;
DROP POLICY IF EXISTS "Team members create showcases" ON public.showcases;
DROP POLICY IF EXISTS "Creators and admins manage showcases" ON public.showcases;
DROP POLICY IF EXISTS "Creators and admins delete showcases" ON public.showcases;
DROP POLICY IF EXISTS "Managers run showcases" ON public.showcases;
CREATE POLICY "Managers run showcases" ON public.showcases
  FOR ALL TO authenticated
  USING (public.can_manage_portfolio(auth.uid(), team_id))
  WITH CHECK (public.can_manage_portfolio(auth.uid(), team_id));

-- What is on each page -------------------------------------------------------
DROP POLICY IF EXISTS "Team members view showcase sections" ON public.showcase_sections;
DROP POLICY IF EXISTS "Manage sections on your own showcases" ON public.showcase_sections;
DROP POLICY IF EXISTS "Managers run showcase sections" ON public.showcase_sections;
CREATE POLICY "Managers run showcase sections" ON public.showcase_sections
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.showcases s
    WHERE s.id = showcase_sections.showcase_id
      AND public.can_manage_portfolio(auth.uid(), s.team_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.showcases s
    WHERE s.id = showcase_sections.showcase_id
      AND public.can_manage_portfolio(auth.uid(), s.team_id)
  ));

DROP POLICY IF EXISTS "Team members view showcase items" ON public.showcase_items;
DROP POLICY IF EXISTS "Manage items on your own showcases" ON public.showcase_items;
DROP POLICY IF EXISTS "Managers run showcase items" ON public.showcase_items;
CREATE POLICY "Managers run showcase items" ON public.showcase_items
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.showcases s
    WHERE s.id = showcase_items.showcase_id
      AND public.can_manage_portfolio(auth.uid(), s.team_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.showcases s
    WHERE s.id = showcase_items.showcase_id
      AND public.can_manage_portfolio(auth.uid(), s.team_id)
  ));

COMMIT;

-- Should list exactly four rows, each starting with "Managers run".
SELECT tablename, policyname
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('portfolios', 'showcases', 'showcase_sections', 'showcase_items')
ORDER BY tablename, policyname;
