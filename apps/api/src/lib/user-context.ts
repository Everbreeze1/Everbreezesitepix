import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@everlumen/db";
import {
  bearerToken,
  requireEverlumenSupabasePublishableKey,
  requireEverlumenSupabaseUrl,
} from "./supabase";
import { isSuspended, SUSPENDED_MESSAGE } from "./suspension";

export type AuthedContext = {
  supabase: SupabaseClient<Database>;
  userId: string;
  token?: string;
  claims?: Record<string, unknown>;
};

export type ServiceContext = Pick<AuthedContext, "supabase" | "userId"> & {
  claims?: Record<string, unknown>;
};

export class AuthError extends Error {
  status = 401;
}

export function createAuthedSupabaseClient(token: string): SupabaseClient<Database> {
  return createClient<Database>(
    requireEverlumenSupabaseUrl(),
    requireEverlumenSupabasePublishableKey(),
    {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
}

export async function requireAuthedContext(request: Request): Promise<AuthedContext> {
  const token = bearerToken(request);
  if (!token) throw new AuthError("Unauthorized");

  const supabase = createAuthedSupabaseClient(token);
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw new AuthError("Unauthorized");

  const userId = data.claims.sub as string;
  if (await isSuspended(userId)) {
    throw Object.assign(new AuthError(SUSPENDED_MESSAGE), { status: 403 });
  }

  return {
    supabase,
    userId,
    token,
    claims: data.claims as Record<string, unknown>,
  };
}
