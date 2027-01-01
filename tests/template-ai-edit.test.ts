import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * "Change with AI" in the document template editor (Aj, 2027-01-01).
 *
 * The promises these hold it to: parts nobody asked about stay letter for
 * letter, the fields that fill themselves in survive, no made-up fields or
 * prices reach a template, and a company cannot go past its monthly limit.
 */

const world = vi.hoisted(() => ({
  staff: null as string | null,
  tier: "pro" as "starter" | "pro" | "team",
  author: true,
  ledger: [] as Array<{ id: string }>,
  ledgerBroken: false,
  nextId: 1,
}));

vi.mock("../apps/api/src/lib/admin-context", async (original) => ({
  ...(await original<object>()),
  getPlatformAdminRole: async () => world.staff,
}));
vi.mock("../apps/api/src/lib/team-plan", async (original) => ({
  ...(await original<object>()),
  getCallerTeamPlan: async () => ({
    isActive: true,
    isPro: world.tier !== "starter",
    isTeam: world.tier === "team",
    tier: world.tier,
  }),
}));
vi.mock("../apps/api/src/lib/supabase", async (original) => ({
  ...(await original<object>()),
  getSupabaseAdmin: () => ({
    from: () => {
      const broken = { message: "relation does not exist" };
      return {
        select: () => ({
          eq: () => ({
            gte: async () =>
              world.ledgerBroken
                ? { count: null, error: broken }
                : { count: world.ledger.length, error: null },
          }),
        }),
        insert: () => ({
          select: () => ({
            single: async () => {
              if (world.ledgerBroken) return { data: null, error: broken };
              const row = { id: `row-${world.nextId++}` };
              world.ledger.push(row);
              return { data: row, error: null };
            },
          }),
        }),
        update: () => ({ eq: async () => ({ error: null }) }),
        delete: () => ({
          eq: async (_column: string, id: string) => {
            world.ledger = world.ledger.filter((r) => r.id !== id);
            return { error: null };
          },
        }),
      };
    },
  }),
}));

import {
  TEMPLATE_AI_MONTHLY_LIMIT,
  buildTemplateEditMessage,
  editTemplateWithAiInputSchema,
  editTemplateWithAiService,
  getTemplateAiStatusService,
  parseTemplateEdit,
} from "../apps/api/src/domains/ai/template-edit";
import { rpcRegistry } from "../apps/api/src/domains/rpc/registry";
import {
  assembleBlocks,
  firstDifference,
  joinBlocks,
  nameImages,
  placePhotoSlots,
  splitBlocks,
  whatIsGone,
} from "../apps/web/src/lib/template-blocks";

const MANAGER = readFileSync(
  join(__dirname, "../apps/web/src/features/settings/components/DocumentTemplatesManager.tsx"),
  "utf8",
);
const SLOT = "data:image/svg+xml;utf8,%3Csvg%3Edrawing%3C%2Fsvg%3E";

const TITLE = "<h1>Change Order Log</h1>";
const META = "<p><strong>{{project_name}}</strong> &nbsp;·&nbsp; {{project_address}}</p>";
const FACTS =
  "<table><tbody><tr><th><p>Contract #</p></th><td><p>[Contract #]</p></td></tr></tbody></table>";
const PHOTOS = `<p><img src="${SLOT}" width="48%" height="260" alt="Before"><img src="${SLOT}" width="48%" height="260" alt="After"></p>`;
const SIGN = "<h2>Sign-off</h2>";
const DOC = [TITLE, META, "<hr>", FACTS, PHOTOS, SIGN, "<p></p>"];

const input = (over: Record<string, unknown> = {}) =>
  editTemplateWithAiInputSchema.parse({ request: "Change it", blocks: DOC, ...over });
const answer = (document: unknown, reply = "Done.") => JSON.stringify({ reply, document });

