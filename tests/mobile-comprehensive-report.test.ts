import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  comprehensiveTitleError,
  DEFAULT_PHOTOS_PER_PAGE,
  MAX_REPORT_TITLE,
  PHOTOS_PER_PAGE_CHOICES,
  photosPerPageError,
  reportAiWarning,
  reportTitleError,
} from "../apps/mobile/src/api/report-view";

/*
 * The whole-job report.
 *
 * Two different artefacts share the word "report" in this product and the phone
 * now has both. `project_reports` is one a person BUILDS - create it empty, pick
 * the photographs, write the summary. This one is written for them: the service
 * reads every photo on the job and every walkthrough write-up, and files the
 * result as a `project_pages` row with `source_template: "report"`.
 *
 * That filing matters to the client: the phone's report LIST reads
 * `project_reports`, so a generated report will not appear in it, and the screen
 * opens the returned page directly instead.
 *
 * The rule worth testing is the wording after a partial failure, because the
 * document is still handed to a customer.
 */

describe("reportAiWarning", () => {
  it("is silent on a complete report", () => {
    expect(reportAiWarning({ aiFailed: null })).toBeNull();
  });

  it("says which half is missing, not just that something failed", () => {
    /*
     * `aiFailed` is not a failed report. The service still produces one and it
     * still carries the client details, the figures and the photographic
     * record; what it drops are the three written sections, which it omits
     * rather than printing empty headings - "a heading with nothing under it is
     * worse than no heading".
     *
     * Somebody about to send this to a customer needs to know exactly that.
     */
    const warning = reportAiWarning({ aiFailed: "provider unreachable" });
    expect(warning).toContain("no written text");
    expect(warning).toContain("photos");
    expect(warning).toContain("again");
  });

  it("does not call the report broken", () => {
    // It is a usable document. Telling somebody it failed would have them throw
    // away a report that has the whole photographic record in it.
    const warning = reportAiWarning({ aiFailed: "x" }) ?? "";
    expect(warning.toLowerCase()).not.toContain("failed to generate the report");
    expect(warning.toLowerCase()).not.toContain("could not be produced");
  });
});

describe("titles: two rules, deliberately", () => {
  it("requires one for a report a person is naming", () => {
    expect(reportTitleError("")).toContain("Give the report a title");
    expect(reportTitleError("Final report")).toBeNull();
  });

  it("allows none for the generated one, which names itself", () => {
    /*
     * `comprehensiveReportInputSchema` marks `title` `.optional()` and the
     * service writes its own when none is given. Folding the two rules together
     * would force a title the server does not want.
     */
    expect(comprehensiveTitleError("")).toBeNull();
    expect(comprehensiveTitleError("   ")).toBeNull();
  });

  it("shares the column's ceiling", () => {
    expect(reportTitleError("x".repeat(MAX_REPORT_TITLE))).toBeNull();
    expect(comprehensiveTitleError("x".repeat(MAX_REPORT_TITLE))).toBeNull();
    expect(reportTitleError("x".repeat(MAX_REPORT_TITLE + 1))).toBeTruthy();
    expect(comprehensiveTitleError("x".repeat(MAX_REPORT_TITLE + 3))).toContain("3 characters");
  });
});

describe("photosPerPage", () => {
  it("offers only what the schema accepts", () => {
    for (const choice of PHOTOS_PER_PAGE_CHOICES) {
      expect(photosPerPageError(choice), `${choice}`).toBeNull();
    }
    expect(PHOTOS_PER_PAGE_CHOICES).toContain(DEFAULT_PHOTOS_PER_PAGE);
  });

  it("refuses what it would reject", () => {
    expect(photosPerPageError(0)).toBeTruthy();
    expect(photosPerPageError(5)).toBeTruthy();
    expect(photosPerPageError(2.5)).toBeTruthy();
  });
});

describe("the phone and the server agree", () => {
  const service = () =>
    readFileSync(join(process.cwd(), "apps/api/src/domains/projects/full-report.ts"), "utf8");
  const client = () =>
    readFileSync(join(process.cwd(), "apps/mobile/src/api/report-builder.ts"), "utf8");

  it("mirrors the bounds the schema enforces", () => {
    const s = service();
    // 1 to 4 photos a page, which is what the choice list offers.
    expect(s).toContain("min(1).max(4)");
    expect(Math.min(...PHOTOS_PER_PAGE_CHOICES)).toBe(1);
    expect(Math.max(...PHOTOS_PER_PAGE_CHOICES)).toBe(4);
  });

  it("spends its LLM calls behind an idempotency key", () => {
    /*
     * Several calls per report, so a retry after a dropped response would bill
     * twice for a document nobody asked for twice. The key is fresh per tap
     * because asking for a second report IS legitimate - the job moved on.
     */
    const registry = readFileSync(
      join(process.cwd(), "apps/api/src/domains/rpc/registry.ts"),
      "utf8",
    );
    const at = registry.indexOf("generateFullReport: authed(");
    expect(at).toBeGreaterThan(-1);
    expect(registry.slice(at, at + 300)).toContain("idempotent: true");
    expect(client()).toContain("idempotencyKey");
  });

  it("opens in the report editor, whatever the AI read", () => {
    expect(service()).toContain("insertAiReport(");
    expect(client()).toContain("result.reportId");
  });
});
