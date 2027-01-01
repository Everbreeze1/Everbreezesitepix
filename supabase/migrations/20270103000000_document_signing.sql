-- Send for signature: a document goes to one or more people who sign in order.
--
-- Aj, 2027-01-01: share documents and have a signature sequence, starting with
-- change orders and completion sign-offs, then contracts.
--
-- WHAT IS KEPT
--   document_signings        one send: the exact document that was sent, the
--                            copy being filled in, and the finished PDF.
--   document_signers         who signs, in what order, and when they did.
--   document_signing_events  what happened and when, added to and never edited.
--
-- LOCKING. While a document is out for signature, and after it is signed, its
-- words cannot be changed by anybody signed in, on the website or in the phone
-- app. The rule is here, not in the screens, so no screen can miss it. Moving
-- it to another folder still works. Cancelling the send unlocks it.
--
-- Written and read by the API with the service role only. RLS is on with no
-- policies, so a browser can neither read these tables nor add to them.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). Until it has run, nothing else changes.

SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.document_signings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  -- The record of a signature outlives the page it was made from.
  page_id uuid REFERENCES public.project_pages(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'out'
    CHECK (status IN ('out', 'completed', 'declined', 'cancelled')),
  title text NOT NULL,
  message text,
  -- As sent. Never changed afterwards; sha256 is taken over these three.
  sent_html text NOT NULL,
  header_html text,
  footer_html text,
  sent_sha256 text NOT NULL,
  -- The same document with each signer's answers added as they sign.
  current_html text NOT NULL,
  pdf_path text,
  pdf_sha256 text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  closed_at timestamptz
);

-- One live send per document.
CREATE UNIQUE INDEX IF NOT EXISTS document_signings_one_open
  ON public.document_signings(page_id) WHERE status = 'out';
CREATE INDEX IF NOT EXISTS document_signings_page_idx
  ON public.document_signings(page_id, created_at DESC);
CREATE INDEX IF NOT EXISTS document_signings_project_idx
  ON public.document_signings(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.document_signers (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  signing_id uuid NOT NULL REFERENCES public.document_signings(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 10),
  -- Whose fields these are, as the document says: "Customer", "Technician".
  role text NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  -- For text messages, once those are set up.
  phone text,
  -- The private link. Works only when it is this person's turn, or after.
  token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'sent', 'viewed', 'signed', 'declined')),
  sent_at timestamptz,
  viewed_at timestamptz,
  reminded_at timestamptz,
  signed_at timestamptz,
  consent_text text,
  ip text,
  user_agent text,
  decline_reason text,
  UNIQUE (signing_id, position)
);

CREATE TABLE IF NOT EXISTS public.document_signing_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  signing_id uuid NOT NULL REFERENCES public.document_signings(id) ON DELETE CASCADE,
  signer_id uuid REFERENCES public.document_signers(id) ON DELETE SET NULL,
  event text NOT NULL,
  detail text,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_signing_events_idx
  ON public.document_signing_events(signing_id, id);

ALTER TABLE public.document_signings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_signers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_signing_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_signings, public.document_signers,
  public.document_signing_events FROM anon, authenticated;
GRANT ALL ON public.document_signings, public.document_signers,
  public.document_signing_events TO service_role;

CREATE OR REPLACE FUNCTION public.keep_signed_page()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _status text;
BEGIN
  -- The API itself, adding the signatures, has no signed-in user.
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;

  SELECT s.status INTO _status
    FROM public.document_signings s
   WHERE s.page_id = OLD.id AND s.status IN ('out', 'completed')
   LIMIT 1;

  IF _status = 'out' THEN
    RAISE EXCEPTION 'This document is out for signature, so it cannot be changed. Cancel the request first.';
  ELSIF _status = 'completed' THEN
    RAISE EXCEPTION 'This document is signed, so it cannot be changed. Make a copy to edit it.';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.keep_signed_page() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS keep_signed_page ON public.project_pages;
CREATE TRIGGER keep_signed_page
  BEFORE UPDATE ON public.project_pages
  FOR EACH ROW
  WHEN (
    OLD.title IS DISTINCT FROM NEW.title
    OR OLD.content_html IS DISTINCT FROM NEW.content_html
    OR OLD.header_html IS DISTINCT FROM NEW.header_html
    OR OLD.footer_html IS DISTINCT FROM NEW.footer_html
  )
  EXECUTE FUNCTION public.keep_signed_page();

-- One person's signature, all of it or none of it. Returns false when it is not
-- their turn, or they have already signed, so two taps cannot sign twice.
CREATE OR REPLACE FUNCTION public.record_document_signature(
  _signer uuid, _before_sha256 text, _html text, _name text, _consent text, _ip text, _user_agent text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  _signing uuid;
BEGIN
  SELECT signing_id INTO _signing FROM public.document_signers WHERE id = _signer;

  PERFORM 1 FROM public.document_signings
    WHERE id = _signing AND status = 'out'
      AND encode(sha256(convert_to(current_html, 'UTF8')), 'hex') = _before_sha256
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.document_signers
     SET status = 'signed', signed_at = now(), name = _name,
         consent_text = _consent, ip = _ip, user_agent = _user_agent
   WHERE id = _signer AND status IN ('sent', 'viewed');
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.document_signings SET current_html = _html WHERE id = _signing;
  INSERT INTO public.document_signing_events (signing_id, signer_id, event, detail, ip, user_agent)
  VALUES (_signing, _signer, 'signed', _name, _ip, _user_agent);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.record_document_signature(uuid, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_document_signature(uuid, text, text, text, text, text, text)
  TO service_role;
