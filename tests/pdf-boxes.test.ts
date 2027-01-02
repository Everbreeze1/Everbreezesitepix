import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import sharp from "sharp";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import {
  dragPdfBox,
  newPdfBox,
  pdfBoxesHtml,
  pdfPeople,
  pdfSheetHtml,
  readPdfBoxes,
  signingChip,
  signingFields,
  type PdfBox,
} from "@everlumen/shared";
import { fakeDb } from "./doubles/signing-db";

let db = fakeDb();
const mail: { to: string; attachments?: { content: string }[] }[] = [];
vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => db.client }));
vi.mock("../apps/api/src/lib/send-email", () => ({
  sendEmail: async (m: (typeof mail)[number]) => (mail.push(m), { id: "m" }),
}));
const signing = await import("../apps/api/src/domains/projects/signing");
const pdfs = await import("../apps/api/src/domains/projects/pdf-pages");
const files = await import("../apps/api/src/domains/projects/pdf-file");
const pages = await import("../apps/api/src/domains/projects/pages");
const templates = await import("../apps/api/src/domains/projects/page-templates");

const PROJECT = "00000000-0000-4000-8000-000000000001";
const LETTER = { width: 612, height: 792 };
const box = (over: Partial<PdfBox> = {}): PdfBox => ({
  ...newPdfBox("text", "Customer", 0, { x: 0.5, y: 0.5 }, LETTER),
  ...over,
});
const redPng = async () =>
  `data:image/png;base64,${(
    await sharp({ create: { width: 60, height: 20, channels: 4, background: "#f00" } })
      .png()
      .toBuffer()
  ).toString("base64")}`;

async function makePdf(turns = [0]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const turn of turns) {
    const page = pdf.addPage([612, 792]);
    page.drawText("Service agreement", { x: 60, y: 700, font });
    page.setRotation(degrees(turn));
  }
  return Buffer.from(await pdf.save());
}

