import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(__dirname, "..", rel), "utf8");
const SIDEBAR = read("apps/web/src/components/AppSidebar.tsx");
const HUB = read("apps/web/src/features/settings/pages/TemplatesPage.tsx");
const ROUTE = read("apps/web/src/routes/_app.templates.tsx");

/*
 * Aj, 2026-12-31: a "Documents" row in the sidebar read as the place project
 * files are kept. Checklist, document and report templates are tabs inside
 * Templates; the real ones are on each project.
 */
describe("Checklists and Documents live inside Templates", () => {
  it("the sidebar has one Templates row and no rows for its tabs", () => {
    expect(SIDEBAR).toContain('title: "Templates", url: "/templates"');
    expect(SIDEBAR).not.toContain('title: "Checklists"');
    expect(SIDEBAR).not.toContain('title: "Documents"');
  });

  it("the hub draws a tab for each kind of template", () => {
    const tabs = /const HUB_TABS[\s\S]*?\n\];/.exec(HUB)?.[0] ?? "";
    for (const key of ["blueprints", "checklists", "documents", "reports"]) {
      expect(tabs, key).toContain(`key: "${key}"`);
    }
    expect(HUB).toContain("items={HUB_TABS}");
  });

  it("old links still open the right tab", () => {
    expect(ROUTE).toContain("TEMPLATE_TAB_KEYS.includes(search.tab as any)");
    expect(HUB).toContain('requestedTab === "reports"');
    expect(HUB).toContain("subTab={docTab}");
  });
});
