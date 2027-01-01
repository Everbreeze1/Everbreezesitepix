import { useEffect, useState } from "react";
import { phoneSignInReady, type PhoneAuthSettings } from "@everlumen/shared";
import {
  EVERLUMEN_SUPABASE_URL,
  EVERLUMEN_SUPABASE_PUBLISHABLE_KEY,
} from "@/integrations/everlumen/client";

/**
 * Which social sign-in providers this Supabase project actually has enabled.
 *
 * Signup and login both rendered "Continue with Google" and "Continue with
 * Apple" unconditionally, but neither provider was enabled on the project, so
 * clicking either returned
 *
 *   {"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}
 *
 * Two of the three ways onto the product were dead ends, and they were the most
 * visually prominent ones. Hard-coding them out would only move the problem:
 * the buttons would then stay hidden after the providers were configured.
 *
 * `/auth/v1/settings` is a public endpoint that reports exactly what is turned
 * on, so the UI can follow the project's real configuration - buttons vanish
 * while a provider is off and come back the moment it is enabled, with no
 * deploy.
 *
 * Fails closed: if the request errors, nothing social is offered and email
 * signup - which always works - is the only path shown.
 */
export type SocialProvider = "google" | "apple";

/** Everything remembered between pages: the social buttons, and phone codes. */
type SignInMethod = SocialProvider | "phone";

const CACHE_KEY = "everlumen:authProviders";

export function useAuthProviders() {
  // Seed from sessionStorage so the buttons don't flash in and out on every
  // navigation between /login and /signup.
  const [enabled, setEnabled] = useState<SignInMethod[] | null>(() => {
    if (typeof sessionStorage === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      return raw ? (JSON.parse(raw) as SignInMethod[]) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let cancelled = false;
    if (!EVERLUMEN_SUPABASE_URL || !EVERLUMEN_SUPABASE_PUBLISHABLE_KEY) {
      setEnabled([]);
      return;
    }
    (async () => {
      try {
        const res = await fetch(`${EVERLUMEN_SUPABASE_URL}/auth/v1/settings`, {
          headers: { apikey: EVERLUMEN_SUPABASE_PUBLISHABLE_KEY },
        });
        if (!res.ok) throw new Error(`settings ${res.status}`);
        const json = (await res.json()) as PhoneAuthSettings;
        const ext = json.external ?? {};
        const list: SignInMethod[] = (["google", "apple"] as const).filter((p) => ext[p] === true);
        if (phoneSignInReady(json)) list.push("phone");
        if (cancelled) return;
        setEnabled(list);
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify(list));
        } catch {
          /* private mode - the fetch above still works, just uncached */
        }
      } catch {
        // Fail closed rather than offering a button that 400s.
        if (!cancelled) setEnabled((prev) => prev ?? []);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    has: (p: SocialProvider) => !!enabled?.includes(p),
    any: !!enabled?.some((method) => method !== "phone"),
    /** Signing in with a texted code is switched on for this project. */
    phone: !!enabled?.includes("phone"),
  };
}
