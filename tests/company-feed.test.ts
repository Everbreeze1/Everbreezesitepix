import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPANY_FEED_STATUS } from "../packages/shared/src/company-feed";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const SQL = read("supabase/migrations/20270102120000_company_feed.sql");
const CAPTURE = read("apps/mobile/app/(app)/project/[id]/capture.tsx").replace(/\s+/g, " ");

describe("the company feed", () => {
  it("uses one status in the database and the apps", () => {
    expect(SQL).toContain(`'${COMPANY_FEED_STATUS}'`);
  });

  it("is left out of every list of projects", () => {
    /*
     * A read of `projects` with no id to narrow it is a list. The Gallery's is
     * the exception: it names the photos' projects, the feed among them.
     */
    const NAMES_PHOTOS = [
      "features/gallery/pages/GalleryPage.tsx",
      "features/projects/pages/ReportsIndexPage.tsx",
      "features/settings/components/WorkspaceLabelsSection.tsx",
      "api/project-filters.ts",
    ];
    const missing: string[] = [];
    for (const dir of ["apps/web/src", "apps/mobile/src", "apps/mobile/app"]) {
      for (const file of readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })) {
        const path = file.replaceAll("\\", "/");
        if (!/\.tsx?$/.test(path) || NAMES_PHOTOS.includes(path)) continue;
        for (const query of read(`${dir}/${path}`)
          .split(/\.from\("projects"\)/)
          .slice(1)) {
          const chain = query.slice(0, 420).split(";")[0];
          if (!/^\s*\.select\(/.test(chain)) continue;
          if (/\.(eq|in)\(\s*"id"/.test(chain)) continue;
          if (!chain.includes("COMPANY_FEED_STATUS")) missing.push(path);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("lets only signed-in people ask for it, and gives outside firms none", () => {
    expect(SQL).toContain(
      "REVOKE ALL ON FUNCTION public.company_feed_project() FROM PUBLIC, anon;",
    );
    expect(SQL).toContain("IF public.is_subcontractor(_me) THEN RETURN NULL; END IF;");
  });

  it("offers only what the Gallery can show: no video, walkthrough or scan", () => {
    expect(read("apps/mobile/src/components/CameraModeRow.tsx")).toContain(
      'PROJECT_ONLY: readonly CameraMode[] = ["scan", "video", "walkthrough"]',
    );
    expect(CAPTURE).toContain("cameraModes(canMeasure, inFeed)");
  });

  it("writes no Daily Log", () => {
    expect(CAPTURE).toContain("if (!inFeed) { await recordSessionPhoto(");
  });

  it("asks for the job when there is no feed, rather than guessing one", () => {
    const hook = read("apps/mobile/src/lib/use-company-feed.ts");
    expect(hook).toContain('else router.push("/capture-start");');
  });
});
