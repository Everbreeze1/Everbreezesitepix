import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import {
  SIGNING_CONSENT,
  documentSigners,
  fillSigningFields,
  markSigningFields,
  missingAnswers,
  missingSignatures,
  pdfSheetHtml,
  signingFields,
  type SigningField,
} from "@everlumen/shared";
import { requireCapability } from "../../lib/member-access";
import { isMissingTable } from "../../lib/postgrest";
import { rateLimit } from "../../lib/rate-limit";
import { getSupabaseAdmin } from "../../lib/supabase";
import type { AuthedContext } from "../../lib/user-context";
import { sendSignatureEmail } from "../email/signature-request";
import { loadTokenValues, resolvePageImages, resolvePageTokens, stripPhotoSlots } from "./pages";
import { renderPagePdf } from "./page-pdf";
import { pdfBytes, pdfPages, readPdfFile, readPng, stampPdf } from "./pdf-file";
import { pagePdf } from "./pdf-pages";
import { sanitizePageHtml } from "./sanitize-page-html";

/**
 * Send for signature.
 *
 * Sending freezes the document: its merge fields are filled in, the result is
 * stored and fingerprinted, and that is what every signer sees and signs. Each
 * person has their own private link, mailed when it is their turn. When the
 * last one has signed, the PDF is made once, kept, and sent to everybody.
 *
 * Nothing here trusts the signer's page. Whose fields may be filled in, whose
 * turn it is and what was agreed to are all decided on this side.
 */

const SITE = "https://everlumen.co";
const BUCKET = "site-documents";
const MAX_SIGNERS = 6;
/** Mail to people outside the company, so a stolen login cannot send much of it. */
const SENDS_PER_HOUR = 40;
const REMIND_EVERY_MS = 60 * 60 * 1000;

const db = () => getSupabaseAdmin() as any;
const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const signUrl = (token: string) => `${SITE}/share/sign/${token}`;

type Row = Record<string, any>;
const documentUrl = (signing: Row) => `${SITE}/projects/${signing.project_id}?panel=documents`;

async function logEvent(
  signingId: string,
  event: string,
  extra: { signerId?: string; detail?: string; ip?: string | null; userAgent?: string | null } = {},
) {
  const { error } = await db()
    .from("document_signing_events")
    .insert({
      signing_id: signingId,
      signer_id: extra.signerId ?? null,
      event,
      detail: extra.detail ?? null,
      ip: extra.ip ?? null,
      user_agent: extra.userAgent ?? null,
    });
  if (error) console.error("signing_event_failed", event, error.message);
}

