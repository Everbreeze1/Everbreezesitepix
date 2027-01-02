import { z } from "zod";
import {
  clearSignatures,
  pdfBoxesHtml,
  pdfSheetHtml,
  readPdfBoxes,
  type PdfFile,
} from "@everlumen/shared";
import type { AuthedContext } from "../../lib/user-context";
import {
  resolvePageTokens,
  bracketsToFillFields,
  loadTokenValues,
  fieldLabel,
  tokenSource,
  documentTemplateId,
  readPagesWithOrigin,
  type TokenSource,
} from "./pages";
import { classifyPage, parseFilesUnder, type TemplateFilingBucket } from "./page-filing";
import { sanitizePageHtml } from "./sanitize-page-html";
import { copyPdf, pdfPages, readPdfFile, removePdf } from "./pdf-file";
import { pagePdf } from "./pdf-pages";
import { projectDocumentTitle, titleContext, uniqueDocumentTitle } from "./page-title";

const REAL_PHOTO_IMG_RE = /<img\b[^>]*\bdata-photo-id="[0-9a-fA-F-]{36}"[^>]*>/g;

/** Matches the placeholder art in the seeded templates / apps/web/src/lib/tiptap-photo-slot.ts. */
function slotSvg(label: string): string {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='280'>` +
    `<rect x='0.5' y='0.5' width='219' height='279' rx='6' fill='rgb(244,245,247)' ` +
    `stroke='rgb(203,208,216)' stroke-dasharray='5 4'/>` +
    `<text x='110' y='132' font-family='sans-serif' font-size='14' font-weight='700' ` +
    `fill='rgb(107,114,128)' text-anchor='middle'>${label}</text>` +
    `<text x='110' y='152' font-family='sans-serif' font-size='11' ` +
    `fill='rgb(156,163,175)' text-anchor='middle'>Click to add</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Replaces every real project photo with a generic numbered placeholder slot -
 * same art the seeded templates ship with - so saving a page as a template
 * never leaks that project's photos to whoever else picks up the template.
 * Width/height are carried over from the original tag so the layout (a 2-up
 * or 4-up photo row) survives unchanged; only the pixels are removed.
 */
function stripPhotosToSlots(html: string): string {
  let n = 0;
  return html.replace(REAL_PHOTO_IMG_RE, (tag) => {
    n += 1;
    const width = /\bwidth="([^"]*)"/.exec(tag)?.[1] ?? "48%";
    const height = /\bheight="([^"]*)"/.exec(tag)?.[1] ?? "280";
    return `<img src="${slotSvg(`Photo ${n}`)}" width="${width}" height="${height}" alt="Photo slot ${n}">`;
  });
}

/**
 * Empties every click-to-type blank, keeping its label.
 *
 * A page's fill fields hold that job's answers: the client's name, the project
 * number, the day's weather. `stripPhotosToSlots` already refuses to carry the
 * project's photos into a reusable template, and carrying its typed answers is
 * the same leak in text form - it is what made a saved template open with the
 * previous customer's details already filled in.
 *
 * The node's content is `text*` (tiptap-fill-field.ts), so there is no nesting
 * and the first `</span>` is always the right one to stop at.
 */
export function blankFillFields(html: string): string {
  return html.replace(
    /(<span\b[^>]*\bdata-fill-field\b[^>]*>)[\s\S]*?(<\/span>)/gi,
    (_m, open: string, close: string) => `${open}${close}`,
  );
}

/**
 * Fields whose value is worth swapping back into a merge token when a document
 * becomes a template. Deliberately not the whole set:
 *
 *   `company` duplicates `company_name`, so listing both would leave the second
 *   one with nothing to match.
 *   `date` is excluded because a document's dates are the visit's, not today's,
 *   and turning them into `{{date}}` would silently restamp them on every use.
 */
const TEMPLATISE_TOKENS = [
  "project_address",
  "project_name",
  "company_address",
  "company_phone",
  "company_name",
  "prepared_by",
] as const;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Both spellings a value can have in the document body. A company called
 * "Northwind Heating & Air" was merged in as `Heating &amp; Air`, so matching
 * only the raw string would leave that one name behind in every template.
 */
