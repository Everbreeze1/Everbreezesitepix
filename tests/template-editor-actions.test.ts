import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * A redesign once replaced the project template editor with one that could only
 * add sections. Every handler below still existed, and nothing rendered them,
 * so a template could not be renamed, corrected or used from its own page.
 */
const PAGE = readFileSync(
  join(__dirname, "../apps/web/src/features/settings/pages/TemplatesPage.tsx"),
  "utf8",
);

describe("the project template page can change and use a template", () => {
  it("renders the full editor", () => {
    expect(PAGE).toContain("<BlueprintsTab");
  });

  it.each([
    ["onEdit={openEdit}", "Rename or edit"],
    ["void duplicateTemplate(t)", "Duplicate"],
    ["void toggleArchived(t)", "Archive"],
    ["void deleteTemplate(t)", "Delete"],
    ["setApplyOpen(true)", "Use on a project"],
    ["onMove={moveSection}", "Move ${row.name} up"],
    ["void removeSection(row)", "Remove ${row.name}"],
  ])("wires %s to its control", (handler, label) => {
    expect(PAGE).toContain(handler);
    expect(PAGE).toContain(label);
  });

  it("starts a project from the open template", () => {
    expect(PAGE).toMatch(/to="\/projects\/new" search=\{\{ blueprint: selected\.id \}\}/);
    expect(PAGE).toContain("Start a project");
  });

  it("has no Save button that writes nothing", () => {
    expect(PAGE).not.toContain("Template saved");
  });
});
