-- Remember who marked each task done.
--
-- Aj, 2027-01-01: the history on the phone app's Tasks tab should say who
-- finished a task. Checklists already keep this; tasks only kept when.
--
-- The database fills the column in and ignores whatever the website or the app
-- sends for it. Tasks that are already done stay blank: nothing recorded who
-- finished them.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app and website work before and after.

SET lock_timeout = '5s';

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.tasks.completed_by IS
  'Who marked this task done. Set by tasks_zz_record_completer; NULL while open, and for tasks finished before it existed.';

CREATE OR REPLACE FUNCTION public.record_task_completer() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _item record;
BEGIN
  IF NEW.status IS DISTINCT FROM 'done' THEN
    NEW.completed_by := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'done' THEN
    -- Still done. Clearing it is let through: that is what deleting the
    -- person's login does (ON DELETE SET NULL).
    IF NEW.completed_by IS NOT NULL THEN
      NEW.completed_by := OLD.completed_by;
    END IF;
    RETURN NEW;
  END IF;

  -- Finished by its last photo being ticked: whoever ticked it. The rollup
  -- stamps the task with that photo's own time, which is how this tells. It
  -- also covers a photo being purged, which reopens a finished task and closes
  -- it again on behalf of whoever emptied the trash.
  SELECT i.completed_by, i.completed_at INTO _item
    FROM public.task_photo_items i
   WHERE i.task_id = NEW.id
     AND i.status = 'done'
     AND i.photo_id = ANY(NEW.photo_ids)
   ORDER BY i.completed_at DESC NULLS LAST
   LIMIT 1;

  IF FOUND AND _item.completed_at = NEW.completed_at THEN
    NEW.completed_by := _item.completed_by;
  ELSE
    NEW.completed_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_task_completer() FROM PUBLIC, anon, authenticated;

-- "zz" so it runs after the other BEFORE triggers, which can change the status.
DROP TRIGGER IF EXISTS tasks_zz_record_completer ON public.tasks;
CREATE TRIGGER tasks_zz_record_completer
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.record_task_completer();

NOTIFY pgrst, 'reload schema';