describe("taking a template apart and putting it back", () => {
  it("splits into top-level blocks that join back to the same document", () => {
    expect(splitBlocks(DOC.join(""))).toEqual(DOC);
    expect(splitBlocks(DOC.join("\n"))).toEqual(DOC);
  });

  it("keeps nested lists and attributes containing > in one block", () => {
    const list = '<ul data-type="taskList"><li><p>a<br>b</p><ul><li><p>c</p></li></ul></li></ul>';
    const odd = '<p><a href="https://x.test/?a>b">link</a></p>';
    expect(splitBlocks(list + odd)).toEqual([list, odd]);
  });

  it("splits every starting layout without losing anything", () => {
    const layouts = [...MANAGER.matchAll(/html: `([\s\S]*?)`/g)].map((m) => m[1]);
    expect(layouts.length).toBeGreaterThanOrEqual(6);
    for (const html of layouts) {
      const blocks = splitBlocks(html);
      expect(blocks.length).toBeGreaterThan(4);
      expect(blocks.join("\n")).toBe(html);
    }
  });

  it("sends photos by name and puts the real ones back", () => {
    const named = nameImages(DOC);
    expect(named.blocks[4]).not.toContain("data:image");
    expect(named.blocks[4]).toContain('src="photo-1"');
    expect(named.restore(named.blocks[4])).toBe(PHOTOS);
  });

  it("leaves kept blocks letter for letter and marks only the new ones", () => {
    const current = DOC.map((html) => ({ html, changed: false }));
    const next = assembleBlocks(
      [
        { keep: 0 },
        { keep: 1 },
        { html: '<h2>Parts</h2><p><img src="photo-slot"></p>' },
        { keep: 5 },
      ],
      current,
      (html) => placePhotoSlots(html, { "photo-slot": SLOT }),
    );
    expect(next.map((b) => b.changed)).toEqual([false, false, true, true, false]);
    expect(joinBlocks(next)).toBe(`${TITLE}${META}<h2>Parts</h2><p><img src="${SLOT}"></p>${SIGN}`);
  });

  it("says which sections and fields are gone", () => {
    const gone = whatIsGone(DOC.join(""), TITLE + "<p>{{project_name}}</p>", (t) =>
      t.replace(/_/g, " "),
    );
    expect(gone).toEqual({ sections: ["Sign-off"], fields: ["project address"] });
  });
});

describe("reading the model's answer", () => {
  it("reads ranges, single numbers and new HTML in order", () => {
    const { pieces } = parseTemplateEdit(
      answer([{ keep: "1-3" }, { html: "<h2>Parts</h2>" }, { keep: 6 }]),
      input(),
    );
    expect(pieces).toEqual([
      { keep: 0 },
      { keep: 1 },
      { keep: 2 },
      { html: "<h2>Parts</h2>" },
      { keep: 5 },
    ]);
  });

  it("refuses an answer that points at blocks that do not exist", () => {
    expect(() => parseTemplateEdit(answer([{ keep: "1-99" }]), input())).toThrow(/Try again/);
    expect(() => parseTemplateEdit(answer([{ keep: "all" }]), input())).toThrow(/Try again/);
    expect(() => parseTemplateEdit("Sure! Here you go", input())).toThrow(/Try again/);
  });

  it("treats no document, or the same document, as a reply only", () => {
    expect(parseTemplateEdit(answer(null, "Which trade?"), input()).pieces).toBeNull();
    expect(parseTemplateEdit(answer([{ keep: "1-7" }]), input()).pieces).toBeNull();
  });

  it("keeps real fields and turns a made-up one into a blank", () => {
    const { pieces } = parseTemplateEdit(
      answer([{ html: "<p>{{ Client_Name }} {{tech_license}}</p>" }]),
      input(),
    );
    expect(pieces).toEqual([{ html: "<p>{{client_name}} [Tech license]</p>" }]);
  });

  it("blanks a made-up price but keeps one the person gave", () => {
    const data = input({ request: "Say the trip charge is $89" });
    const { pieces } = parseTemplateEdit(
      answer([{ html: "<p>Trip charge $89, labor $1,250.00</p>" }]),
      data,
    );
    expect(pieces).toEqual([{ html: "<p>Trip charge $89, labor [Amount]</p>" }]);
  });

  it("does not count a price from an earlier reply as given", () => {
    const data = input({ history: [{ role: "assistant", text: "I could use $500" }] });
    const { pieces } = parseTemplateEdit(answer([{ html: "<p>$500</p>" }]), data);
    expect(pieces).toEqual([{ html: "<p>[Amount]</p>" }]);
  });

  it("drops scripts, handlers and images from elsewhere", () => {
    const { pieces } = parseTemplateEdit(
      answer([
        {
          html: '<p onclick="x()">Hi<script>alert(1)</script><img src="https://evil.test/a.png"><img src="photo-before" width="48%"></p>',
        },
      ]),
      input(),
    );
    const html = (pieces?.[0] as { html: string }).html;
    expect(html).not.toMatch(/script|onclick|evil/);
    expect(html).toContain('src="photo-before"');
  });

  it("tells the model the blocks, the fields and the request", () => {
    const message = buildTemplateEditMessage(input({ name: "Log", trade: "HVAC" }));
    expect(message).toContain(`[1] ${TITLE}`);
    expect(message).toContain("{{client_name}} (Client name)");
    expect(message).toMatch(/REQUEST\nChange it$/);
  });
});