async function loadSigners(signingId: string): Promise<Row[]> {
  const { data, error } = await db()
    .from("document_signers")
    .select("*")
    .eq("signing_id", signingId)
    .order("position");
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Who the mail is from, and which job it is about. */
async function senderOf(signing: Row) {
  const values = signing.created_by
    ? await loadTokenValues(signing.project_id, signing.created_by)
    : {};
  let email: string | null = null;
  if (signing.created_by) {
    const { data } = await db().auth.admin.getUserById(signing.created_by);
    email = data?.user?.email ?? null;
  }
  return {
    name: values.company_name || values.prepared_by || "Your contractor",
    email,
    project: values.project_name ?? null,
  };
}

async function mailSigner(signing: Row, signer: Row, kind: "request" | "reminder") {
  const sender = await senderOf(signing);
  await sendSignatureEmail({
    to: signer.email,
    kind,
    signerName: signer.name,
    documentTitle: signing.title,
    projectName: sender.project,
    senderName: sender.name,
    senderEmail: sender.email,
    message: signing.message,
    url: signUrl(signer.token),
  });
}

/** Mail the next person and mark it as their turn. */
async function startTurn(signing: Row, signer: Row) {
  await mailSigner(signing, signer, "request");
  const { error } = await db()
    .from("document_signers")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", signer.id)
    .eq("status", "waiting");
  if (error) throw new Error(error.message);
  await logEvent(signing.id, "sent", { signerId: signer.id, detail: signer.email });
}

// ============================================================
// The contractor's side
// ============================================================

/** The page, if this person may change it. Row level security decides. */
async function editablePage(ctx: AuthedContext, pageId: string): Promise<Row> {
  const supabase = ctx.supabase as any;
  const { data: page } = await supabase
    .from("project_pages")
    .select("id, project_id, folder_id, created_by, title, content_html, header_html, footer_html")
    .eq("id", pageId)
    .maybeSingle();
  if (!page) throw fail("Document not found", 404);
  // Writing back what is already there asks the database the real question.
  const { data: ok } = await supabase
    .from("project_pages")
    .update({ folder_id: page.folder_id })
    .eq("id", pageId)
    .select("id");
  if (!ok?.length) throw fail("You can't change this document, so you can't send it.", 403);
  return page;
}

async function editableSigning(ctx: AuthedContext, signingId: string): Promise<Row> {
  const { data: signing } = await db()
    .from("document_signings")
    .select("*")
    .eq("id", signingId)
    .maybeSingle();
  if (!signing?.page_id) throw fail("That request was not found.", 404);
  await editablePage(ctx, signing.page_id);
  return signing;
}

export const getPageSigningInputSchema = z.object({ pageId: z.string().uuid() });

export async function getPageSigningService(
  ctx: AuthedContext,
  data: z.infer<typeof getPageSigningInputSchema>,
) {
  const { data: page } = await (ctx.supabase as any)
    .from("project_pages")
    .select("id")
    .eq("id", data.pageId)
    .maybeSingle();
  if (!page) throw fail("Document not found", 404);

  const { data: rows, error } = await db()
    .from("document_signings")
    .select("*")
    .eq("page_id", data.pageId)
    .order("created_at", { ascending: false })
    .limit(1);
  // The tables are not there until the SQL has been run.
  if (isMissingTable(error)) return { available: false, signing: null };
  if (error) throw new Error(error.message);
  let signing: Row | undefined = rows?.[0];
  if (!signing) return { available: true, signing: null };
  signing = await finishIfSigned(signing);

  const signers = await loadSigners(signing.id);
  return {
    available: true,
    signing: {
      id: signing.id as string,
      status: signing.status as string,
      sentAt: signing.created_at as string,
      completedAt: signing.completed_at as string | null,
      signers: signers.map((s) => ({
        id: s.id as string,
        role: s.role as string,
        name: s.name as string,
        email: s.email as string,
        status: s.status as string,
        sentAt: s.sent_at as string | null,
        viewedAt: s.viewed_at as string | null,
        signedAt: s.signed_at as string | null,
        declineReason: s.decline_reason as string | null,
      })),
    },
  };
}

/** Sending, reminding and calling off a contract are one permission. */
const requireSender = (ctx: AuthedContext) =>
  requireCapability(
    ctx.userId,
    "send_contracts",
    "Only an owner or manager can send a contract for signature.",
  );

export const sendForSignatureInputSchema = z.object({
  pageId: z.string().uuid(),
  message: z.string().trim().max(1000).optional(),
  /** In the order they sign. */
  signers: z
    .array(
      z.object({
        role: z.string().trim().min(1).max(80),
        name: z.string().trim().min(1, "Add a name for each signer").max(120),
        email: z.string().trim().email("Check the email addresses"),
      }),
    )
    .min(1)
    .max(MAX_SIGNERS),
});

export async function sendForSignatureService(
  ctx: AuthedContext,
  data: z.infer<typeof sendForSignatureInputSchema>,
) {
  await requireSender(ctx);
  const page = await editablePage(ctx, data.pageId);
  const rl = rateLimit({
    key: `signing:${ctx.userId}`,
    limit: SENDS_PER_HOUR,
    windowMs: 3_600_000,
  });
  if (!rl.ok) throw fail("That is a lot of requests in an hour. Try again later.", 429);

  const pdf = await pagePdf(ctx.supabase, page.id);
  const [content, header, footer] = await Promise.all(
    [page.content_html, page.header_html, page.footer_html].map((h) =>
      pdf ? h : resolvePageTokens(h, page.project_id, page.created_by),
    ),
  );
  const html = content ?? "";
  const key = (s: string) => s.toLowerCase();
  const roles = data.signers.map((s) => key(s.role));
  if (new Set(roles).size !== roles.length) throw fail("Each signer needs their own fields.");
  for (const s of data.signers) {
    if (missingSignatures(html, s.role).length === 0) {
      throw fail(`There is nothing for ${s.role} to sign. Add a signature for them first.`);
    }
  }
  const uncovered = documentSigners(html).find(
    (who) => !roles.includes(key(who)) && missingAnswers(html, who).length > 0,
  );
  if (uncovered) {
    throw fail(
      missingSignatures(html, uncovered).length > 0
        ? `${uncovered} has a signature to fill in. Add them as a signer, or sign it first.`
        : `${uncovered} has a box that must be filled in. Fill it in first, or give it to a signer.`,
    );
  }
  // The file itself is part of what is signed.
  const sent = [page.title, html, header ?? "", footer ?? ""];
  if (pdf) sent.push(sha256(await pdfBytes(pdf)));

  const { data: signing, error } = await db()
    .from("document_signings")
    .insert({
      project_id: page.project_id,
      page_id: page.id,
      created_by: ctx.userId,
      title: page.title,
      message: data.message || null,
      sent_html: html,
      header_html: header,
      footer_html: footer,
      sent_sha256: sha256(sent.join("\n")),
      current_html: html,
      ...(pdf ? { pdf } : {}),
    })
    .select("*")
    .single();
  if (error?.code === "23505") throw fail("This document is already out for signature.", 409);
  if (isMissingTable(error)) throw fail("Send for signature is not switched on yet.", 409);
  if (error) throw new Error(error.message);

  try {
    const { data: signers, error: signersError } = await db()
      .from("document_signers")
      .insert(
        data.signers.map((s, i) => ({
          signing_id: signing.id,
          position: i + 1,
          role: s.role,
          name: s.name,
          email: s.email.toLowerCase(),
        })),
      )
      .select("*");
    if (signersError) throw new Error(signersError.message);
    await logEvent(signing.id, "created", { detail: `sha256 ${signing.sent_sha256}` });
    await startTurn(
      signing,
      signers.find((s: Row) => s.position === 1),
    );
  } catch (e) {
    // Nobody was asked, so nothing was sent: leave the document free to edit.
    console.error("signing_send_failed", signing.id, e);
    await db().from("document_signings").delete().eq("id", signing.id);
    throw fail("The email could not be sent, so nothing was sent for signature. Try again.");
  }
  return { id: signing.id as string };
}

export const signingIdInputSchema = z.object({ signingId: z.string().uuid() });

export async function cancelSigningService(
  ctx: AuthedContext,
  data: z.infer<typeof signingIdInputSchema>,
) {
  await requireSender(ctx);
  const signing = await editableSigning(ctx, data.signingId);
  const { data: rows, error } = await db()
    .from("document_signings")
    .update({ status: "cancelled", closed_at: new Date().toISOString() })
    .eq("id", signing.id)
    .eq("status", "out")
    .select("id");
  if (error) throw new Error(error.message);
  if (!rows?.length) throw fail("That request is already finished.", 409);
  await logEvent(signing.id, "cancelled");
  return { ok: true };
}

export const remindSignerInputSchema = signingIdInputSchema;

/** Mails whoever's turn it is, at most once an hour. */
export async function remindSignerService(
  ctx: AuthedContext,
  data: z.infer<typeof remindSignerInputSchema>,
) {
  await requireSender(ctx);
  const signing = await editableSigning(ctx, data.signingId);
  if (signing.status !== "out") throw fail("That request is already finished.", 409);
  const signers = await loadSigners(signing.id);
  const signer = signers.find((s) => s.status !== "signed");
  if (!signer) throw fail("Everybody has signed.", 409);
  // Their turn came but the mail did not go: this is the first request.
  if (signer.status === "waiting") {
    await startTurn(signing, signer);
    return { ok: true, email: signer.email as string };
  }
  const last = Date.parse(signer.reminded_at ?? signer.sent_at ?? "") || 0;
  if (Date.now() - last < REMIND_EVERY_MS) {
    throw fail(`${signer.name} was emailed less than an hour ago.`, 429);
  }
  await mailSigner(signing, signer, "reminder");
  await db()
    .from("document_signers")
    .update({ reminded_at: new Date().toISOString() })
    .eq("id", signer.id);
  await logEvent(signing.id, "reminded", { signerId: signer.id, detail: signer.email });
  return { ok: true, email: signer.email as string };
}

// ============================================================
// Finishing
// ============================================================

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const when = (iso: string | null) =>
  iso ? `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC` : "";

/** The last page of the signed PDF: who signed, when, from where, and what. */
function recordHtml(signing: Row, signers: Row[]): string {
  const row = (a: string, b: unknown) => `<tr><th><p>${a}</p></th><td><p>${esc(b)}</p></td></tr>`;
  return (
    `<table><tbody>${row("Document", signing.title)}${row("Sent", when(signing.created_at))}` +
    `${row("Reference", signing.id)}${row("Fingerprint (SHA-256)", signing.sent_sha256.match(/.{1,32}/g).join(" "))}` +
    `</tbody></table>` +
    signers
      .map(
        (s) =>
          `<h3>${esc(`${s.position}. ${s.name} (${s.role})`)}</h3><table><tbody>` +
          row("Email", s.email) +
          row("First opened", when(s.viewed_at)) +
          row("Signed", when(s.signed_at)) +
          row("IP address", s.ip ?? "Not recorded") +
          row("Device", s.user_agent ?? "Not recorded") +
          `</tbody></table>`,
      )
      .join("") +
    `<p>Each signer agreed to this before signing: ${esc(SIGNING_CONSENT)}</p>`
  );
}

async function buildPdf(signing: Row, signers: Row[]) {
  const record = recordHtml(signing, signers);
  const file = readPdfFile(signing.pdf);
  if (file) {
    const page = await renderPagePdf("Signature record", record, null, null);
    return stampPdf(
      file,
      signing.current_html,
      signing.title,
      Buffer.from(page.pdfBase64, "base64"),
    );
  }
  const supa = db();
  const images = (h: string | null) =>
    h ? resolvePageImages(h, supa, signing.project_id).then(stripPhotoSlots) : null;
  const [content, header, footer] = await Promise.all([
    images(signing.current_html),
    images(signing.header_html),
    images(signing.footer_html),
  ]);
  return renderPagePdf(
    signing.title,
    `${content ?? ""}<div data-page-break="true"></div><h2>Signature record</h2>${record}`,
    header,
    footer,
  );
}

/** The signed page goes to Contracts, unless somebody already filed it. */
async function fileInContracts(signing: Row, page: Row): Promise<string | null> {
  if (page.folder_id) return page.folder_id;
  const { data: folders } = await db()
    .from("project_document_folders")
    .select("id, name")
    .eq("project_id", signing.project_id)
    .ilike("name", "contracts")
    .limit(1);
  if (folders?.length) return folders[0].id;
  const { data: made, error } = await db()
    .from("project_document_folders")
    .insert({ project_id: signing.project_id, name: "Contracts", created_by: signing.created_by })
    .select("id")
    .single();
  if (error) console.error("signing_folder_failed", error.message);
  return made?.id ?? null;
}

/**
 * Once everybody has signed: make the PDF, put the signatures in the project's
 * own document, and send everyone their copy.
 *
 * Runs after the last signature, and again whenever somebody looks, so a
 * failure part-way heals itself. Only the run that flips the status sends mail.
 */
async function finishIfSigned(signing: Row): Promise<Row> {
  if (signing.status !== "out") return signing;
  const signers = await loadSigners(signing.id);
  if (!signers.length || signers.some((s) => s.status !== "signed")) return signing;
  try {
    const pdf = await buildPdf(signing, signers);
    const bytes = Buffer.from(pdf.pdfBase64, "base64");
    const path = `signed/${signing.project_id}/${signing.id}.pdf`;
    const up = await db()
      .storage.from(BUCKET)
      .upload(path, bytes, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(up.error.message);

    if (signing.page_id) {
      const { data: page } = await db()
        .from("project_pages")
        .select("id, folder_id")
        .eq("id", signing.page_id)
        .maybeSingle();
      if (page) {
        const { error } = await db()
          .from("project_pages")
          .update({
            content_html: signing.current_html,
            folder_id: await fileInContracts(signing, page),
          })
          .eq("id", page.id);
        if (error) throw new Error(error.message);
      }
    }

    const { data: rows, error } = await db()
      .from("document_signings")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        pdf_path: path,
        pdf_sha256: sha256(bytes),
      })
      .eq("id", signing.id)
      .eq("status", "out")
      .select("*");
    if (error) throw new Error(error.message);
    if (!rows?.length) return { ...signing, status: "completed" };
    await logEvent(signing.id, "completed", { detail: `pdf sha256 ${sha256(bytes)}` });
    await mailCopies(rows[0], signers, { filename: pdf.filename, contentBase64: pdf.pdfBase64 });
    return rows[0];
  } catch (e) {
    console.error("signing_finish_failed", signing.id, e);
    return signing;
  }
}