function textVariants(value: string): string[] {
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped === value ? [value] : [escaped, value];
}

/**
 * Puts the source project's own details back into merge fields.
 *
 * A page written for a real job says "Meghan", "2229 Zittel Drive, Folsom, CA",
 * "Mike" - generated reports especially, which never held a token to begin
 * with. Saved as-is, the "template" is a copy of one job, and applying it to the
 * next one produced a document about the previous customer. Swapping the values
 * the page was built from back to `{{tokens}}` is what makes it reusable rather
 * than a duplicate, and it is what the resolver then refills per project.
 *
 * Guards against eating ordinary prose: only values of four characters or more,
 * only between tags so no attribute is rewritten, and only on a word boundary -
 * a company called "ACE" must not rewrite the word "acetone". Longest value
 * first, so an address is matched whole before the city inside it.
 */
export function valuesToTokens(
  html: string,
  values: Record<string, string | null | undefined>,
): string {
  const pairs = TEMPLATISE_TOKENS.map((token) => [token, (values[token] ?? "").trim()] as const)
    .filter(([, value]) => value.length >= 4)
    .sort((a, b) => b[1].length - a[1].length);
  if (!pairs.length) return html;

  return html.replace(/>([^<]+)</g, (whole, text: string) => {
    let out = text;
    for (const [token, value] of pairs) {
      for (const variant of textVariants(value)) {
        out = out.replace(new RegExp(`(?<!\\w)${escapeRe(variant)}(?!\\w)`, "g"), `{{${token}}}`);
      }
    }
    return out === text ? whole : `>${out}<`;
  });
}

export interface DocumentTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  /**
   * Trade grouping ("Field Reports", "Roofing & Exterior", …). Built-in
   * templates carry this instead of encoding the category in the name; a
   * team's own saved templates have none.
   */
  category: string | null;
  /** null team_id = a built-in example template shared across all teams. */
  isExample: boolean;
  /** The project tab its documents land in, so each tab offers only its own. */
  filesUnder: TemplateFilingBucket;
  fields: string[];
  updatedAt: string;
  /** A PDF with boxes on it, rather than a written document. */
  isPdf: boolean;
}

/** `document_templates.body` is `{ style, html, description, category, copiedFrom }` (see DocumentTemplatesManager). */
function parseBody(body: unknown): {
  html: string;
  description: string | null;
  category: string | null;
  /** The built-in this row is the team's own version of, if it is one. */
  copiedFrom: string | null;
} {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    return {
      html: typeof b.html === "string" ? b.html : "",
      description: typeof b.description === "string" && b.description ? b.description : null,
      category: typeof b.category === "string" && b.category ? b.category : null,
      copiedFrom: typeof b.copiedFrom === "string" && b.copiedFrom ? b.copiedFrom : null,
    };
  }
  return { html: "", description: null, category: null, copiedFrom: null };
}

