import { describe, expect, it } from "vitest";
import { tidyNoWorkLine } from "../apps/api/src/domains/ai/no-work-line";
import { panelRowHtml, repairPanelLabels } from "../apps/api/src/domains/projects/panel-labels";
import { resolvePageImages } from "../apps/api/src/domains/projects/pages";

/*
 * Aj's FedEx report (2027-01-02) read "ClientFedex" and "Photos on file19", and
 * opened by saying the notes did not describe the work before describing it.
 */
describe("labels in a report's panels", () => {
  it("keeps the gap in the text, so it survives an editor that drops classes", () => {
    expect(panelRowHtml("Client", "Fedex").replace(/<[^>]+>/g, "")).toBe("Client: Fedex");
  });

  it("repairs a report stored in the old form, whoever reads it", async () => {
    const stored =
      '<div data-panel="meta"><p><span class="panel-label">Photos on file</span>19</p></div>';
    const fixed = '<div data-panel="meta"><p><strong>Photos on file:</strong> 19</p></div>';
    expect(await resolvePageImages(stored, {} as never)).toBe(fixed);
    expect(repairPanelLabels(fixed)).toBe(fixed);
  });
});

describe("the 'notes do not describe the work' line", () => {
  const line = "The notes on file do not describe the work performed";

  it("goes when the report does describe the visit", () => {
    const out = tidyNoWorkLine(
      `## Executive Summary\n${line} at 8251 Bruceville Rd on December 31, 2026. An evaluation of the HVAC system was conducted.\n\n` +
        `## Work Performed\n- ${line} on December 31, 2026.\n\n## Conclusion\nWater entered at the air return.`,
    );
    expect(out).not.toContain("do not describe");
    expect(out).toContain("## Executive Summary\nAn evaluation of the HVAC system was conducted.");
    expect(out).toMatch(/## Work Performed\n+## Conclusion/);
  });

  it("is not cut short by an abbreviation in the address", () => {
    expect(
      tidyNoWorkLine(`${line} at 12 Bruceville Rd. Sacramento on May 1. The unit was tested.`),
    ).toBe("The unit was tested.");
  });

  it("goes from the middle of a paragraph too", () => {
    expect(tidyNoWorkLine(`The unit was tested. ${line}. Water was found.`)).toBe(
      "The unit was tested. Water was found.",
    );
  });

  it("stays, once, when there is nothing else to say", () => {
    const out = tidyNoWorkLine(
      `## Executive Summary\n${line}.\n\n## Work Performed\n- ${line}.\n\n## Conclusion\n${line}.`,
    );
    expect(out.match(/do not describe/g)).toHaveLength(1);
    expect(out).toContain(`## Executive Summary\n${line}.`);
  });

  it("leaves an ordinary report alone", () => {
    const report = "## Executive Summary\nThe contactor was replaced.\n\n- Coil cleaned";
    expect(tidyNoWorkLine(report)).toBe(report);
  });
});