/** Resend refuses very large mail, so a big one goes as a link only. */
const MAX_ATTACHMENT_CHARS = 20_000_000;

async function mailCopies(
  signing: Row,
  signers: Row[],
  pdf: { filename: string; contentBase64: string },
) {
  const sender = await senderOf(signing);
  const attached = pdf.contentBase64.length <= MAX_ATTACHMENT_CHARS ? pdf : undefined;
  const people = signers.map((s) => ({ name: s.name, email: s.email, url: signUrl(s.token) }));
  if (sender.email && !people.some((p) => p.email === sender.email?.toLowerCase())) {
    people.push({
      name: sender.name,
      email: sender.email,
      url: documentUrl(signing),
    });
  }
  for (const p of people) {
    try {
      await sendSignatureEmail({
        to: p.email,
        kind: "completed",
        signerName: p.name,
        documentTitle: signing.title,
        projectName: sender.project,
        senderName: sender.name,
        senderEmail: sender.email,
        url: p.url,
        pdf: attached,
      });
    } catch (e) {
      console.error("signing_copy_failed", signing.id, e);
      await logEvent(signing.id, "copy_failed", { detail: p.email });
    }
  }
}

// ============================================================
// The signer's side. No account: the token is the key.
// ============================================================

type From = { ip: string | null; userAgent: string | null };

