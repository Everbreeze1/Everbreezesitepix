-- Subfolders on a project's Documents tab.
--
-- `project_document_folders` was flat, so a folder made while standing inside
-- another one landed at the top level. `parent_id` says which folder a folder
-- sits in; NULL is the top level, which is where every existing folder stays.
--
-- Deleting a folder sends its subfolders to the top level, the same thing that
-- already happens to the documents inside it (`folder_id ... ON DELETE SET
-- NULL`). Nothing is ever deleted along with a folder.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The website works before and after: until
-- this runs it simply does not offer subfolders.

SET lock_timeout = '5s';

ALTER TABLE public.project_document_folders
  ADD COLUMN IF NOT EXISTS parent_id uuid
    REFERENCES public.project_document_folders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_project_document_folders_parent
  ON public.project_document_folders(parent_id);

-- A folder may only sit in a folder of the same project, and never inside
-- itself or anything below itself: a loop would be unreachable from the top.
--
-- Fires on `parent_id` only. Combining two projects moves folders by updating
-- `project_id` in one statement, where a parent may still show its old project.
CREATE OR REPLACE FUNCTION public.check_document_folder_parent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.project_document_folders f
     WHERE f.id = NEW.parent_id AND f.project_id = NEW.project_id
  ) THEN
    RAISE EXCEPTION 'That folder is not in this project';
  END IF;

  -- UNION, not UNION ALL, so this ends even if a loop somehow exists.
  IF EXISTS (
    WITH RECURSIVE above AS (
      SELECT f.id, f.parent_id FROM public.project_document_folders f WHERE f.id = NEW.parent_id
      UNION
      SELECT f.id, f.parent_id
        FROM public.project_document_folders f
        JOIN above a ON f.id = a.parent_id
    )
    SELECT 1 FROM above WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'A folder can''t be moved inside itself';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_document_folder_parent ON public.project_document_folders;
CREATE TRIGGER trg_check_document_folder_parent
  BEFORE INSERT OR UPDATE OF parent_id ON public.project_document_folders
  FOR EACH ROW EXECUTE FUNCTION public.check_document_folder_parent();

-- Tell PostgREST about the new column straight away.
NOTIFY pgrst, 'reload schema';
