import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Aj, 2026-12-25: AI writes reports and summaries, it does not check single photos. */
describe("the workflow automation hook", () => {
  const src = readFileSync(
    join(process.cwd(), "apps/api/src/domains/hooks/workflow-automation.ts"),
    "utf8",
  );

  it("never sends a new photo to AI or tags it", () => {
    expect(src).not.toContain("analyzePhotoService");
    expect(src).not.toMatch(/from\("photos"\)\s*\.update/);
  });

  it("still writes the workflow and phase reports", () => {
    expect(src).toContain("await runWorkflowReport(");
    expect(src).toContain("await runPhaseReport(");
  });
});