export type SigningView = {
  status: "not_found" | "cancelled" | "declined" | "waiting" | "ready" | "signed" | "completed";
  title?: string;
  senderName?: string;
  signerName?: string;
  role?: string;
  message?: string | null;
  contentHtml?: string;
  headerHtml?: string | null;
  footerHtml?: string | null;
  fields?: SigningField[];
  /** The body is a PDF's pages with boxes on them, not words. */
  isPdf?: boolean;
  consent?: string;
  waitingFor?: string | null;
};

async function byToken(token: string): Promise<{ signer: Row; signing: Row } | null> {
  const { data: signer } = await db()
    .from("document_signers")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (!signer) return null;
  const { data: signing } = await db()
    .from("document_signings")
    .select("*, projects!inner(deleted_at)")
    .eq("id", signer.signing_id)
    .maybeSingle();
  // A signed copy still opens after the job is deleted; an unsigned one does not.
  if (!signing || (signing.projects?.deleted_at && signing.status !== "completed")) return null;
  return { signer, signing };
}

export const getSigningInputSchema = z.object({ token: z.string().uuid() });

export async function getSigningService(
  data: z.infer<typeof getSigningInputSchema>,
  from: From,
): Promise<SigningView> {
  const found = await byToken(data.token);
  if (!found) return { status: "not_found" };
  const { signer } = found;
  const signing = await finishIfSigned(found.signing);
  const sender = await senderOf(signing);
  const base = { title: signing.title, senderName: sender.name, signerName: signer.name };
  if (signing.status === "cancelled" || signing.status === "declined") {
    return { ...base, status: signing.status };
  }
  // Somebody else has to sign first, so there is nothing to read yet.
  if (signer.status === "waiting") return { ...base, status: "waiting" };

  if (signer.status === "sent") {
    await db()
      .from("document_signers")
      .update({ status: "viewed", viewed_at: new Date().toISOString() })
      .eq("id", signer.id)
      .eq("status", "sent");
    await logEvent(signing.id, "viewed", { signerId: signer.id, ...from });
  }

  const ready = signer.status === "sent" || signer.status === "viewed";
  const open = {
    ...base,
    status: ready
      ? ("ready" as const)
      : signing.status === "completed"
        ? ("completed" as const)
        : ("signed" as const),
    role: signer.role,
    message: signing.message,
    fields: ready ? signingFields(signing.current_html) : [],
    consent: SIGNING_CONSENT,
  };
  const file = readPdfFile(signing.pdf);
  if (file) {
    return {
      ...open,
      isPdf: true,
      contentHtml: pdfSheetHtml(
        await pdfPages(file),
        signing.current_html,
        ready ? signer.role : undefined,
      ),
    };
  }

  const supa = db();
  // While it is theirs to sign, the empty spots stay so they can be tapped.
  const images = (h: string) =>
    resolvePageImages(h, supa, signing.project_id).then((r) => (ready ? r : stripPhotoSlots(r)));
  const [content, header, footer] = await Promise.all([
    images(signing.current_html),
    signing.header_html ? images(signing.header_html) : null,
    signing.footer_html ? images(signing.footer_html) : null,
  ]);
  return {
    ...open,
    contentHtml: ready ? markSigningFields(sanitizePageHtml(content)) : sanitizePageHtml(content),
    headerHtml: sanitizePageHtml(header),
    footerHtml: sanitizePageHtml(footer),
  };
}

