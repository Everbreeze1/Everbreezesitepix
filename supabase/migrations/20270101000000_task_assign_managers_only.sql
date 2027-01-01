-- Only owners, admins and managers hand out tasks.
--
-- Aj, 2027-01-01: "protect the jobs they create ... only owners and managers
-- can assign a task." Tasks are written straight from the website and the phone
-- app, and "Teammates update team tasks" lets any teammate change any column,
-- so hiding the picker alone would not stop anybody. This is the rule itself.
--
-- A standard or restricted team member may still:
--   - create a task, for themselves or for nobody
--   - take a task nobody holds, and give back one they took
--   - edit the title, details, priority and due date of a task they created
--   - move any task along, and add photos and comments, as before
--
-- `taskRights()` in packages/shared/src/team-permissions.ts is the same rule for
-- the buttons. If one changes, change both.
--
-- Somebody with no team row is a solo account, and keeps full control. Writes
-- with no signed-in user (the API's service role) are not limited.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app and website work before and after.

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.can_assign_tasks(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.team_members m
    WHERE m.user_id = _user_id
      AND m.role::text NOT IN ('owner', 'admin', 'manager')
  );
$$;

REVOKE ALL ON FUNCTION public.can_assign_tasks(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_assign_tasks(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_task_assigner() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _me uuid := auth.uid();
  _refused constant text := 'Only an owner or manager can assign this task to someone else.';
BEGIN
  IF _me IS NULL OR public.can_assign_tasks(_me) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.assignee_user_id IS NULL THEN
      IF NEW.assignee_email IS NOT NULL THEN
        RAISE EXCEPTION '%', _refused USING ERRCODE = 'check_violation';
      END IF;
      NEW.assigned_by := NULL;
    ELSIF NEW.assignee_user_id = _me THEN
      NEW.assigned_by := _me;
    ELSE
      RAISE EXCEPTION '%', _refused USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- Claiming somebody's task as your own creation would unlock everything below.
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Only an owner or manager can change who created this task.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.assignee_user_id IS NOT DISTINCT FROM OLD.assignee_user_id
     AND (OLD.assignee_user_id IS NOT NULL
          OR NEW.assignee_email IS NOT DISTINCT FROM OLD.assignee_email) THEN
    -- Nobody new. Kept quietly rather than refused: an edit sends the stored
    -- email and assigner back, and both can be stale on the sender's screen.
    -- It also stops a member naming themselves the assigner, which is what
    -- may_complete_assignment reads.
    NEW.assignee_email := OLD.assignee_email;
    NEW.assigned_by := OLD.assigned_by;
  ELSIF OLD.assignee_user_id IS NULL AND OLD.assignee_email IS NULL
        AND NEW.assignee_user_id = _me THEN
    NEW.assigned_by := _me;
  ELSIF OLD.assignee_user_id = _me
        AND NEW.assignee_user_id IS NULL AND NEW.assignee_email IS NULL
        AND (OLD.assigned_by = _me OR (OLD.assigned_by IS NULL AND OLD.created_by = _me)) THEN
    NEW.assigned_by := NULL;
  ELSE
    RAISE EXCEPTION '%', _refused USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.created_by IS DISTINCT FROM _me
     AND (NEW.title, NEW.description, NEW.priority, NEW.due_date, NEW.project_id)
         IS DISTINCT FROM
         (OLD.title, OLD.description, OLD.priority, OLD.due_date, OLD.project_id) THEN
    RAISE EXCEPTION 'Only the person who created it, an owner or a manager can edit this task.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tasks_enforce_assigner ON public.tasks;
CREATE TRIGGER tasks_enforce_assigner
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_task_assigner();