export async function listDocumentTemplatesService(
  ctx: AuthedContext,
): Promise<{ templates: DocumentTemplateSummary[] }> {
  const { data, error } = await (ctx.supabase as any)
    .from("document_templates")
    .select("id, name, body, fields, team_id, archived, updated_at")
    .eq("archived", false)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);

  const rows = ((data as any[]) ?? []).map((t) => ({ row: t, parsed: parseBody(t.body) }));

  // Samples are always listed, whatever the team has made from them. The
  // pickers keep the two apart by `isExample`; see shared/template-library.ts.
  const templates: DocumentTemplateSummary[] = rows.map(({ row, parsed }) => ({
    id: row.id,
    name: row.name,
    description: parsed.description,
    category: parsed.category,
    isExample: row.team_id === null,
    filesUnder: parseFilesUnder(row.body, row.name),
    fields: (row.fields as string[]) ?? [],
    updatedAt: row.updated_at,
    isPdf: !!(row.body as { pdf?: unknown } | null)?.pdf,
  }));

  // The team's own templates first (most recently touched at the top), then
  // the built-ins grouped by trade category, alphabetical within each.
  templates.sort((a, b) => {
    if (a.isExample !== b.isExample) return a.isExample ? 1 : -1;
    if (a.isExample) {
      const cat = (a.category ?? "").localeCompare(b.category ?? "");
      if (cat !== 0) return cat;
      return a.name.localeCompare(b.name);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return { templates };
}

export const getDocumentTemplateInputSchema = z.object({ templateId: z.string().uuid() });

async function readTemplate(
  ctx: AuthedContext,
  templateId: string,
): Promise<{ row: any; pdf: PdfFile | null }> {
  const { data: row, error } = await (ctx.supabase as any)
    .from("document_templates")
    .select("id, name, body, fields")
    .eq("id", templateId)
    .single();
  if (error || !row) throw new Error("Template not found");
  return { row, pdf: readPdfFile((row.body as { pdf?: unknown } | null)?.pdf) };
}

/** Full body, for the "preview before Use Template" step. */
export async function getDocumentTemplateService(
  ctx: AuthedContext,
  data: z.infer<typeof getDocumentTemplateInputSchema>,
): Promise<{ id: string; name: string; html: string; fields: string[]; isPdf: boolean }> {
  const { row, pdf } = await readTemplate(ctx, data.templateId);
  if (pdf) {
    return {
      id: row.id,
      name: row.name,
      // Nobody is signing a template, so every box shows whose it is.
      html: pdfSheetHtml(await pdfPages(pdf), parseBody(row.body).html, ""),
      fields: [],
      isPdf: true,
    };
  }
  return {
    id: row.id,
    name: row.name,
    isPdf: false,
    /*
     * Sanitized on READ, not just on write.
     *
     * A template body is authored HTML that came from a project page, and page
     * HTML is stored raw - sanitizePageHtml was only ever applied on the public
     * share path (pages.ts:632). So a team member could save a page containing
     * script-bearing markup as a template, and every teammate who opened the
     * "Use template" preview would execute it: ChoosePageTemplateDialog.tsx:133
     * renders this exact string with dangerouslySetInnerHTML, and templates are
     * shared team-wide.
     *
     * Sanitizing here rather than only at the insert also disarms rows that are
     * already in the table - a write-side fix alone would leave any existing
     * payload live forever.
     */
    html: sanitizePageHtml(parseBody(row.body).html),
    fields: (row.fields as string[]) ?? [],
  };
}

/** One merge field in a template, paired with what a given project fills it with. */
export interface TemplateFieldPreview {
  token: string;
  label: string;
  /** Resolved from stored data. null means nothing can auto-fill it. */
  value: string | null;
  source: TokenSource;
}

export const previewDocumentTemplateInputSchema = z.object({
  templateId: z.string().uuid(),
  projectId: z.string().uuid(),
});

/**
 * Everything the "Use in a project" step needs to show the finished document
 * before it creates one: the template body, and every merge field in it paired
 * with the value this project resolves it to.
 *
 * Resolution lives here rather than in the dialog on purpose. The web app has
 * its own list of placeholders (DocumentTemplatesManager's `PLACEHOLDERS`) that
 * matched the resolver's only by coincidence, and the coincidence is what put
 * `{{weather}}` in a document handed to a customer.
 */
export async function previewDocumentTemplateService(
  ctx: AuthedContext,
  data: z.infer<typeof previewDocumentTemplateInputSchema>,
): Promise<{
  id: string;
  name: string;
  html: string;
  isPdf: boolean;
  fields: TemplateFieldPreview[];
  /** What the document will be called, so the dialog can show and edit it. */
  suggestedTitle: string;
}> {
  const template = await getDocumentTemplateService(ctx, { templateId: data.templateId });

  /*
   * The project has to be checked here, not left to the write.
   *
   * `createPageFromTemplateService` resolves against the project too, but it
   * only ever puts the result into a `project_pages` insert that RLS then
   * rejects - so a foreign project id fails and returns nothing. This call
   * hands the resolved values straight back, so an unchecked project id would
   * be a read of someone else's project name and site address. Reading through
   * `ctx.supabase` lets RLS answer it: visible means allowed, including to a
   * teammate, which is exactly the rule the picker in front of this uses.
   *
   * `titleContext` reads that row through the same client, so the check below
   * is the same check, and it comes back with the two things the suggested
   * document title is built from at no extra round trip.
   */
  const { project, taken } = await titleContext(ctx, data.projectId);
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });

  const values = await loadTokenValues(data.projectId, ctx.userId);

  const tokens = Array.from(
    new Set(
      Array.from(template.html.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi), (m) => m[1].toLowerCase()),
    ),
  );
  return {
    id: template.id,
    name: template.name,
    isPdf: template.isPdf,
    suggestedTitle: uniqueDocumentTitle(projectDocumentTitle(project.name, template.name), taken),
    /*
     * Bracket blanks are converted here as well, so the preview is the document
     * rather than a near-miss of it: `createPageFromTemplateService` runs the
     * same call, and a `[Client Name]` left as literal text would preview as
     * words and then arrive as a box. Merge tokens are deliberately left in
     * place - the dialog substitutes those live as their boxes are typed into.
     */
    html: bracketsToFillFields(template.html) ?? template.html,
    fields: tokens.map((token) => ({
      token,
      label: fieldLabel(token),
      value: values[token] || null,
      source: tokenSource(token),
    })),
  };
}

