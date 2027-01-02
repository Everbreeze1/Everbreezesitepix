import { describe, expect, it } from "vitest";
import { builtReportMaking, REPORT_STARTERS, reportTemplateList } from "@everlumen/shared";

const doc = (name: string, over: object = {}) => ({
  id: name,
  name,
  category: "Field Reports",
  isExample: true,
  filesUnder: "report" as const,
  ...over,
});
const list = (over: Partial<Parameters<typeof reportTemplateList>[0]> = {}) =>
  reportTemplateList({
    documents: [
      doc("Site Visit Report"),
      doc("Invoice", { filesUnder: "invoice" }),
      doc("Our visit", { isExample: false, category: null }),
    ],
    saved: [{ id: "s", name: "Our layout", subtitle: null, sections: [], photosPerPage: null }],
    starters: REPORT_STARTERS,
    rank: () => 0,
    withPhotos: false,
    ...over,
  });

describe("the one list of report templates", () => {
  it("leads with the company's own and leaves paperwork out", () => {
    const names = list().map((t) => t.name);
    expect(names.slice(0, 2)).toEqual(["Our layout", "Our visit"]);
    expect(names).not.toContain("Invoice");
  });

  it("lists a name once, keeping the one that fills in the job", () => {
    const same = list().filter((t) => t.name === "Site Visit Report");
    expect(same.map((t) => t.start.kind)).toEqual(["document"]);
  });

  it("offers only templates with a place for photos already picked", () => {
    const withPhotos = list({ withPhotos: true });
    expect(withPhotos.every((t) => t.start.kind === "built")).toBe(true);
    expect(withPhotos.map((t) => t.name)).toContain("Site Visit Report");
  });
});

it("tells a walkthrough's report from one written by hand", () => {
  expect(builtReportMaking("<!-- wid:90cce78e-1111-2222-3333-444455556666 --> Done")).toBe(
    "walkthrough",
  );
  expect(builtReportMaking(null)).toBe("hand");
});
