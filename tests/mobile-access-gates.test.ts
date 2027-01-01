import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  adminCan,
  canOpenPortfolio,
  canSeeGatedItem,
  isAccountOwner,
  readAdminAccess,
} from "../apps/mobile/src/lib/access";
import { APP_MENU } from "../apps/mobile/src/lib/app-menu";

/*
 * Who sees Portfolio and who sees Admin.
 *
 * Jon, 2026-09-29: "This portfolio is gated to account owner not lower
 * levels. Admin function is only for the test account so no subscribers
 * should have access to admin."
 *
 * Admin is platform staff (`platform_admins`, asked through
 * `checkIsPlatformAdmin`, the op the web's AdminLayout and sidebar ask).
 *
 * Aj, 2027-01-01, widened the Portfolio to managers the owner gives the role
 * to, on a plan that includes it. Crew never see it.
 */

const APP = "apps/mobile/app/(app)";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const items = APP_MENU.flatMap((group) => group.items);

describe("readAdminAccess", () => {
  it("says yes only to a clear yes", () => {
    expect(readAdminAccess({ isAdmin: true, role: "superadmin" })).toEqual({
      isAdmin: true,
      role: "superadmin",
    });
    expect(readAdminAccess({ isAdmin: "true" }).isAdmin).toBe(false);
    expect(readAdminAccess(null).isAdmin).toBe(false);
    expect(readAdminAccess({ isAdmin: false, role: "superadmin" })).toEqual({
      isAdmin: false,
      role: null,
    });
  });
});

describe("isAccountOwner", () => {
  it("is the owner role and nothing below it", () => {
    expect(isAccountOwner({ myRole: "owner" })).toBe(true);
    for (const role of ["admin", "manager", "standard", "restricted", "member", null]) {
      expect(isAccountOwner({ myRole: role })).toBe(false);
    }
    expect(isAccountOwner(undefined)).toBe(false);
  });
});

describe("canOpenPortfolio", () => {
  it("believes the server, and does not offer a locked Portfolio", () => {
    expect(canOpenPortfolio({ myRole: "manager", portfolioAccess: "open" })).toBe(true);
    expect(canOpenPortfolio({ myRole: "owner", portfolioAccess: "locked" })).toBe(false);
    expect(canOpenPortfolio({ myRole: "standard", portfolioAccess: "none" })).toBe(false);
    expect(canOpenPortfolio(undefined)).toBe(false);
  });
});

describe("the menu", () => {
  it("marks Portfolio gated and Admin staff-only", () => {
    expect(items.find((item) => item.href === "/portfolio")?.portfolioOnly).toBe(true);
    expect(items.find((item) => item.href === "/admin")?.adminOnly).toBe(true);
  });

  it("hides Admin from an account owner who is not staff", () => {
    const admin = items.find((item) => item.href === "/admin")!;
    expect(
      canSeeGatedItem(admin, {
        isPlatformAdmin: false,
        canOpenPortfolio: true,
        canManageTemplates: true,
      }),
    ).toBe(false);
    expect(
      canSeeGatedItem(admin, {
        isPlatformAdmin: true,
        canOpenPortfolio: false,
        canManageTemplates: true,
      }),
    ).toBe(true);
  });

  it("hides Portfolio from whoever may not open it", () => {
    const portfolio = items.find((item) => item.href === "/portfolio")!;
    expect(
      canSeeGatedItem(portfolio, {
        isPlatformAdmin: true,
        canOpenPortfolio: false,
        canManageTemplates: true,
      }),
    ).toBe(false);
    expect(
      canSeeGatedItem(portfolio, {
        isPlatformAdmin: false,
        canOpenPortfolio: true,
        canManageTemplates: true,
      }),
    ).toBe(true);
  });

  it("filters with both gates", () => {
    const menu = read("apps/mobile/src/components/AppMenu.tsx");
    expect(menu.replace(/\s+/g, " ")).toContain(
      "canSeeGatedItem(item, { isPlatformAdmin: isAdmin, canOpenPortfolio, canManageTemplates, })",
    );
  });
});

describe("the screens enforce the same gates", () => {
  it("redirects crew away from the Portfolio and its builder", () => {
    for (const file of ["portfolio", "showcase/[id]"]) {
      const screen = read(`${APP}/${file}.tsx`);
      expect(screen, file).toContain("usePortfolioAccess()");
      expect(screen, file).toContain('if (!canOpen) return <Redirect href="/" />;');
    }
  });

  it("shows the Portfolio row on Account only to whoever may open it", () => {
    const account = read(`${APP}/(tabs)/account.tsx`).replace(/\s+/g, " ");
    expect(account).toContain("{canOpenPortfolio ? (");
    expect(account).toContain("{isAdmin ? (");
  });

  it("puts every admin screen behind AdminGate", () => {
    for (const file of [
      "index",
      "users",
      "user/[id]",
      "teams",
      "team/[id]",
      "feedback",
      "notifications",
      "health",
      "usage",
      "security",
      "audit-log",
    ]) {
      expect(read(`${APP}/admin/${file}.tsx`), file).toContain("<AdminGate");
    }
  });

  it("keys the staff answer by account, so a cached yes cannot follow a sign-out", () => {
    expect(read("apps/mobile/src/lib/use-access.ts")).toContain(
      'queryKey: ["is-platform-admin", user?.id ?? null]',
    );
    // And the whole cache goes when the signed-in account changes.
    expect(read("apps/mobile/src/lib/auth.tsx")).toContain("queryClient.clear()");
  });
});

describe("adminCan", () => {
  it("mirrors the server's role capabilities", () => {
    expect(adminCan("support", "support")).toBe(true);
    expect(adminCan("support", "billing")).toBe(false);
    expect(adminCan("billing", "owner")).toBe(false);
    expect(adminCan("superadmin", "owner")).toBe(true);
    // Unknown role: offer it, the server decides.
    expect(adminCan(null, "owner")).toBe(true);
  });
});
