import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pickCompanyDetails, usesOwnCompanyDetails, withCompanyDetails } from "@everlumen/shared";
import { canSeeGatedItem, workspaceAccess } from "../apps/mobile/src/lib/access";
import { APP_MENU } from "../apps/mobile/src/lib/app-menu";

/*
 * Aj, 2026-12-31, signed in as a team member: "I also shouldn't have a lot of
 * access to the workspace, like review links and stuff like that ... only
 * people with privileges have control over this, like the owner".
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const APP = "apps/mobile/app/(app)";

/** Rows each table answers with, and the filters it was asked for. */
type Row = Record<string, unknown>;
let tables: Record<string, Row[]> = {};
let writes: string[] = [];

function fakeClient() {
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let inserted: Row[] | null = null;
      const rows = () =>
        inserted ??
        (tables[table] ?? []).filter((row) => filters.every(([key, value]) => row[key] === value));
      const query = {
        select: () => query,
        order: () => query,
        eq(key: string, value: unknown) {
          filters.push([key, value]);
          return query;
        },
        delete() {
          writes.push(`delete ${table}`);
          return query;
        },
        insert(next: Row[]) {
          writes.push(`insert ${table}`);
          inserted = next;
          return query;
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => resolve({ data: rows(), error: null }),
      };
      return query;
    },
  };
}

vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => fakeClient() }));

const { withTeamCompanyDetails } = await import("../apps/api/src/lib/company-details");
const { setReviewLinksService } = await import("../apps/api/src/domains/teams/review-links");

const OWNER = {
  id: "owner",
  company: "Everbreeze HVAC",
  company_logo_url: "https://x/logo.png",
  company_phone: "555-0100",
  company_address: "1 Main St",
  watermark_enabled: true,
};
const own = { full_name: "Jackson", company: "Somebody Else LLC", company_phone: "555-9999" };

beforeEach(() => {
  writes = [];
  tables = {
    team_members: [
      { user_id: "owner", team_id: "t1", role: "owner" },
      { user_id: "admin", team_id: "t1", role: "admin" },
      { user_id: "manager", team_id: "t1", role: "manager" },
      { user_id: "jackson", team_id: "t1", role: "standard" },
      { user_id: "old-row", team_id: "t1", role: "member" },
    ],
    profiles: [OWNER],
  };
});

describe("who may change the workspace", () => {
  it("gives owner and admin everything, a manager the templates, crew nothing", () => {
    for (const myRole of ["owner", "admin"]) {
      expect(workspaceAccess({ myRole })).toEqual({
        canRunCompany: true,
        canManageTemplates: true,
      });
    }
    expect(workspaceAccess({ myRole: "manager" })).toEqual({
      canRunCompany: false,
      canManageTemplates: true,
    });
    for (const myRole of ["standard", "restricted", "member"]) {
      expect(workspaceAccess({ myRole }), myRole).toEqual({
        canRunCompany: false,
        canManageTemplates: false,
      });
    }
  });

  it("is a no until the team is known, and a yes for somebody with no team", () => {
    expect(workspaceAccess(undefined).canRunCompany).toBe(false);
    expect(workspaceAccess({ myRole: null }).canRunCompany).toBe(true);
  });

  it("keeps the template libraries out of a crew member's menu", () => {
    const seen = (canManageTemplates: boolean) =>
      APP_MENU.flatMap((group) => group.items)
        .filter((item) =>
          canSeeGatedItem(item, {
            isPlatformAdmin: false,
            canOpenPortfolio: false,
            canManageTemplates,
          }),
        )
        .map((item) => item.href);
    expect(seen(false)).not.toContain("/blueprints");
    expect(seen(false)).not.toContain("/templates");
    expect(seen(false)).toContain("/team");
    expect(seen(true)).toContain("/blueprints");
    expect(seen(true)).toContain("/templates");
  });
});

