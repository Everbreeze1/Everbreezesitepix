-- Mark the annotated copies that cover something up.
--
-- Aj, 2027-01-01: filling a circle or rectangle hides part of a photo, but
-- annotating keeps the original, and the project's customer link listed both.
-- A copy with `covers_original` set takes the original's place on that link.
-- The team still sees every version inside the project.
--
-- Nothing already saved is marked: filled shapes did not exist before this.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app and website work before and after;
-- originals are only kept off the link for copies saved after it has run.

SET lock_timeout = '5s';

-- Normally already there, from 20261228000000.
ALTER TABLE public.photos
  ADD COLUMN IF NOT EXISTS annotated_from uuid REFERENCES public.photos(id) ON DELETE SET NULL;

ALTER TABLE public.photos
  ADD COLUMN IF NOT EXISTS covers_original boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.photos.covers_original IS
  'This annotated copy hides part of the photo in annotated_from, so the project share link shows it instead of the original.';

NOTIFY pgrst, 'reload schema';