export const createPageFromTemplateInputSchema = z.object({
  projectId: z.string().uuid(),
  templateId: z.string().uuid(),
  folderId: z.string().uuid().nullable().optional(),
  /**
   * What to call the document. Omitted means "decide for me", which is what the
   * blueprint apply and any older client send; `projectDocumentTitle` then names
   * it after the project and the template rather than the template alone.
   *
   * The same limits as every other page title, so a name accepted here cannot
   * be one the editor's rename would refuse.
   */
  title: z.string().trim().min(1).max(200).optional(),
  /** When false the page keeps `{{tokens}}` literal so they can be filled in later. */
  resolveTokens: z.boolean().default(true),
  /**
   * Values typed in the "Use in a project" step, keyed by token. They win over
   * whatever the project resolves to, and they are the only source for the
   * fields nothing stores: weather, client name, project number, job title.
   */
  values: z.record(z.string().max(500)).default({}),
});

export async function createPageFromTemplateService(
  ctx: AuthedContext,
  data: z.infer<typeof createPageFromTemplateInputSchema>,
) {
  const { row: stored, pdf: templatePdf } = await readTemplate(ctx, data.templateId);
  const template = {
    id: stored.id as string,
    name: stored.name as string,
    // A PDF's boxes are checked by being read and written back out.
    html: templatePdf
      ? pdfBoxesHtml(readPdfBoxes(parseBody(stored.body).html, templatePdf.pages))
      : sanitizePageHtml(parseBody(stored.body).html),
  };

  const resolved =
    data.resolveTokens && !templatePdf
      ? ((await resolvePageTokens(template.html, data.projectId, ctx.userId, data.values)) ??
        template.html)
      : template.html;
  // `[Client Name]` style blanks become click-to-type fields at this point, so
  // the seeded SQL templates gain them without every migration being rewritten.
  const contentHtml = templatePdf ? resolved : (bracketsToFillFields(resolved) ?? resolved);

  /*
   * A title the caller typed is used exactly as typed, numbering included: two
   * documents they deliberately named the same is their filing decision, and
   * silently appending "(2)" to a name somebody just entered is the app arguing
   * with them. Only the name this file invents is made unique.
   */
  let title = data.title;
  if (!title) {
    const { project, taken } = await titleContext(ctx, data.projectId);
    title = uniqueDocumentTitle(projectDocumentTitle(project?.name, template.name), taken);
  }
  const pdf = templatePdf && (await copyPdf(templatePdf));

  const { data: row, error } = await (ctx.supabase as any)
    .from("project_pages")
    .insert({
      project_id: data.projectId,
      folder_id: data.folderId ?? null,
      created_by: ctx.userId,
      revoked_at: new Date().toISOString(), // private until shared, see createProjectPageService
      title,
      content_html: contentHtml,
      source_template: `document_template:${template.id}`,
      ...(pdf ? { pdf } : {}),
    })
    .select("id, title, content_html, updated_at")
    .single();
  if (error) {
    if (pdf) await removePdf(pdf);
    throw new Error(error.message);
  }
  return { page: row };
}