describe("boxes on a PDF", () => {
  it("come back exactly as they were kept, words and all", () => {
    const boxes = [
      box({ label: 'Price & "terms"', value: "<b>$5</b> & up", required: true, y: 0.1 }),
      box({ kind: "check", value: "X", y: 0.3 }),
      box({ kind: "signature", label: "Signature", required: true, who: "Technician", y: 0.6 }),
    ];
    const html = pdfBoxesHtml(boxes);
    const back = readPdfBoxes(html, [LETTER]);
    expect(pdfBoxesHtml(back)).toBe(html);
    expect(back[0]).toMatchObject({ label: 'Price & "terms"', value: "<b>$5</b> & up" });
    expect(back.map((b) => [b.index, b.who, b.required])).toEqual([
      [0, "Customer", true],
      [1, "Customer", false],
      [2, "Technician", true],
    ]);
  });

  it("stay on the page when dragged or pulled past its edge", () => {
    const start = box({ x: 0.5, y: 0.5, w: 0.2, h: 0.1 });
    expect(dragPdfBox(start, { dx: 2, dy: -2 }, false, LETTER)).toMatchObject({ x: 0.8, y: 0 });
    const pulled = dragPdfBox(start, { dx: 2, dy: 2 }, true, LETTER);
    expect(pulled).toMatchObject({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
  });

  it("list each person once, however their name was typed", () => {
    expect(pdfPeople([{ who: "customer" }, { who: "Owner" }], ["owner", "Neighbor"])).toEqual([
      "Customer",
      "Technician",
      "Owner",
      "Neighbor",
    ]);
  });

  it("number the signer's own empty boxes the way the server does", () => {
    const html = pdfBoxesHtml([
      box({ page: 1, y: 0.1 }),
      box({ kind: "signature", who: "Owner", page: 0 }),
      box({ page: 0, y: 0.9 }),
    ]);
    const sheet = pdfSheetHtml(
      [LETTER, LETTER].map((p, n) => ({ ...p, url: `u${n}` })),
      html,
      "customer",
    );
    const mine = signingFields(html).filter((f) => f.who === "Customer");
    expect([...sheet.matchAll(/data-field="(\d)"/g)].map((m) => Number(m[1]))).toEqual(
      mine.map((f) => f.index),
    );
    expect(sheet).toContain("Owner signature");
  });

  it("let nothing else through to whoever opens the link", () => {
    const evil =
      pdfBoxesHtml([box({ value: "ok" })]) + `<script>alert(1)</script><p onclick="x">hi</p>`;
    const sheet = pdfSheetHtml([{ ...LETTER, url: `a"b` }], evil);
    expect(sheet).not.toMatch(/script|onclick|a"b/);
    expect(sheet).toContain(">ok<");
  });
});

describe("adding, signing and deleting a PDF", () => {
  const user = crypto.randomUUID();
  const upload = (name = "Roof_contract.pdf") =>
    `${user}/${PROJECT}/${crypto.randomUUID()}-${name}`;
  const add = async (bytes: Buffer) => {
    const uploadPath = upload();
    db.files[uploadPath] = bytes;
    return (
      await pdfs.createPdfPageService(db.ctx, {
        projectId: PROJECT,
        fileName: "Roof_contract.pdf",
        uploadPath,
      })
    ).page.id;
  };

  beforeEach(() => {
    db = fakeDb(user);
    mail.length = 0;
    db.t.projects.push({ id: PROJECT, name: "Job" });
  });

  it("keeps the PDF under the server's own name and clears the upload", async () => {
    const id = await add(await makePdf([0, 90]));
    const [page] = db.t.project_pages;
    expect(page).toMatchObject({ id, title: "Roof contract", content_html: "" });
    expect(page.pdf.pages).toEqual([LETTER, { width: 792, height: 612 }]);
    expect(Object.keys(db.files).sort()).toHaveLength(3);
    expect(Object.keys(db.files).every((f) => f.startsWith("pdf/"))).toBe(true);
    await pages.deleteProjectPageService(db.ctx, { pageId: id });
    expect(db.files).toEqual({});
  });

  it("will not open anybody else's upload, a made-up path or a file that is not a PDF", async () => {
    const other = `${crypto.randomUUID()}/${PROJECT}/${crypto.randomUUID()}-x.pdf`;
    db.files[other] = await makePdf();
    const make = (uploadPath: string) =>
      pdfs.createPdfPageService(db.ctx, { projectId: PROJECT, uploadPath });
    await expect(make(other)).rejects.toThrow("not found");
    await expect(make(`${user}/${PROJECT}/../../signed/x.pdf`)).rejects.toThrow("not found");
    await expect(add(Buffer.from("hello"))).rejects.toThrow("could not be read as a PDF");
    expect(() => files.readPdfFile({ path: "signed/p/x.pdf", pages: [LETTER] })).toThrow();
  });

  it("refuses an older app's save, which would lose where the boxes go", async () => {
    const pageId = await add(await makePdf());
    const save = (contentHtml: string) =>
      pages.updateProjectPageService(db.ctx, { pageId, contentHtml });
    await save(pdfBoxesHtml([box()]));
    await expect(save(`<p><span data-fill-field data-label="Date"></span></p>`)).rejects.toThrow(
      "Update the app",
    );
    await save("");
  });

  it("asks for what must be filled in, then mails the PDF with the answers on it", async () => {
    const pageId = await add(await makePdf());
    await pages.updateProjectPageService(db.ctx, {
      pageId,
      contentHtml: pdfBoxesHtml([
        box({ kind: "signature", required: true, y: 0.5 }),
        box({ label: "Color", required: true, y: 0.7 }),
      ]),
    });
    const who = { role: "Customer", name: "Sam Rivera", email: "sam@example.com" };
    await signing.sendForSignatureService(db.ctx, { pageId, signers: [who] });
    const { token } = db.t.document_signers[0];
    const view = await signing.getSigningService({ token }, { ip: null, userAgent: null });
    expect(view).toMatchObject({ status: "ready", isPdf: true });
    const png = await redPng();
    const sign = (answers: Record<string, string>) =>
      signing.signDocumentService(
        { token, name: who.name, agreed: true, answers },
        { ip: null, userAgent: null },
      );
    await expect(sign({ 0: png })).rejects.toThrow("Fill this in first: Color");
    await expect(sign({ 0: "data:image/png;base64,AAAA", 1: "Gray" })).rejects.toThrow(
      "sign again",
    );
    expect(await sign({ 0: png, 1: "Gray" })).toEqual({ status: "completed" });
    expect(db.t.document_signings[0].pdf).toEqual(db.t.project_pages[0].pdf);

    const copy = await signing.getSigningPdfService({ token });
    const signed = await PDFDocument.load(Buffer.from(copy.pdfBase64, "base64"));
    expect(signed.getPageCount()).toBe(2); // theirs, then the signature record
    // The record still needs its PDF once the document is gone.
    await pages.deleteProjectPageService(db.ctx, { pageId });
    expect(db.files[db.t.document_signings[0].pdf.path]).toBeDefined();
  });

  it("shows in the list who it waits on, and is one to share under Invoices", async () => {
    const folder = { id: crypto.randomUUID(), project_id: PROJECT, name: "Invoices" };
    db.t.project_document_folders.push(folder, { ...folder, id: "sub", parent_id: folder.id });
    const pageId = await add(await makePdf());
    const row = async () =>
      (await pages.listProjectDocumentTreeService(db.ctx, { projectId: PROJECT })).pages[0];
    expect(await row()).toMatchObject({ isPdf: true, signing: null });
    const open = async () => (await pages.getProjectPageService(db.ctx, { pageId })).page.pdf;
    expect((await open())?.invoice).toBe(false);
    db.t.project_pages[0].folder_id = "sub";
    expect((await open())?.invoice).toBe(true);
    db.t.document_signings.push({
      page_id: pageId,
      status: "out",
      document_signers: [
        { role: "Technician", status: "waiting", position: 1 },
        { role: "Customer", status: "sent", position: 0 },
      ],
    });
    const { signing: listed } = await row();
    expect(listed && signingChip(listed)).toBe("Waiting for customer");
  });

  it("makes a template with the boxes and its own PDF, but nobody's answers", async () => {
    const pageId = await add(await makePdf());
    await pages.updateProjectPageService(db.ctx, {
      pageId,
      contentHtml: pdfBoxesHtml([box({ label: "Color", value: "Gray" })]),
    });
    await templates.savePageAsTemplateService(db.ctx, { pageId, name: "Roof", replace: false });
    const [template] = db.t.document_templates;
    await pages.deleteProjectPageService(db.ctx, { pageId });
    const made = await templates.createPageFromTemplateService(db.ctx, {
      projectId: PROJECT,
      templateId: template.id,
      values: {},
    });
    const page = db.t.project_pages.find((p) => p.id === made.page.id);
    expect(readPdfBoxes(page.content_html, page.pdf.pages)).toMatchObject([
      { label: "Color", value: "" },
    ]);
    expect(page.pdf.path).not.toBe(template.body.pdf.path);
    expect(db.files[page.pdf.path]).toBeDefined();
  });

  it("puts a signature where it was placed, however the page is turned", async () => {
    const turns = [0, 90, 180, 270];
    const pageId = await add(await makePdf(turns));
    const file = db.t.project_pages.find((p) => p.id === pageId).pdf;
    const png = await redPng();
    const html = pdfBoxesHtml(
      turns.map((_, page) =>
        box({ kind: "signature", page, x: 0.6, y: 0.2, w: 0.3, h: 0.1, value: png }),
      ),
    );
    const { pdfBase64 } = await files.stampPdf(file, html, "Signed");
    const lib = await PDFiumLibrary.init();
    const doc = await lib.loadDocument(Buffer.from(pdfBase64, "base64"));
    for (const page of doc.pages()) {
      const { data, width, height } = await page.render({ scale: 1 });
      const red: [number, number][] = [];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60)
            red.push([x / width, y / height]);
        }
      const mid = (n: 0 | 1) => red.reduce((sum, p) => sum + p[n], 0) / red.length;
      expect(mid(0)).toBeCloseTo(0.75, 1);
      expect(mid(1)).toBeCloseTo(0.25, 1);
      // Wider than tall, so it is the right way up as well.
      const span = (n: 0 | 1) =>
        Math.max(...red.map((p) => p[n])) - Math.min(...red.map((p) => p[n]));
      expect(span(0) * width).toBeGreaterThan(span(1) * height * 2);
    }
    doc.destroy();
  });
});
