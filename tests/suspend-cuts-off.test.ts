import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Aj, 2027-01-02, after suspending a former developer who was a superadmin:
 * "i wonder if that is effective?" It stopped new sign-ins only. A session
 * already open kept working, admin console included, until its token expired.
 */

const STAFF = "00000000-0000-4000-8000-000000000001";
const LEAVER = "00000000-0000-4000-8000-000000000002";
const HELPER = "00000000-0000-4000-8000-000000000003";
const CREW = "00000000-0000-4000-8000-000000000004";

const state = vi.hoisted(() => ({
  admins: new Map<string, string>(),
  banned: new Map<string, string>(),
  authDown: false,
  lookups: 0,
  signedInAs: "",
}));

vi.mock("@supabase/supabase-js", () => {
  const from = (table: string) => ({
    select: () => ({
      eq: (_c: string, id: string) => ({
        maybeSingle: async () => ({
          data:
            table === "platform_admins" && state.admins.has(id)
              ? { user_id: id, role: state.admins.get(id) }
              : null,
          error: null,
        }),
      }),
    }),
    delete: () => ({
      eq: async (_c: string, id: string) => {
        state.admins.delete(id);
        return { error: null };
      },
    }),
    insert: async () => ({ error: null }),
  });
  const auth = {
    getClaims: async () => ({ data: { claims: { sub: state.signedInAs } }, error: null }),
    admin: {
      getUserById: async (id: string) => {
        state.lookups += 1;
        if (state.authDown) return { data: { user: null }, error: { message: "down" } };
        return {
          data: { user: { id, email: "a@b.co", banned_until: state.banned.get(id) } },
          error: null,
        };
      },
      updateUserById: async (id: string, patch: { ban_duration: string }) => {
        if (patch.ban_duration === "none") state.banned.delete(id);
        else state.banned.set(id, "2126-01-01T00:00:00Z");
        return { error: null };
      },
    },
  };
  return { createClient: () => ({ from, auth }) };
});

import { runUserSupportActionService } from "../apps/api/src/domains/admin/user-detail";
import { runBulkUserActionService } from "../apps/api/src/domains/admin/user-directory";
import { forgetSuspensionCheck } from "../apps/api/src/lib/suspension";
import { requireAuthedContext } from "../apps/api/src/lib/user-context";

const requestAs = (id: string) => {
  state.signedInAs = id;
  return requireAuthedContext(
    new Request("https://api.test/v1/rpc", { headers: { authorization: "Bearer t" } }),
  );
};
const act = (actor: string, userId: string, action: "suspend" | "reinstate") =>
  runUserSupportActionService({ userId: actor } as never, { userId, action, reason: "left us" });

beforeEach(() => {
  process.env.EVERLUMEN_SUPABASE_URL = "https://db.test";
  process.env.EVERLUMEN_SUPABASE_PUBLISHABLE_KEY = "pk";
  process.env.EVERLUMEN_SUPABASE_SERVICE_ROLE_KEY = "sk";
  state.admins = new Map([
    [STAFF, "superadmin"],
    [LEAVER, "superadmin"],
    [HELPER, "support"],
  ]);
  state.banned.clear();
  state.authDown = false;
  state.lookups = 0;
  for (const id of [STAFF, LEAVER, HELPER, CREW]) forgetSuspensionCheck(id);
});

describe("suspending somebody who is signed in", () => {
  it("refuses their very next request", async () => {
    await expect(requestAs(LEAVER)).resolves.toMatchObject({ userId: LEAVER });
    await act(STAFF, LEAVER, "suspend");
    await expect(requestAs(LEAVER)).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining("suspended"),
    });
  });

  it("takes them off the staff list, and reinstating does not put them back", async () => {
    const res = await act(STAFF, LEAVER, "suspend");
    expect(res.message).toContain("admin access is removed");
    await act(STAFF, LEAVER, "reinstate");
    await expect(requestAs(LEAVER)).resolves.toMatchObject({ userId: LEAVER });
    expect(state.admins.has(LEAVER)).toBe(false);
  });

  it("does the same from the bulk action", async () => {
    const res = await runBulkUserActionService({ userId: STAFF } as never, {
      userIds: [LEAVER, CREW, STAFF],
      action: "suspend",
      reason: "left us",
    });
    expect(res.succeeded).toBe(2);
    expect(res.failed).toEqual([{ userId: STAFF, reason: "You can't suspend your own account." }]);
    expect([...state.admins.keys()]).toEqual([STAFF, HELPER]);
  });
});

describe("who may suspend whom", () => {
  it("does not let a support admin suspend a superadmin", async () => {
    await expect(act(HELPER, STAFF, "suspend")).rejects.toMatchObject({ status: 403 });
    expect(state.banned.has(STAFF)).toBe(false);
    expect(state.admins.has(STAFF)).toBe(true);
  });

  it("still lets a support admin suspend a customer", async () => {
    await act(HELPER, CREW, "suspend");
    await expect(requestAs(CREW)).rejects.toMatchObject({ status: 403 });
  });

  it("does not let anybody suspend themselves", async () => {
    await expect(act(STAFF, STAFF, "suspend")).rejects.toThrow(/your own account/);
  });
});

describe("everybody else", () => {
  it("is looked up once for a burst of requests", async () => {
    for (let i = 0; i < 5; i++) await requestAs(CREW);
    expect(state.lookups).toBe(1);
  });

  it("is not locked out when the check itself fails, and is asked again", async () => {
    state.authDown = true;
    await expect(requestAs(CREW)).resolves.toMatchObject({ userId: CREW });
    state.authDown = false;
    state.banned.set(CREW, "2126-01-01T00:00:00Z");
    await expect(requestAs(CREW)).rejects.toMatchObject({ status: 403 });
  });
});