/**
 * A project page turned back into a reusable body.
 *
 * Keep the layout (photo rows, section structure) but never carry this
 * project's actual photos, typed-in answers or merged-in details into a
 * reusable template - see the three helpers, each of which strips one of them.
 * Sanitize on the way in as well, so the stored template is clean rather than
 * merely rendered clean. Read-side sanitizing (getDocumentTemplateService)
 * covers rows written before this; this stops new ones being written at all.
 *
 * Shared by both routes out of a document - saving a new template and updating
 * the one it came from - so the two can never disagree about what a template is
 * allowed to contain.
 */
async function templateBodyFromPage(
  ctx: AuthedContext,
  page: { id: string; content_html: string; project_id: string; created_by: string },
): Promise<{ body: { html: string; pdf?: PdfFile }; fields: string[] }> {
  const pdf = await pagePdf(ctx.supabase, page.id);
  if (pdf) {
    const empty = readPdfBoxes(page.content_html, pdf.pages).map((b) => ({ ...b, value: "" }));
    return { body: { html: pdfBoxesHtml(empty), pdf: await copyPdf(pdf) }, fields: [] };
  }
  const sourceValues = await loadTokenValues(page.project_id, page.created_by);
  const html = sanitizePageHtml(
    valuesToTokens(
      blankFillFields(clearSignatures(stripPhotosToSlots(page.content_html))),
      sourceValues,
    ),
  );
  const fields = Array.from(
    new Set(Array.from(html.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi), (m) => m[1].toLowerCase())),
  ).sort();
  return { body: { html }, fields };
}

/** What a template keeps when its contents are replaced. Its old PDF is not part of that. */
function templateLook(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object") return {};
  const { pdf: _old, ...rest } = body as Record<string, unknown>;
  return rest;
}

export const savePageAsTemplateInputSchema = z.object({
  pageId: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  /** The person was asked, and wants the template already using this name replaced. */
  replace: z.boolean().default(false),
});

/**
 * "Save as a template" from the page editor's ··· menu.
 *
 * Always lands in the company's own templates, never among the samples, and
 * never as a second template with a name the company already uses: that one is
 * replaced when the person said so, and refused otherwise.
 */
