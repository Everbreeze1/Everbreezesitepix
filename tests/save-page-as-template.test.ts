import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  companyVersionOf,
  distinctTemplateNames,
  suggestedTemplateName,
} from "../packages/shared/src/template-library";

/*
 * "I think the templates we have there already as samples should always be
 * there and no repeated templates that has been edited should exist there."
 *
 * Saving a project document as a template writes to the company's own list,
 * once per name, and never touches a sample.
 */

vi.mock("../apps/api/src/domains/projects/pages", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  loadTokenValues: async () => ({ project_name: "Fedex - 8251 Bruceville Rd" }),
}));

const { savePageAsTemplateService, savePageAsTemplateInputSchema } =
  await import("../apps/api/src/domains/projects/page-templates");

type Row = Record<string, any>;
const SAMPLE = "11111111-1111-4111-8111-111111111111";
const PAGE = "22222222-2222-4222-8222-222222222222";
let tables: Record<string, Row[]>;

/** Just enough of PostgREST for the service: filters, insert and update. */
function fakeDb() {
  return {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let write: (() => Row[]) | null = null;
      const rows = () => tables[table].filter((r) => filters.every((f) => f(r)));
      const run = () => (write ? write() : rows());
      const q: any = {
        select: () => q,
        order: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        is: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        insert: (row: Row) => {
          write = () => {
            const made = { id: `new-${tables[table].length}`, archived: false, ...row };
            tables[table].push(made);
            return [made];
          };
          return q;
        },
        update: (patch: Row) => {
          write = () => rows().map((r) => Object.assign(r, patch));
          return q;
        },
        single: async () => {
          const [data] = run();
          return { data: data ?? null, error: data ? null : { message: "no rows" } };
        },
        maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
        then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
      };
      return q;
    },
  };
}

const save = (input: { name: string; replace?: boolean }, userId = "u1") =>
  savePageAsTemplateService(
    { supabase: fakeDb(), userId } as any,
    savePageAsTemplateInputSchema.parse({ pageId: PAGE, ...input }),
  );

beforeEach(() => {
  tables = {
    project_pages: [
      {
        id: PAGE,
        project_id: "p1",
        created_by: "u1",
        source_template: `document_template:${SAMPLE}`,
        content_html: "<p>Work at Fedex - 8251 Bruceville Rd</p>",
      },
    ],
    team_members: [{ user_id: "u1", team_id: "t1" }],
    document_templates: [
      {
        id: SAMPLE,
        name: "Change Order",
        team_id: null,
        created_by: null,
        archived: false,
        body: { html: "<p>sample</p>", category: "HVAC", filesUnder: "document" },
      },
    ],
  };
});

describe("saving a project document as a template", () => {
  it("adds a company template and leaves the sample as it was", async () => {
    const before = structuredClone(tables.document_templates[0]);
    await save({ name: "Change Order" });
    const [sample, own] = tables.document_templates;
    expect(tables.document_templates).toHaveLength(2);
    expect(sample).toEqual(before);
    expect(own).toMatchObject({ name: "Change Order", team_id: "t1" });
    // This job's details are not in it, and it files where its source did.
    expect(own.body.html).toBe("<p>Work at {{project_name}}</p>");
    expect(own.body).toMatchObject({ category: "HVAC", filesUnder: "document" });
  });

  it("refuses a second company template with the same name", async () => {
    await save({ name: "Change Order" });
    await expect(save({ name: "change order " })).rejects.toMatchObject({ status: 409 });
    expect(tables.document_templates).toHaveLength(2);
  });

  it("replaces it in place when asked to", async () => {
    await save({ name: "Change Order" });
    tables.project_pages[0].content_html = "<p>Better</p>";
    await save({ name: "Change order", replace: true });
    expect(tables.document_templates).toHaveLength(2);
    expect(tables.document_templates[0].body.html).toBe("<p>sample</p>");
    expect(tables.document_templates[1]).toMatchObject({
      name: "Change Order",
      body: { html: "<p>Better</p>", category: "HVAC" },
    });
  });

  it("never writes to a sample for somebody with no team", async () => {
    await save({ name: "Change Order", replace: true }, "solo");
    expect(tables.document_templates[0].body.html).toBe("<p>sample</p>");
    expect(tables.document_templates[1]).toMatchObject({ team_id: null, created_by: "solo" });
  });
});

describe("naming", () => {
  it("never offers the job's name for a template", () => {
    const title = "Fedex - 8251 Bruceville Rd - Site Report";
    const projectName = "Fedex - 8251 Bruceville Rd";
    expect(suggestedTemplateName({ title, projectName })).toBe("Site Report");
    expect(suggestedTemplateName({ title, projectName, sourceName: "Change Order" })).toBe(
      "Change Order",
    );
    expect(suggestedTemplateName({ title: "Punch list" })).toBe("Punch list");
  });

  it("tells a company version from its sample in a plain dropdown", () => {
    const rows = [
      { name: "Invoice", isSample: true },
      { name: "invoice", isSample: false },
      { name: "Ours", isSample: false },
    ];
    expect(distinctTemplateNames(rows).map((r) => r.name)).toEqual([
      "Invoice",
      "invoice (company)",
      "Ours",
    ]);
  });

  it("finds the live company version of a sample", () => {
    const row = { id: "a", isSample: false, archived: false, copiedFrom: "s" };
    expect(companyVersionOf("s", [{ ...row, archived: true }])).toBeNull();
    expect(companyVersionOf("s", [row])).toBe(row);
  });
});
