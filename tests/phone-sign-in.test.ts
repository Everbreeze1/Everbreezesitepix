import { describe, expect, it, vi } from "vitest";
import {
  cleanPhoneCode,
  confirmAddPhoneCode,
  formatPhone,
  normalizePhone,
  phoneAuthErrorMessage,
  phoneSignInReady,
  removePhone,
  sendSignInCode,
} from "../packages/shared/src/phone-sign-in";

function client(verifiedUserId = "me") {
  const ok = { error: null };
  return {
    rpc: vi.fn().mockResolvedValue(ok),
    auth: {
      signInWithOtp: vi.fn().mockResolvedValue(ok),
      updateUser: vi.fn().mockResolvedValue(ok),
      verifyOtp: vi.fn().mockResolvedValue({ data: { user: { id: verifiedUserId } }, error: null }),
      refreshSession: vi.fn().mockResolvedValue(ok),
      signOut: vi.fn().mockResolvedValue(ok),
    },
  };
}

describe("phone numbers", () => {
  it("accepts the ways people write a US or Canadian number", () => {
    for (const typed of ["(415) 555-2671", "415.555.2671", "+1 415 555 2671", "14155552671"]) {
      expect(normalizePhone(typed), typed).toBe("+14155552671");
    }
  });

  it("accepts an Australian mobile, written at home or from abroad", () => {
    for (const typed of ["0412 345 678", "+61 412 345 678", "61412345678", "+61 (0)412 345 678"]) {
      expect(normalizePhone(typed), typed).toBe("+61412345678");
    }
    expect(formatPhone("61412345678")).toBe("0412 345 678");
  });

  it("refuses an Australian landline or a short mobile", () => {
    for (const typed of ["02 9374 4000", "+61 2 9374 4000", "0412 345 67", "+0412 345 678"]) {
      expect(normalizePhone(typed), typed).toBeNull();
    }
  });

  it("refuses short, impossible and overseas numbers", () => {
    for (const typed of ["", "555-2671", "115 555 2671", "415 155 2671", "+44 20 7946 0958"]) {
      expect(normalizePhone(typed), typed).toBeNull();
    }
  });

  it("shows the stored form, which has no plus sign", () => {
    expect(formatPhone("14155552671")).toBe("(415) 555-2671");
  });

  it("takes a pasted code with a space in it", () => {
    expect(cleanPhoneCode("123 456")).toBe("123456");
  });
});

describe("when phone sign-in is offered", () => {
  it("needs the provider on and codes required", () => {
    expect(phoneSignInReady({ external: { phone: true }, phone_autoconfirm: false })).toBe(true);
    expect(phoneSignInReady({ external: { phone: false }, phone_autoconfirm: false })).toBe(false);
    // Confirmations off would attach a number nobody proved was theirs.
    expect(phoneSignInReady({ external: { phone: true }, phone_autoconfirm: true })).toBe(false);
    expect(phoneSignInReady({ external: { phone: true } })).toBe(false);
  });
});

describe("the steps", () => {
  it("never makes an account from a phone number alone", async () => {
    const c = client();
    await sendSignInCode(c, "+14155552671");
    expect(c.auth.signInWithOtp).toHaveBeenCalledWith({
      phone: "+14155552671",
      options: { shouldCreateUser: false },
    });
  });

  it("adds a number to the person who is signed in", async () => {
    const c = client("me");
    expect(await confirmAddPhoneCode(c, "me", "+14155552671", "123456")).toEqual({ error: null });
    expect(c.auth.signOut).not.toHaveBeenCalled();
  });

  it("signs out rather than leave somebody in another person's account", async () => {
    const c = client("somebody-else");
    const { error } = await confirmAddPhoneCode(c, "me", "+14155552671", "123456");
    expect(error).toBeTruthy();
    expect(c.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("removes a number and refreshes what the session says", async () => {
    const c = client();
    expect(await removePhone(c)).toEqual({ error: null });
    expect(c.rpc).toHaveBeenCalledWith("remove_my_phone");
    expect(c.auth.refreshSession).toHaveBeenCalled();
  });
});

describe("error wording", () => {
  it("tells somebody with no number on file what to do", () => {
    expect(phoneAuthErrorMessage({ message: "Signups not allowed for otp" })).toMatch(
      /sign in with your email/i,
    );
  });

  it("names a wrong code, a taken number and a wait", () => {
    expect(phoneAuthErrorMessage({ message: "Token has expired or is invalid" })).toMatch(/code/);
    expect(
      phoneAuthErrorMessage({
        message: "A user with this phone number has already been registered",
      }),
    ).toMatch(/another account/);
    expect(
      phoneAuthErrorMessage({
        message: "For security purposes, you can only request this after 42 seconds.",
      }),
    ).toMatch(/wait/);
  });

  it("does not show the texting provider's own error", () => {
    const shown = phoneAuthErrorMessage({
      message:
        "Error sending sms OTP to provider: Authenticate More information: https://twilio.com",
    });
    expect(shown).not.toMatch(/twilio|provider/i);
  });
});