export async function savePageAsTemplateService(
  ctx: AuthedContext,
  data: z.infer<typeof savePageAsTemplateInputSchema>,
) {
  const { data: page, error: pageErr } = await readPagesWithOrigin<any>(
    "id, content_html, project_id, created_by, source_template",
    (columns) =>
      (ctx.supabase as any).from("project_pages").select(columns).eq("id", data.pageId).single(),
  );
  if (pageErr || !page) throw new Error("Page not found");

  const { data: membership } = await (ctx.supabase as any)
    .from("team_members")
    .select("team_id")
    .eq("user_id", ctx.userId)
    .maybeSingle();

  const teamId: string | null = membership?.team_id ?? null;
  const db = ctx.supabase as any;
  const live = db
    .from("document_templates")
    .select("id, name, body")
    .eq("archived", false)
    .order("created_at", { ascending: true });
  // Somebody with no team owns their templates by `created_by`; samples have neither.
  const { data: mine, error: mineErr } = await (teamId
    ? live.eq("team_id", teamId)
    : live.is("team_id", null).eq("created_by", ctx.userId));
  if (mineErr) throw new Error(mineErr.message);
  const wanted = data.name.toLowerCase();
  const same = ((mine as { id: string; name: string; body: unknown }[]) ?? []).find(
    (t) => t.name.trim().toLowerCase() === wanted,
  );
  if (same && !data.replace)
    throw Object.assign(
      new Error(
        `You already have a template called "${same.name}". Replace it or pick another name.`,
      ),
      { status: 409 },
    );

  const { body: made, fields } = await templateBodyFromPage(ctx, page);

  if (same) {
    const body = { ...templateLook(same.body), ...made };
    const { data: row, error } = await db
      .from("document_templates")
      .update({ body, fields })
      .eq("id", same.id)
      .select("id, name")
      .single();
    if (error) throw new Error(error.message);
    return { template: row };
  }

  /*
   * The trade and the tab its documents file under come from the template the
   * document was made from, so a saved contract does not start landing under
   * Reports. Best effort: that template may be gone.
   */
  const sourceId = documentTemplateId(page.source_template as string | null);
  const { data: source } = sourceId
    ? await db.from("document_templates").select("name, body").eq("id", sourceId).maybeSingle()
    : { data: null };
  const { category } = (source?.body ?? {}) as Record<string, unknown>;
  // A blank document has no template to copy from, and is a document.
  const filesUnder = classifyPage(
    page.source_template as string | null,
    source ? parseFilesUnder(source.body, source.name) : null,
    !!page.blueprint_application_id,
  );

  const { data: row, error } = await db
    .from("document_templates")
    .insert({
      name: data.name,
      team_id: teamId,
      created_by: ctx.userId,
      body: {
        style: "report",
        ...made,
        description: "",
        ...(typeof category === "string" ? { category } : {}),
        ...(filesUnder === "daily_log" ? {} : { filesUnder }),
      },
      fields,
    })
    .select("id, name")
    .single();
  if (error) throw new Error(error.message);
  return { template: row };
}

export const updateTemplateFromPageInputSchema = z.object({ pageId: z.string().uuid() });

/**
 * Fold this document's layout back into the template it was created from.
 *
 * The missing verb, and the last of the duplication the client reported. A crew
 * that improved a template while filling it in on a job had exactly one way to
 * keep the improvement: "Save as a new template". So the library grew a near
 * copy every time anyone tidied a heading, and the original stayed wrong -
 * "then another template is created ... creating duplicates is a big mess".
 *
 * Overwrites the body only. Name, style, trade and description are the
 * library's, not this page's, so a document retitled for one customer cannot
 * rename the template every other job starts from.
 *
 * Refused on a built-in: those are shared by every team and RLS rejects the
 * write anyway, so it says so rather than failing as a permissions error.
 */
export async function updateTemplateFromPageService(
  ctx: AuthedContext,
  data: z.infer<typeof updateTemplateFromPageInputSchema>,
) {
  const { data: page, error: pageErr } = await (ctx.supabase as any)
    .from("project_pages")
    .select("id, content_html, project_id, created_by, source_template")
    .eq("id", data.pageId)
    .single();
  if (pageErr || !page) throw new Error("Page not found");

  const templateId = documentTemplateId(page.source_template as string | null);
  if (!templateId) throw new Error("This document wasn't created from a template.");

  const { data: template } = await (ctx.supabase as any)
    .from("document_templates")
    .select("id, name, team_id, body")
    .eq("id", templateId)
    .maybeSingle();
  if (!template)
    throw new Error(
      "The template this came from no longer exists. Save this as a new template instead.",
    );
  if (template.team_id === null)
    throw new Error(
      "Samples are shared with every company and can't be changed. Save this as a new template instead.",
    );

  const { body: made, fields } = await templateBodyFromPage(ctx, page);
  /*
   * Spread rather than rebuilt: `body` carries the style, the trade the card is
   * filed under and the picker's description alongside the html, and none of
   * those are this page's to decide.
   */
  const body = { ...templateLook(template.body), ...made };
  const { error } = await (ctx.supabase as any)
    .from("document_templates")
    .update({ body, fields })
    .eq("id", templateId);
  if (error) throw new Error(error.message);
  return { template: { id: templateId, name: template.name as string } };
}
