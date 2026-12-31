import { supabase } from "@/lib/supabase";

/**
 * Registering this phone to receive push.
 *
 * Straight at `device_push_tokens` under RLS rather than through `/v1/rpc`,
 * because the policies are the whole of the rule: a person may register, claim
 * and unregister a token, and may see their own. Sending is the part that needs
 * the service role, and no client does it.
 *
 * See `supabase/migrations/20261004000000_device_push_tokens.sql`. The unique
 * index is on `token` alone, not on `(user_id, token)`, which is what makes a
 * phone handed from one employee to another move rather than duplicate.
 */

export type DeviceToken = {
  id: string;
  token: string;
  platform: string;
  device_name: string | null;
  last_seen_at: string;
  created_at: string;
};

/**
 * Register, or re-register, this device.
 *
 * Expo hands back the same token across launches, so this has to update as well
 * as insert, and it has to move the row when somebody else signs in on this
 * phone. Moving it is `claim_push_token`: a plain upsert is refused by RLS while
 * the row still belongs to the last person.
 *
 * The upsert stays as the fallback for a database without the function yet. It
 * covers everyone except that handed-over phone.
 */
export async function registerPushToken(args: {
  userId: string;
  token: string;
  platform: "ios" | "android";
  deviceName: string | null;
}): Promise<void> {
  const claimed = await (supabase as any).rpc("claim_push_token", {
    p_token: args.token,
    p_platform: args.platform,
    p_device_name: args.deviceName,
  });
  if (!claimed.error) return;
  // PGRST202: the API layer knows no such function.
  if (claimed.error.code !== "PGRST202") throw new Error(claimed.error.message);

  const { error } = await (supabase as any).from("device_push_tokens").upsert(
    {
      user_id: args.userId,
      token: args.token,
      platform: args.platform,
      device_name: args.deviceName,
      // Touched every launch, which is what the 90-day sweep reads. A token
      // nothing refreshes belongs to an app that was uninstalled.
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "token" },
  );
  if (error) throw new Error(error.message);
}

/** Stop this device receiving. Used by sign-out and by the Account row. */
export async function unregisterPushToken(token: string): Promise<void> {
  const { error } = await (supabase as any).from("device_push_tokens").delete().eq("token", token);
  if (error) throw new Error(error.message);
}

/** Every phone this person is signed in on. */
export async function listMyDevices(): Promise<DeviceToken[]> {
  const { data, error } = await (supabase as any)
    .from("device_push_tokens")
    .select("id, token, platform, device_name, last_seen_at, created_at")
    .order("last_seen_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as DeviceToken[];
}