export const signDocumentInputSchema = z.object({
  token: z.string().uuid(),
  name: z.string().trim().min(1, "Type your full name").max(120),
  agreed: z.literal(true, { message: "Agree to sign electronically first" }),
  answers: z.record(z.string().regex(/^\d{1,4}$/), z.string().max(300_000)),
});

export async function signDocumentService(
  data: z.infer<typeof signDocumentInputSchema>,
  from: From,
): Promise<{ status: "signed" | "completed" }> {
  const found = await byToken(data.token);
  if (!found) throw fail("This link is not valid.", 404);
  const { signer, signing } = found;
  if (signing.status !== "out") throw fail("This request is closed.", 409);
  if (signer.status === "signed") return { status: "signed" };
  if (signer.status === "waiting") throw fail("It is not your turn to sign yet.", 409);

  let html: string;
  try {
    html = fillSigningFields(signing.current_html, signer.role, data.answers);
  } catch (e) {
    throw fail(e instanceof Error ? e.message : "Check your answers and try again.");
  }
  const missing = missingAnswers(html, signer.role);
  if (missing.length > 0) {
    throw fail(
      missingSignatures(html, signer.role).length > 0
        ? "Sign every place marked for you first."
        : `Fill this in first: ${missing.map((f) => f.label).join(", ")}.`,
    );
  }
  // A picture that will not print must be caught while they can still redraw it.
  if (signing.pdf) {
    const scratch = await PDFDocument.create();
    for (const value of Object.values(data.answers)) {
      if (value.startsWith("data:") && !(await readPng(scratch, value))) {
        throw fail("That signature could not be read. Please sign again.");
      }
    }
  }
  const { data: done, error } = await db().rpc("record_document_signature", {
    _signer: signer.id,
    _before_sha256: sha256(signing.current_html),
    _html: html,
    _name: data.name,
    _consent: SIGNING_CONSENT,
    _ip: from.ip,
    _user_agent: from.userAgent,
  });
  if (error) throw new Error(error.message);
  if (!done) throw fail("This document changed while you were signing. Reload and try again.", 409);

  // Signed and kept. What follows can fail without losing it.
  const next = (await loadSigners(signing.id)).find((s) => s.status === "waiting");
  if (next) {
    try {
      await startTurn(signing, next);
    } catch (e) {
      console.error("signing_next_failed", signing.id, e);
      await logEvent(signing.id, "send_failed", { signerId: next.id, detail: next.email });
    }
    return { status: "signed" };
  }
  const finished = await finishIfSigned({ ...signing, current_html: html });
  return { status: finished.status === "completed" ? "completed" : "signed" };
}

