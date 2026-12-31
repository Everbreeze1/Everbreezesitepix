-- Let a phone move from one account to another and keep getting alerts.
--
-- `registerPushToken` in the app upserts on `token`. When the row still belongs
-- to the last person signed in on that phone, Postgres also applies the SELECT
-- policy to it (ON CONFLICT reads the existing row), and that policy only shows
-- a person their own rows. The claim was refused, so the new person got no
-- alerts and the old one kept getting theirs on a phone they no longer hold.
--
-- Widening the SELECT policy would let anyone list everyone's devices, so the
-- claim is a function instead. It can only ever point a token at the caller.
--
-- Idempotent, safe to re-run. Apply via the Everlumen Supabase SQL editor
-- (project ulmgvtuqjlzzadlwtiog). The app works before and after.

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.claim_push_token(
  p_token text,
  p_platform text,
  p_device_name text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_push_tokens AS d
    (user_id, token, platform, device_name, last_seen_at)
  VALUES (auth.uid(), p_token, p_platform, p_device_name, now())
  ON CONFLICT (token) DO UPDATE SET
    user_id = excluded.user_id,
    platform = excluded.platform,
    device_name = excluded.device_name,
    last_seen_at = excluded.last_seen_at;
END $$;

REVOKE ALL ON FUNCTION public.claim_push_token(text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_push_token(text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
