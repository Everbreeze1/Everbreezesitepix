import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * "It added this maintenance visit checklist when I typed who the project is
 * for", and it sat in Reports beside two blank reports nobody had started.
 * "We should keep reporting streamlined."
 *
 * A project template sets up checklists and documents. It never makes a report,
 * and a document it makes is listed under Documents.
 */

type Row = Record<string, any>;
let tables: Record<string, Row[]>;

function fakeDb() {
  return {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let write: (() => Row[]) | null = null;
      const rows = () => (tables[table] ??= []).filter((r) => filters.every((f) => f(r)));
      const run = () => (write ? write() : rows());
      const q: any = {
        select: () => q,
        order: () => q,
        limit: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
        is: () => q,
        ilike: () => (filters.push(() => false), q),
        insert: (input: Row | Row[]) => {
          write = () => {
            const made = [input].flat().map((row, i) => ({
              id: `${table}-${(tables[table] ??= []).length + i}`,
              ...row,
            }));
            tables[table].push(...made);
            return made;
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

vi.mock("../apps/api/src/lib/supabase", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  getSupabaseAdmin: () => fakeDb(),
}));

const { applyProjectBlueprintService } = await import("../apps/api/src/domains/blueprints/service");
const { listProjectDocumentTreeService } = await import("../apps/api/src/domains/projects/pages");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const TEMPLATE = "22222222-2222-4222-8222-222222222222";
const START_UP = "33333333-3333-4333-8333-333333333333";
const REPORT = "44444444-4444-4444-8444-444444444444";
const CHECKLIST = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  tables = {
    projects: [{ id: PROJECT, created_by: "u1", name: "Jake", labels: [], deleted_at: null }],
    teams: [{ id: "t1", owner_id: "u1", plan: "team" }],
    team_members: [{ team_id: "t1", user_id: "u1", teams: { plan: "team" } }],
    project_templates: [{ id: TEMPLATE, name: "Normal HVAC Service Call", labels: [], version: 1 }],
    project_template_items: [
      { project_template_id: TEMPLATE, kind: "checklist", ref_id: CHECKLIST, position: 0 },
      { project_template_id: TEMPLATE, kind: "document", ref_id: START_UP, position: 1 },
      { project_template_id: TEMPLATE, kind: "report", ref_id: REPORT, position: 2 },
    ],
    checklist_templates: [{ id: CHECKLIST, name: "HVAC Inspection" }],
    document_templates: [
      { id: START_UP, name: "HVAC Installation & Start-Up Report", body: { html: "<p>x</p>" } },
    ],
    report_templates: [{ id: REPORT, name: "Site Visit Report", sections: [] }],
  };
});

const ctx = () => ({ supabase: fakeDb(), userId: "u1" }) as any;
const apply = () =>
  applyProjectBlueprintService(ctx(), {
    blueprintId: TEMPLATE,
    projectId: PROJECT,
    projectName: "Jake",
  } as any);

describe("starting a job from a project template", () => {
  it("makes the checklist and the document, and no report", async () => {
    const result = await apply();
    expect(result.failed).toEqual([]);
    expect(result.counts).toMatchObject({ checklists: 1, documents: 1, reports: 0 });
    expect(tables.project_reports ?? []).toEqual([]);
    // Nothing is taken out of the template or the library.
    expect(tables.project_template_items).toHaveLength(3);
    expect(tables.report_templates).toHaveLength(1);
  });

  it("lists its document under Documents, even one named a report", async () => {
    await apply();
    const { pages } = await listProjectDocumentTreeService(ctx(), { projectId: PROJECT });
    expect(pages.map((p) => [p.title, p.bucket])).toEqual([
      ["Jake - HVAC Installation & Start-Up Report", "document"],
    ]);
  });
});
