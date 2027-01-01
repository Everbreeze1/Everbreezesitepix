/**
 * Signing in and signing up with a phone number, shared by the website and the
 * phone app.
 *
 * A number can be added to an account in Settings, or start a new one. Either
 * way the account ends up with an email: invitations, task emails and signing
 * emails are all matched by it. Somebody who signs up by phone is asked for one
 * next and goes no further until it is confirmed (see `sendEmailLink`).
 *
 * Supabase Auth sends and checks the codes (through Twilio Verify).
 */

/** Twilio Verify's default, and what the sign-in copy promises. */
export const PHONE_CODE_LENGTH = 6;

/** Supabase refuses a second code to the same person inside this window. */
export const PHONE_RESEND_SECONDS = 60;

/** Shown when `normalizePhone` cannot make a number of what was typed. */
export const PHONE_FORMAT_HELP = "Enter a full US, Canadian or Australian mobile number.";

/**
 * What somebody typed, as the `+1...` or `+61...` form Supabase wants, or null
 * when it is not a complete number from a country we text. The list is short on
 * purpose: texts elsewhere cost more and are what toll-fraud scripts go looking
 * for. Twilio's Verify geo permissions must allow the same countries.
 *
 * No country picker is needed. An Australian mobile written the local way
 * starts 04 or 05, and no US or Canadian area code starts with 0.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");

  // "0412 345 678", "+61 412 345 678" and "+61 (0)412 345 678".
  const australian = /^(?:61)?0([45]\d{8})$|^61([45]\d{8})$/.exec(digits);
  if (australian && !(trimmed.startsWith("+") && digits.startsWith("0"))) {
    return `+61${australian[1] ?? australian[2]}`;
  }

  if (trimmed.startsWith("+") && !digits.startsWith("1")) return null;
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(local) ? `+1${local}` : null;
}

/**
 * "(555) 234-5678", or "0412 345 678" for an Australian number. Supabase
 * stores the number without its plus sign.
 */
export function formatPhone(stored: string | null | undefined): string {
  const e164 = normalizePhone(stored ?? "");
  if (!e164) return stored ?? "";
  if (e164.startsWith("+61")) {
    const m = `0${e164.slice(3)}`;
    return `${m.slice(0, 4)} ${m.slice(4, 7)} ${m.slice(7)}`;
  }
  const d = e164.slice(2);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Digits only, no longer than a code: a pasted "123 456" still works. */
export function cleanPhoneCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, PHONE_CODE_LENGTH);
}

/** The part of Supabase's public `/auth/v1/settings` answer that matters here. */
export type PhoneAuthSettings = {
  external?: Record<string, boolean>;
  phone_autoconfirm?: boolean;
};

/**
 * Whether to offer phone sign-in at all.
 *
 * Off until the provider is switched on in Supabase, so this can ship first.
 * It also stays off while "phone confirmations" is off, because then a number
 * is attached without a code and anybody could claim somebody else's.
 */
export function phoneSignInReady(settings: PhoneAuthSettings): boolean {
  return settings.external?.phone === true && settings.phone_autoconfirm === false;
}

const GENERIC = "We couldn't do that just now. Please try again in a moment.";

const RULES: Array<{ match: RegExp; copy: string }> = [
  {
    match: /signups? not allowed|otp_disabled|saving new user/,
    copy: "No account uses that number yet. Sign up with it, or sign in with your email and add it in Settings.",
  },
  {
    match: /already.*registered|phone_exists/,
    copy: "That number is already used by another account.",
  },
  {
    match: /rate limit|too many|security purposes|over_sms|max.*attempts/,
    copy: "Too many codes just now. Please wait a minute and try again.",
  },
  {
    match: /expired|invalid.*(token|otp|code)|(token|otp|code).*invalid|incorrect/,
    copy: "That code is wrong or has expired. Check it, or ask for a new one.",
  },
  {
    match: /invalid.*phone|phone.*invalid|phone number format|not a valid phone/,
    copy: "That phone number doesn't look right. Please check it and try again.",
  },
  {
    match: /network|failed to fetch/,
    copy: "No connection. Check your signal and try again.",
  },
];

/** Plain words for a phone sign-in failure; provider detail is never shown. */
export function phoneAuthErrorMessage(error: unknown): string {
  const e = (error ?? {}) as { message?: unknown; code?: unknown };
  const raw = `${String(e.code ?? "")} ${String(e.message ?? "")}`.toLowerCase();
  return RULES.find((rule) => rule.match.test(raw))?.copy ?? GENERIC;
}