describe("the phone's screens", () => {
  it("gates each company screen, not only its row", () => {
    for (const file of [
      "collaborators",
      "workspace",
      "settings/company",
      "settings/review-links",
    ]) {
      expect(read(`${APP}/${file}.tsx`), file).toContain("<WorkspaceGate>");
    }
  });

  it("shows API status to Everlumen staff only", () => {
    const account = read(`${APP}/(tabs)/account.tsx`).replace(/\s+/g, " ");
    expect(account).toMatch(
      /\{isAdmin \? \( <> <RowDivider \/> <ListRow icon=\{Server\} title="API status"/,
    );
    expect(account).toContain("if (!isAdmin) return;");
  });

  it("shows a member their team rather than an offer to start one", () => {
    expect(read(`${APP}/team.tsx`)).toContain("if (!data?.team && !data?.myRole) {");
  });
});

describe("the website's Settings", () => {
  it("lists each company section only for a role that may change it", () => {
    const settings = read("apps/web/src/features/settings/pages/SettingsPage.tsx");
    for (const [id, needs] of [
      ["company", "manage_users"],
      ["billing", "billing"],
      ["team", "manage_users"],
      ["sso", "billing"],
      ["labels", "manage_templates"],
      ["reviews", "manage_users"],
    ]) {
      const entry = settings.slice(settings.indexOf(`id: "${id}"`));
      expect(entry.slice(0, entry.indexOf("},")), id).toContain(`needs: "${needs}"`);
    }
    expect(settings).toContain("{sections.map((s) => (");
  });
});

describe("whose letterhead a report carries", () => {
  it("is the owner's for everybody below admin, whatever their own profile says", async () => {
    for (const id of ["manager", "jackson", "old-row"]) {
      const profile = await withTeamCompanyDetails(own, id);
      expect(profile, id).toMatchObject({
        full_name: "Jackson",
        company: "Everbreeze HVAC",
        company_phone: "555-0100",
      });
    }
  });

  it("is their own for an owner, an admin, and somebody with no team", async () => {
    for (const id of ["owner", "admin", "nobody"]) {
      expect(await withTeamCompanyDetails(own, id), id).toBe(own);
    }
    expect(usesOwnCompanyDetails(null)).toBe(true);
  });

  it("leaves the profile alone when the owner has no letterhead to lend", async () => {
    tables.profiles = [{ id: "owner", company: " ", company_logo_url: null }];
    expect(await withTeamCompanyDetails(own, "jackson")).toBe(own);
  });

  it("passes on the company fields and nothing else from the owner's row", () => {
    expect(pickCompanyDetails({ ...OWNER, email: "owner@example.com" })).not.toHaveProperty(
      "email",
    );
    expect(withCompanyDetails(null, pickCompanyDetails(OWNER))).toBeNull();
  });

  it("covers every page and PDF a client can open", () => {
    for (const file of [
      "photos/shares",
      "projects/field-records",
      "projects/pages",
      "projects/public-share",
      "reports/public-get",
      "reports/public-pdf",
      "reports/site-log-pdf",
      "walkthroughs/public-pdf",
    ]) {
      expect(read(`apps/api/src/domains/${file}.ts`), file).toContain(
        "await withTeamCompanyDetails(",
      );
    }
  });
});

describe("setReviewLinks", () => {
  const links = [{ platform: "google" as const, url: "https://g.page/r/x", label: null }];
  const as = (userId: string) => ({ userId, supabase: fakeClient() }) as never;

  it("refuses crew and managers before touching the list", async () => {
    for (const id of ["jackson", "manager"]) {
      await expect(setReviewLinksService(as(id), { links })).rejects.toMatchObject({ status: 403 });
    }
    expect(writes).toEqual([]);
  });

  it("saves for the owner", async () => {
    const saved = await setReviewLinksService(as("owner"), { links });
    expect(saved.links).toHaveLength(1);
    expect(writes).toEqual(["delete team_review_links", "insert team_review_links"]);
  });
});