export const declineSigningInputSchema = z.object({
  token: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

export async function declineSigningService(
  data: z.infer<typeof declineSigningInputSchema>,
  from: From,
): Promise<{ ok: true }> {
  const found = await byToken(data.token);
  if (!found) throw fail("This link is not valid.", 404);
  const { signer, signing } = found;
  if (signing.status !== "out" || !["sent", "viewed"].includes(signer.status)) {
    throw fail("This request is closed.", 409);
  }
  const { data: rows } = await db()
    .from("document_signings")
    .update({ status: "declined", closed_at: new Date().toISOString() })
    .eq("id", signing.id)
    .eq("status", "out")
    .select("id");
  if (!rows?.length) throw fail("This request is closed.", 409);
  await db()
    .from("document_signers")
    .update({ status: "declined", decline_reason: data.reason || null })
    .eq("id", signer.id);
  await logEvent(signing.id, "declined", { signerId: signer.id, detail: data.reason, ...from });
  const sender = await senderOf(signing);
  if (sender.email) {
    try {
      await sendSignatureEmail({
        to: sender.email,
        kind: "declined",
        signerName: signer.name,
        documentTitle: signing.title,
        projectName: sender.project,
        senderName: sender.name,
        senderEmail: null,
        message: data.reason || null,
        url: documentUrl(signing),
      });
    } catch (e) {
      console.error("signing_decline_mail_failed", signing.id, e);
    }
  }
  return { ok: true };
}

async function signedPdf(signing: Row): Promise<{ pdfBase64: string; filename: string }> {
  if (signing.status !== "completed" || !signing.pdf_path) {
    throw fail("The signed copy is not ready yet.", 404);
  }
  const { data: file, error } = await db().storage.from(BUCKET).download(signing.pdf_path);
  if (error || !file) throw new Error(error?.message ?? "Signed copy missing");
  const safe = signing.title.replace(/[^\w-]+/g, "_").slice(0, 60) || "document";
  return {
    pdfBase64: Buffer.from(await file.arrayBuffer()).toString("base64"),
    filename: `${safe}_signed.pdf`,
  };
}

export async function getSigningPdfService(data: z.infer<typeof getSigningInputSchema>) {
  const found = await byToken(data.token);
  if (!found) throw fail("This link is not valid.", 404);
  return signedPdf(found.signing);
}

/** The same file for the contractor, who may only be able to read the document. */
export async function getSignedPdfService(
  ctx: AuthedContext,
  data: z.infer<typeof signingIdInputSchema>,
) {
  const { data: signing } = await db()
    .from("document_signings")
    .select("*")
    .eq("id", data.signingId)
    .maybeSingle();
  const { data: page } = signing?.page_id
    ? await (ctx.supabase as any)
        .from("project_pages")
        .select("id")
        .eq("id", signing.page_id)
        .maybeSingle()
    : { data: null };
  if (!page) throw fail("Document not found", 404);
  return signedPdf(signing);
}