/** The slice of a Supabase client these steps use. */
export type PhoneAuthClient = {
  auth: {
    signInWithOtp(args: {
      phone: string;
      options: { shouldCreateUser: boolean };
    }): Promise<{ error: unknown }>;
    updateUser(
      args: { phone?: string; email?: string; data?: { full_name: string } },
      options?: { emailRedirectTo?: string },
    ): Promise<{ error: unknown }>;
    verifyOtp(args: {
      phone: string;
      token: string;
      type: "sms" | "phone_change";
    }): Promise<{ data: { user: { id: string } | null }; error: unknown }>;
    refreshSession(): Promise<{ error: unknown }>;
    signOut(args: { scope: "local" }): Promise<{ error: unknown }>;
  };
};

type Result = { error: string | null };

/** These functions are newer than the generated database types. */
function callRpc(client: PhoneAuthClient, name: string, args?: Record<string, string>) {
  const c = client as unknown as {
    rpc(name: string, args?: Record<string, string>): PromiseLike<{ error: unknown }>;
  };
  return c.rpc(name, args);
}

const result = (error: unknown): Result => ({
  error: error ? phoneAuthErrorMessage(error) : null,
});

/** Text a sign-in code to a number already on an account. */
export async function sendSignInCode(client: PhoneAuthClient, phone: string): Promise<Result> {
  const { error } = await client.auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: false },
  });
  return result(error);
}

/**
 * Text a code that starts a new account. A number that already has one is
 * simply signed in, which is what somebody who forgot they had joined wants.
 */
export async function sendSignUpCode(client: PhoneAuthClient, phone: string): Promise<Result> {
  const { error } = await client.auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: true },
  });
  return result(error);
}

/** Second step of a phone sign-up: save the name, and email a link that confirms the address. */
export async function sendEmailLink(
  client: PhoneAuthClient,
  fullName: string,
  email: string,
  emailRedirectTo: string,
): Promise<Result> {
  const { error } = await client.auth.updateUser(
    {
      email: email.trim().toLowerCase(),
      // Blank when the link is sent again on a later visit: keep the saved name.
      ...(fullName.trim() ? { data: { full_name: fullName.trim() } } : {}),
    },
    { emailRedirectTo },
  );
  if (!error) return { error: null };
  const e = error as { message?: unknown; code?: unknown };
  const raw = `${String(e.code ?? "")} ${String(e.message ?? "")}`.toLowerCase();
  if (/already.*registered|email_exists/.test(raw)) {
    return {
      error:
        'That email already has an account. Choose "Use my existing account" below, sign in with it, then add your number in Settings.',
    };
  }
  if (/rate limit|too many|security purposes|over_email/.test(raw)) {
    return { error: "We just sent one. Please wait a minute before asking for another." };
  }
  if (/invalid/.test(raw)) {
    return { error: "That email address doesn't look right. Please check it and try again." };
  }
  return { error: GENERIC };
}

/** Throw away a sign-up that has no email yet, which frees its number. */
export async function discardPhoneSignUp(client: PhoneAuthClient): Promise<Result> {
  const { error } = await callRpc(client, "discard_my_unfinished_account");
  if (error) return result(error);
  await client.auth.signOut({ scope: "local" });
  return { error: null };
}

export async function confirmSignInCode(
  client: PhoneAuthClient,
  phone: string,
  code: string,
): Promise<Result> {
  const { error } = await client.auth.verifyOtp({ phone, token: code, type: "sms" });
  return result(error);
}

/** Text a code to a number the signed-in person wants to add. */
export async function sendAddPhoneCode(client: PhoneAuthClient, phone: string): Promise<Result> {
  // A sign-up that never entered its code must not hold the number. Best
  // effort: if this fails, Supabase still says the number is taken.
  await callRpc(client, "release_unconfirmed_phone", { p_phone: phone }).then(
    () => undefined,
    () => undefined,
  );
  const { error } = await client.auth.updateUser({ phone });
  return result(error);
}

/**
 * Confirm a number being added.
 *
 * Supabase finds the account by the pending number, not by who is signed in,
 * and answers with that account's session. The database clears older claims on
 * the same number (see the phone_sign_in migration); this is the second check,
 * so nobody is ever left signed in as somebody else.
 */
export async function confirmAddPhoneCode(
  client: PhoneAuthClient,
  userId: string,
  phone: string,
  code: string,
): Promise<Result> {
  const { data, error } = await client.auth.verifyOtp({
    phone,
    token: code,
    type: "phone_change",
  });
  if (error) return result(error);
  if (data.user?.id !== userId) {
    await client.auth.signOut({ scope: "local" });
    return { error: "We couldn't add that number. Please sign in again and retry." };
  }
  return { error: null };
}

/** Stop a number from signing in, for a lost phone or one that changed hands. */
export async function removePhone(client: PhoneAuthClient): Promise<Result> {
  const { error } = await callRpc(client, "remove_my_phone");
  if (error) return result(error);
  // The number lives on the session's copy of the user until it is refreshed.
  await client.auth.refreshSession();
  return { error: null };
}
