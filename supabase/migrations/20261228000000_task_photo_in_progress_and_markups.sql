-- Task photos: an "in progress" state for each photo, and a link from a
-- marked-up copy back to the photo it was drawn on.
--
-- * `task_photo_items.status` gains `in_progress`. A photo on a task could only
--   be outstanding or done, so the first tap on it closed it. A crew can now
--   say "started" first. The task reads in progress as soon as one photo is.
-- * `photos.annotated_from` is the original a marked-up copy was made from.
--   Annotating saves a new photo and keeps the original, so without the link
--   the drawing never showed on the task the photo belongs to. The copy is not
--   added to `tasks.photo_ids`: it is a view of the same work, not one more
--   thing to finish.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog) BEFORE the app build that uses it goes out.

SET lock_timeout = '5s';

-- Taken up front and in the order 20260906000000 uses, so this cannot deadlock
-- against a live request. If it fails with 55P03 nothing was applied: run it
-- again.
LOCK TABLE public.tasks IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.photos IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.task_photo_items IN ACCESS EXCLUSIVE MODE;

-- 1) The middle state.
ALTER TABLE public.task_photo_items
  DROP CONSTRAINT IF EXISTS task_photo_items_status_check;
ALTER TABLE public.task_photo_items
  ADD CONSTRAINT task_photo_items_status_check
  CHECK (status IN ('open', 'in_progress', 'done'));

-- 2) The rollup. Same as 20260906000000 except that a started photo makes the
--    task in progress. `taskStatusFromPhotos` in
--    packages/shared/src/task-photo-items.ts mirrors this: change both.
CREATE OR REPLACE FUNCTION public.task_photo_rollup_status(
  _task_id uuid,
  _photo_ids uuid[],
  _current text
) RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _total   int;
  _done    int;
  _started int;
BEGIN
  SELECT count(DISTINCT m.photo_id) INTO _total
    FROM unnest(COALESCE(_photo_ids, '{}'::uuid[])) AS m(photo_id);

  IF _total = 0 THEN
    RETURN _current;
  END IF;

  SELECT count(*) FILTER (WHERE i.status = 'done'),
         count(*) FILTER (WHERE i.status = 'in_progress')
    INTO _done, _started
    FROM public.task_photo_items i
   WHERE i.task_id = _task_id
     AND i.photo_id = ANY(_photo_ids);

  IF _done >= _total THEN
    RETURN 'done';
  ELSIF _done > 0 OR _started > 0 THEN
    RETURN 'in_progress';
  ELSIF _current = 'done' THEN
    RETURN 'open';
  END IF;

  RETURN _current;
END;
$$;

-- Still callable by the triggers only. See section 8 of 20260906000000.
REVOKE ALL ON FUNCTION public.task_photo_rollup_status(uuid, uuid[], text)
  FROM anon, authenticated, PUBLIC;

-- 3) Which photo a marked-up copy was drawn on.
ALTER TABLE public.photos
  ADD COLUMN IF NOT EXISTS annotated_from uuid REFERENCES public.photos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.photos.annotated_from IS
  'The original photo this marked-up copy was made from. Null for every ordinary photo.';

CREATE INDEX IF NOT EXISTS photos_annotated_from_idx
  ON public.photos(annotated_from) WHERE annotated_from IS NOT NULL;

NOTIFY pgrst, 'reload schema';
