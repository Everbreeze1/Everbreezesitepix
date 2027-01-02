import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

/*
 * Admin is for Everlumen staff only.
 *
 * Aj, 2027-01-02: "make sure the users added under a main account have no
 * access to admin", and the refusal "shouldnt talk about supabase".
 *
 * Every admin service is called for real as somebody who is not on the staff
 * list, so a new one added without its gate fails here by name.
 */

const db = vi.hoisted(() => ({ tables: [] as string[] }));
vi.mock("../apps/api/src/lib/supabase", () => {
  const from = (table: string) => {
    db.tables.push(table);
    const query: Record<string, unknown> = {
      maybeSingle: async () => ({ data: null, error: null }),
    };
    query.select = () => query;
    query.eq = () => query;
    return query;
  };
  return { getSupabaseAdmin: () => ({ from }), requireEverlumenSupabaseUrl: () => "" };
});

import { checkIsPlatformAdminService } from "../apps/api/src/domains/admin/service";
import { dropPreviousAccountData } from "../apps/web/src/lib/account-switch";

const ROOT = resolve(__dirname, "..");
const ADMIN_DIR = join(ROOT, "apps/api/src/domains/admin");
const crew = { userId: "crew-member", supabase: {}, claims: {} } as never;

const services: Array<[string, (ctx: never, data: never) => Promise<unknown>]> = [];
for (const file of readdirSync(ADMIN_DIR).filter((f) => f.endsWith(".ts"))) {
  const mod = (await import(join(ADMIN_DIR, file))) as Record<string, unknown>;
  for (const [name, value] of Object.entries(mod)) {
    if (!name.endsWith("Service") || name === "checkIsPlatformAdminService") continue;
    services.push([name, value as (ctx: never, data: never) => Promise<unknown>]);
  }
}

beforeEach(() => {
  db.tables = [];
});

describe("somebody who is not staff", () => {
  it("is told no, which is what a 200 from the check means", async () => {
    expect(await checkIsPlatformAdminService(crew)).toEqual({ isAdmin: false, role: null });
  });

  it("covers every admin operation", () => {
    expect(services.length).toBeGreaterThan(25);
  });

  it.each(services)("%s refuses them before reading anything", async (_name, service) => {
    await expect(service(crew, {} as never)).rejects.toMatchObject({
      status: 403,
      message: "You don't have access to this.",
    });
    expect(db.tables).toEqual(["platform_admins"]);
  });
});

describe("what a customer is shown never names our internals", () => {
  it.each([
    "apps/web/src/features/admin/pages/AdminLayout.tsx",
    "apps/web/src/components/PendingMigrationState.tsx",
    "apps/web/src/features/projects/components/ProjectTasks.tsx",
    "apps/web/src/features/settings/pages/SettingsPage.tsx",
    "apps/web/src/features/settings/components/WalkthroughTemplatesManager.tsx",
    "apps/mobile/src/api/profile.ts",
  ])("%s", (file) => {
    // Comments may say it; the words on the screen may not.
    const src = readFileSync(join(ROOT, file), "utf8")
      .replace(/(?<![\w"'])\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(
      /Supabase project|supabase db push|SQL editor|Run migration|latest (SQL|database) /,
    );
  });
});

describe("signing in as somebody else on the same browser", () => {
  const staffCache = () => {
    const client = new QueryClient();
    client.setQueryData(["admin", "check"], { isAdmin: true, role: "superadmin" });
    return client;
  };
  const cached = (client: QueryClient) => client.getQueryData(["admin", "check"]);

  it("forgets the last account on sign-out and on a direct switch", () => {
    for (const next of [null, "crew-member"]) {
      const client = staffCache();
      dropPreviousAccountData(client, "staff", next);
      expect(cached(client)).toBeUndefined();
    }
  });

  it("keeps the cache for the same person", () => {
    const client = staffCache();
    dropPreviousAccountData(client, "staff", "staff");
    dropPreviousAccountData(client, null, "staff");
    expect(cached(client)).toBeDefined();
  });
});
