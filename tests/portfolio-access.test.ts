import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { portfolioAccessFor, readPortfolioAccess } from "@everlumen/shared/team-permissions";

/*
 * Aj, 2027-01-01, signed in as a standard member: "I can see the portfolio and
 * i can edit it. that shouldnt happen ... the one that opened the account can
 * have access to it, or if they assign a role permitted manager."
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

let plan = "team";
let touched: string[] = [];

/** `hideTeams` is RLS: only the owner can read the team row, which holds the plan. */
function fakeClient(hideTeams: boolean) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    team_members: [
      { user_id: "owner", team_id: "t1", role: "owner" },
      { user_id: "admin", team_id: "t1", role: "admin" },
      { user_id: "manager", team_id: "t1", role: "manager" },
      { user_id: "jackson", team_id: "t1", role: "standard" },
      { user_id: "old-row", team_id: "t1", role: "member" },
      { user_id: "sub", team_id: "t1", role: "restricted" },
    ],
    teams: hideTeams ? [] : [{ id: "t1", plan, subscription_status: "active" }],
  };
  return {
    from(table: string) {
      touched.push(table);
      const filters: Array<[string, unknown]> = [];
      const query = {
        select: () => query,
        eq(key: string, value: unknown) {
          filters.push([key, value]);
          return query;
        },
        maybeSingle: async () => ({
          data: (tables[table] ?? []).find((r) => filters.every(([k, v]) => r[k] === v)) ?? null,
        }),
      };
      return query;
    },
  };
}

vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => fakeClient(false) }));

const { requirePortfolioAccess } = await import("../apps/api/src/lib/portfolio-access");
const portfolio = await import("../apps/api/src/domains/portfolio/service");
const google = await import("../apps/api/src/domains/portfolio/google-business");
const showcases = await import("../apps/api/src/domains/showcases/service");

const as = (userId: string) => ({ userId, supabase: fakeClient(userId !== "owner") }) as never;
const CREW = ["jackson", "old-row", "sub"];

beforeEach(() => {
  plan = "team";
  touched = [];
});

describe("who the Portfolio is for", () => {
  it("is open to owner, admin and manager on the plan, and to no crew", () => {
    for (const role of ["owner", "admin", "manager", null]) {
      expect(portfolioAccessFor(role, true), String(role)).toBe("open");
    }
    for (const role of ["standard", "restricted", "member", "nonsense"]) {
      expect(portfolioAccessFor(role, true), role).toBe("none");
      expect(portfolioAccessFor(role, false), role).toBe("none");
    }
  });

  it("tells only whoever pays that the plan is the reason", () => {
    expect(portfolioAccessFor("owner", false)).toBe("locked");
    expect(portfolioAccessFor("manager", false)).toBe("none");
    expect(portfolioAccessFor("admin", false)).toBe("none");
  });

  it("is unknown until the team has loaded", () => {
    expect(readPortfolioAccess(undefined)).toBeNull();
    expect(readPortfolioAccess({ myRole: "owner", plan: "team", isActive: true })).toBe("open");
  });
});

describe("the server", () => {
  it("lets a manager in although they cannot read the plan themselves", async () => {
    for (const id of ["owner", "admin", "manager"]) {
      await expect(requirePortfolioAccess(as(id)), id).resolves.toMatchObject({ teamId: "t1" });
    }
  });

  it("does not mention the plan to a manager", async () => {
    plan = "pro";
    await expect(requirePortfolioAccess(as("owner"))).rejects.toThrow(/Team plan/);
    await expect(requirePortfolioAccess(as("manager"))).rejects.not.toThrow(/plan/i);
  });

  it("refuses crew every Portfolio operation before touching its tables", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const calls: Record<string, (ctx: never) => Promise<unknown>> = {
      getMyPortfolio: (c) => portfolio.getMyPortfolioService(c),
      updatePortfolio: (c) => portfolio.updatePortfolioService(c, { published: true } as never),
      checkSlug: (c) => portfolio.checkPortfolioSlugService(c, { slug: "acme" }),
      rotateKey: (c) => portfolio.rotatePortfolioEmbedKeyService(c),
      updateSite: (c) => portfolio.updateShowcaseSiteService(c, { id } as never),
      reorder: (c) => portfolio.reorderPortfolioShowcasesService(c, { ids: [id] }),
      lookupGoogle: (c) => google.lookupGoogleBusinessService(c, { query: "acme" } as never),
      connectGoogle: (c) => google.connectGoogleBusinessService(c, { placeId: "x" } as never),
      refreshGoogle: (c) => google.refreshGoogleBusinessService(c),
      disconnectGoogle: (c) => google.disconnectGoogleBusinessService(c),
      list: (c) => showcases.listShowcasesService(c),
      get: (c) => showcases.getShowcaseService(c, { id }),
      create: (c) => showcases.createShowcaseService(c, { title: "x" }),
      createFromProject: (c) =>
        showcases.createShowcaseFromProjectService(c, { projectId: id, maxPhotos: 1 }),
      update: (c) => showcases.updateShowcaseService(c, { id, title: "x" }),
      sections: (c) => showcases.setShowcaseSectionsService(c, { showcaseId: id, sections: [] }),
      items: (c) => showcases.setShowcaseItemsService(c, { showcaseId: id, items: [] }),
      share: (c) => showcases.setShowcaseShareService(c, { id, enable: true }),
      remove: (c) => showcases.deleteShowcaseService(c, { id }),
    };
    for (const [name, call] of Object.entries(calls)) {
      for (const user of CREW) {
        await expect(call(as(user)), `${name} as ${user}`).rejects.toMatchObject({ status: 403 });
      }
    }
    expect(new Set(touched)).toEqual(new Set(["team_members"]));
  });

  it("keeps the Google listing with the people who may change review links", async () => {
    await expect(google.disconnectGoogleBusinessService(as("manager"))).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("the website", () => {
  it("draws the row by access and sends crew with a link home", () => {
    const sidebar = read("apps/web/src/components/AppSidebar.tsx");
    expect(sidebar).toContain("readPortfolioAccess(teamData)");
    expect(sidebar).toContain('title: "Team"');
    expect(sidebar).not.toContain('title: "Teams"');
    for (const page of ["PortfolioPage", "ShowcaseBuilderPage"]) {
      expect(read(`apps/web/src/features/showcases/pages/${page}.tsx`), page).toContain(
        '<Navigate to="/dashboard" replace />',
      );
    }
  });
});

describe("the database", () => {
  it("names the same three roles and drops the rules that let crew in", () => {
    const sql = read("supabase/migrations/20270103180000_portfolio_managers_only.sql");
    expect(sql).toContain("IN ('owner', 'admin', 'manager')");
    for (const old of [
      "Team members view their portfolio",
      "Team members create showcases",
      "Creators and admins manage showcases",
      "Creators and admins delete showcases",
      "Manage sections on your own showcases",
      "Manage items on your own showcases",
    ]) {
      expect(sql, old).toContain(`DROP POLICY IF EXISTS "${old}"`);
    }
  });
});
