-- Signature boxes on your own PDFs.
--
-- Aj, 2027-01-02: drop a PDF into a project's documents, place boxes on it for
-- signatures, check boxes, dates and text, and send it to be signed.
--
-- A PDF is a document like any other, so folders, sharing, sending, signing and
-- who may see it all work the way they already do. This adds the one thing that
-- is new: which file it is. The boxes are kept where a document keeps its words.
--
--   project_pages.pdf        the uploaded file and the size of its pages.
--   document_signings.pdf    the same, as it was when it was sent.
--
-- It also adds the file to the lock on a document that is out for signature or
-- signed, so the PDF under the boxes cannot be swapped either.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). Needs 20270103000000_document_signing.sql.
-- Until it has run, the website and the app do not offer PDF boxes, and nothing
-- else changes.

SET lock_timeout = '5s';

ALTER TABLE public.project_pages ADD COLUMN IF NOT EXISTS pdf jsonb;
ALTER TABLE public.document_signings ADD COLUMN IF NOT EXISTS pdf jsonb;

DROP TRIGGER IF EXISTS keep_signed_page ON public.project_pages;
CREATE TRIGGER keep_signed_page
  BEFORE UPDATE ON public.project_pages
  FOR EACH ROW
  WHEN (
    OLD.title IS DISTINCT FROM NEW.title
    OR OLD.content_html IS DISTINCT FROM NEW.content_html
    OR OLD.header_html IS DISTINCT FROM NEW.header_html
    OR OLD.footer_html IS DISTINCT FROM NEW.footer_html
    OR OLD.pdf IS DISTINCT FROM NEW.pdf
  )
  EXECUTE FUNCTION public.keep_signed_page();

NOTIFY pgrst, 'reload schema';
