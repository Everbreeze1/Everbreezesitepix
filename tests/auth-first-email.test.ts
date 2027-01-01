import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn(async (_m: Record<string, string>) => ({ id: "1" })));
vi.mock("../apps/api/src/lib/send-email", async (original) => ({
  ...(await original<object>()),
  sendEmail,
}));

import { handleAuthSendEmail } from "../apps/api/src/domains/email/auth-send";

/*
 * Somebody who signed up with a phone number has no email until the first one
 * is confirmed. Supabase reports that as an email change with no old address.
 */
const hook = (user: object, emailData: object) =>
  handleAuthSendEmail(
    new Request("https://api.test/v1/auth/send-email", {
      method: "POST",
      headers: { authorization: "Bearer s3cret" },
      body: JSON.stringify({ user, email_data: emailData }),
    }),
  );

describe("the first email on a phone sign-up", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_EMAIL_HOOK_SECRET", "s3cret");
    sendEmail.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    { token_hash: "", token_hash_new: "TOK" },
    { token_hash: "TOK", token_hash_new: "" },
  ])("sends one sign-up email to the new address: %o", async (tokens) => {
    const res = await hook(
      { email: "", new_email: "sam@example.com" },
      { ...tokens, email_action_type: "email_change" },
    );
    expect(res.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe("sam@example.com");
    expect(sent.html).toContain("token_hash=TOK");
    expect(sent.html).toContain("type=email_change");
    expect(sent.html).toContain("Thanks for signing up");
  });

  it("still writes to both addresses for a real change", async () => {
    await hook(
      { email: "old@example.com", new_email: "new@example.com" },
      { token_hash: "A", token_hash_new: "B", email_action_type: "email_change" },
    );
    expect(sendEmail.mock.calls.map((c) => c[0].to)).toEqual([
      "old@example.com",
      "new@example.com",
    ]);
  });
});