describe("who can use it, and how much", () => {
  const ctx = {
    userId: "u1",
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: { team_id: "t1" } }) }),
        }),
      }),
      rpc: async () => ({ data: world.author }),
    },
  } as never;

  let calls: Array<Record<string, unknown>>;
  let reply: string;

  beforeEach(() => {
    Object.assign(world, {
      staff: null,
      tier: "pro",
      author: true,
      ledger: [],
      ledgerBroken: false,
    });
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("TEMPLATE_AI_OPEN", "1");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    calls = [];
    reply = answer([{ keep: "1-5" }, { html: "<h2>Parts</h2>" }]);
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return Response.json({
        choices: [{ message: { content: reply } }],
        usage: { prompt_tokens: 3000, completion_tokens: 400, total_tokens: 3900 },
      });
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    // A fresh rate-limit window for every test.
    vi.setSystemTime(new Date(Date.UTC(2027, 0, 1) + world.nextId++ * 3_600_000));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const fill = (n: number) => {
    world.ledger = Array.from({ length: n }, (_, i) => ({ id: `old-${i}` }));
  };

  it("is registered, and replays a retried request instead of paying twice", () => {
    expect(rpcRegistry.getTemplateAiStatus).toBeDefined();
    expect(rpcRegistry.editTemplateWithAi?.idempotent).toBe(true);
  });

  it("stays hidden from customers until it is switched on, and shows to staff", async () => {
    vi.stubEnv("TEMPLATE_AI_OPEN", "");
    expect((await getTemplateAiStatusService(ctx)).available).toBe(false);
    await expect(editTemplateWithAiService(ctx, input())).rejects.toMatchObject({ status: 403 });
    world.staff = "superadmin";
    expect(await getTemplateAiStatusService(ctx)).toMatchObject({ available: true, limit: null });
  });

  it("is for people who may edit templates, on the second and third plans", async () => {
    world.author = false;
    expect((await getTemplateAiStatusService(ctx)).available).toBe(false);
    world.author = true;
    expect((await getTemplateAiStatusService(ctx)).limit).toBe(TEMPLATE_AI_MONTHLY_LIMIT.pro);
    world.tier = "team";
    expect((await getTemplateAiStatusService(ctx)).limit).toBe(TEMPLATE_AI_MONTHLY_LIMIT.team);
    world.tier = "starter";
    expect((await getTemplateAiStatusService(ctx)).available).toBe(false);
  });

  it("counts a change", async () => {
    const res = await editTemplateWithAiService(ctx, input());
    expect(res.pieces).toHaveLength(6);
    expect(res.used).toBe(1);
  });

  it("does not count a question back, or a failed one", async () => {
    reply = answer(null, "Which trade is this for?");
    expect((await editTemplateWithAiService(ctx, input())).used).toBe(0);
    reply = "not json";
    await expect(editTemplateWithAiService(ctx, input())).rejects.toThrow(/Try again/);
    expect(world.ledger).toHaveLength(0);
  });

  it("stops at the limit without calling the model", async () => {
    fill(TEMPLATE_AI_MONTHLY_LIMIT.pro);
    await expect(editTemplateWithAiService(ctx, input())).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
    expect(world.ledger).toHaveLength(TEMPLATE_AI_MONTHLY_LIMIT.pro);
  });

  it("without the usage table, lets staff try it and nobody else", async () => {
    world.ledgerBroken = true;
    await expect(editTemplateWithAiService(ctx, input())).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(0);
    world.staff = "superadmin";
    expect((await editTemplateWithAiService(ctx, input())).pieces).toHaveLength(6);
  });
});

describe("the editor", () => {
  it("asks before leaving after an AI change, from Back and from Save & close", () => {
    expect(MANAGER).toMatch(/if \(!open \|\| \(!asked && askAboutAi\(\)\)\) return;/);
    expect(MANAGER).toMatch(/if \(askAboutAi\(\) \|\| !\(await saveNow\(\)\)\) return;/);
  });

  it("goes to the first part that changed", () => {
    const was = ["<h1>A</h1>", "<p>b</p>", "<p>c</p>"];
    const as = (...html: string[]) => html.map((h) => ({ html: h, changed: false }));
    expect(firstDifference(was, as("<h1>A</h1>", "<p>new</p>", "<p>c</p>"))).toBe(1);
    // Taken out of the middle, and off the end.
    expect(firstDifference(was, as("<h1>A</h1>", "<p>c</p>"))).toBe(1);
    expect(firstDifference(was, as("<h1>A</h1>", "<p>b</p>"))).toBe(1);
    expect(firstDifference(was, [])).toBe(0);
  });
});

describe("a signature panel", () => {
  it("keeps the spot to sign, by name, for the editor to draw", () => {
    const html = `<table><tbody><tr><td><p><img src="signature" width="100%" height="96" alt="Customer signature"></p></td></tr></tbody></table>`;
    const { pieces } = parseTemplateEdit(
      JSON.stringify({ reply: "Done.", document: [{ html }] }),
      input(),
    );
    expect(JSON.stringify(pieces)).toContain('src=\\"signature\\"');
  });
});
