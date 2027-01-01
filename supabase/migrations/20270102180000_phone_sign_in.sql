-- Phone number sign-in: the database half.
--
-- Supabase Auth keeps the number on auth.users and sends the codes. Three gaps
-- are closed here:
--
-- 1. A number being added is matched by `phone_change` alone, which is not
--    unique. Somebody who typed another person's number and walked away would
--    still be holding a claim on it, and the real owner's correct code could
--    attach it to the wrong account. The newest request now clears older ones.
-- 2. The public sign-in endpoint will create an account from a bare phone
--    number, which the app never does: invites and task emails need an email.
--    Refusing the row also stops the text being sent, so a script cannot run up
--    the texting bill by making accounts.
-- 3. Supabase has no way for a person to take their number off again.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog) BEFORE switching on the Phone provider. It
-- changes nothing for email, Google or Apple sign-in.

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.clear_stale_phone_claims()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE auth.users
     SET phone_change = '', phone_change_token = '', phone_change_sent_at = NULL
   WHERE phone_change = NEW.phone_change
     AND id <> NEW.id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS clear_stale_phone_claims ON auth.users;
CREATE TRIGGER clear_stale_phone_claims
  AFTER UPDATE OF phone_change ON auth.users
  FOR EACH ROW
  WHEN (NEW.phone_change <> '')
  EXECUTE FUNCTION public.clear_stale_phone_claims();

CREATE OR REPLACE FUNCTION public.refuse_phone_only_account()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'An account needs an email address' USING ERRCODE = '23514';
END $$;

DROP TRIGGER IF EXISTS refuse_phone_only_account ON auth.users;
CREATE TRIGGER refuse_phone_only_account
  BEFORE INSERT ON auth.users
  FOR EACH ROW
  WHEN (coalesce(NEW.phone, '') <> '' AND coalesce(NEW.email, '') = '')
  EXECUTE FUNCTION public.refuse_phone_only_account();

CREATE OR REPLACE FUNCTION public.remove_my_phone()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;

  UPDATE auth.users
     SET phone = NULL,
         phone_confirmed_at = NULL,
         phone_change = '',
         phone_change_token = '',
         phone_change_sent_at = NULL,
         updated_at = now()
   WHERE id = auth.uid()
     AND coalesce(email, '') <> '';

  DELETE FROM auth.identities
   WHERE user_id = auth.uid()
     AND provider = 'phone';
END $$;

REVOKE ALL ON FUNCTION public.clear_stale_phone_claims() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.refuse_phone_only_account() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_my_phone() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_my_phone() TO authenticated;

NOTIFY pgrst, 'reload schema';
