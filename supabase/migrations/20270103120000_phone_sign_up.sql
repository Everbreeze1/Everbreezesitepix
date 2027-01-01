-- Sign up with a phone number: the database half.
--
-- Aj, 2027-01-01: "allow sign in and sign up using phone numbers also". An
-- account can now start from a phone number. The app asks for a name and email as the
-- second step and lets nobody further in until it is confirmed, because
-- invites, task emails and signing emails all go to it.
--
-- 1. Lifts the rule from 20270102180000 that refused phone-only accounts.
-- 2. Copies the name and email onto the profile once the email is confirmed. `handle_new_user`
--    runs before there is either.
-- 3. Lets an account that never got as far as an email be thrown away, so its
--    number is not stuck: by its owner, or when the number was never confirmed
--    and somebody is adding it to a real account.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog) after 20270102180000_phone_sign_in.sql.

SET lock_timeout = '5s';

DROP TRIGGER IF EXISTS refuse_phone_only_account ON auth.users;
DROP FUNCTION IF EXISTS public.refuse_phone_only_account();

CREATE OR REPLACE FUNCTION public.fill_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles
     SET email = NEW.email,
         full_name = coalesce(nullif(full_name, ''), NEW.raw_user_meta_data ->> 'full_name')
   WHERE id = NEW.id
     AND coalesce(email, '') = '';
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS fill_profile_email ON auth.users;
CREATE TRIGGER fill_profile_email
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (coalesce(OLD.email, '') = '' AND coalesce(NEW.email, '') <> '')
  EXECUTE FUNCTION public.fill_profile_email();

-- The signed-in person's own account, and only while it has no email.
CREATE OR REPLACE FUNCTION public.discard_my_unfinished_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  DELETE FROM auth.users
   WHERE id = auth.uid()
     AND coalesce(email, '') = '';
END $$;

-- A sign-up whose code was never entered proves nothing about who owns the
-- number, so it must not stop the owner adding it to their account.
CREATE OR REPLACE FUNCTION public.release_unconfirmed_phone(p_phone text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  DELETE FROM auth.users
   WHERE phone = regexp_replace(p_phone, '\D', '', 'g')
     AND phone <> ''
     AND phone_confirmed_at IS NULL
     AND coalesce(email, '') = '';
END $$;

REVOKE ALL ON FUNCTION public.fill_profile_email() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.discard_my_unfinished_account() FROM public, anon;
REVOKE ALL ON FUNCTION public.release_unconfirmed_phone(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.discard_my_unfinished_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_unconfirmed_phone(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
