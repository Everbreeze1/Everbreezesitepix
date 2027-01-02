import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import { parseRich, planSectionPages, richIsEmpty } from "@everlumen/shared";
import { photoDatesZone, photoTakenLabel, sanitizeCaption } from "@everlumen/shared";
import { getSupabaseAdmin } from "../../lib/supabase";
import { withTeamCompanyDetails } from "../../lib/company-details";
import { selectIn } from "../../lib/chunked-in";
/*
 * The text renderer moved to lib/pdf-rich.ts. It was private to this file, so
 * the walkthrough PDF grew its own flat, non-paginating copy and shipped a
 * summary with no headings, no bullet markers and a truncated tail. One
 * renderer, two documents.
 */
import {
  drawRichBlocks,
  drawRuns,
  fixedSurface,
  sanitizeForWinAnsi,
  type FontSet,
  type Surface,
} from "../../lib/pdf-rich";

export async function handleReportPdf(token: string): Promise<Response> {
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
    return new Response("Invalid token", { status: 400 });
  }

  const supabaseAdmin = getSupabaseAdmin();

  const { data: report } = await (supabaseAdmin as any)
    .from("project_reports")
    .select(
      "id, project_id, created_by, title, summary, subtitle, photo_ids, include_project_info, allow_download, revoked_at, created_at, cover_enabled, cover_show_project_name, cover_show_address, cover_show_date, cover_show_author, photos_per_page, cover_photo_ids",
    )
    .eq("share_token", token)
    .maybeSingle();
  if (!report) return new Response("Not found", { status: 404 });
  if (report.revoked_at) return new Response("Link disabled", { status: 410 });

  const [{ data: project }, { data: ownProfile }, { data: sectionRows }] = await Promise.all([
    supabaseAdmin
      .from("projects")
      .select("name, description, street, city, state, zip, status")
      .eq("id", report.project_id)
      .maybeSingle(),
    supabaseAdmin
      .from("profiles")
      .select("full_name, company, company_logo_url, company_phone, company_address")
      .eq("id", report.created_by)
      .maybeSingle(),
    (supabaseAdmin as any)
      .from("project_report_sections")
      .select("id, position, title, body, photos")
      .eq("report_id", report.id)
      .order("position", { ascending: true }),
  ]);

  const profile = await withTeamCompanyDetails(ownProfile, report.created_by);

  const sectionList: any[] = (sectionRows as any[]) ?? [];
  const hasSections = sectionList.length > 0;

  const coverPhotoIds: string[] = Array.isArray(report.cover_photo_ids)
    ? report.cover_photo_ids
    : [];
  const allPhotoIds = new Set<string>();
  sectionList.forEach((s) =>
    (s.photos ?? []).forEach((p: any) => p?.photo_id && allPhotoIds.add(p.photo_id)),
  );
  coverPhotoIds.forEach((id) => allPhotoIds.add(id));
  const legacyIds: string[] = report.photo_ids ?? [];
  if (!hasSections) legacyIds.forEach((id) => allPhotoIds.add(id));

  const urlById = new Map<string, string>();
  const metaById = new Map<string, any>();
  if (allPhotoIds.size) {
    // Chunked and error-throwing on purpose: this used to be a single
    // `.in()` whose error was dropped by destructuring only `data`, so a
    // report referencing ~398+ photos silently produced a PDF with NO
    // photos and still returned 200. See lib/chunked-in.ts.
    const list = await selectIn<any>(
      Array.from(allPhotoIds),
      (idChunk) =>
        supabaseAdmin
          .from("photos")
          .select("id, storage_path, image_url, caption, phase, tags, taken_at")
          .in("id", idChunk) as any,
      "report photos",
    );
    for (const r of list) metaById.set(r.id, { ...r, caption: sanitizeCaption(r.caption) });
    await Promise.all(
      list.map(async (r) => {
        if (r.image_url) {
          urlById.set(r.id, r.image_url);
          return;
        }
        const { data: s } = await supabaseAdmin.storage
          .from("site-photos")
          .createSignedUrl(r.storage_path, 60 * 60);
        urlById.set(r.id, s?.signedUrl ?? "");
      }),
    );
  }

  const zone = photoDatesZone(report.summary);
  /** The caption, with when the photo was taken under it if the report shows that. */
  const dated = (photoId: string, caption: string) => {
    const taken = zone ? photoTakenLabel(metaById.get(photoId)?.taken_at, zone) : null;
    if (!taken) return caption;
    const words = richIsEmpty(caption)
      ? ""
      : caption.trim().startsWith("<")
        ? caption
        : `<p>${caption.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`;
    return `${words}<p>${taken}</p>`;
  };

  const pdf = await PDFDocument.create();
  const safeTitle = String(report.title ?? "Project report").slice(0, 200);
  pdf.setTitle(safeTitle);
  pdf.setProducer("Everlumen");
  pdf.setCreator("Everlumen");
  pdf.setCreationDate(new Date());

  const fonts: FontSet = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
  };

  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 54;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const TEXT = rgb(0.09, 0.11, 0.15);
  const MUTED = rgb(0.3, 0.33, 0.38);
  const SUBTLE = rgb(0.45, 0.49, 0.54);
  const ACCENT = rgb(0.11, 0.4, 0.78);
  const BORDER = rgb(0.82, 0.85, 0.88);
  const FAINT = rgb(0.96, 0.97, 0.98);

  const companyName = (profile as any)?.company || "Everlumen";
  const photosPerPage = Math.min(4, Math.max(1, Number(report.photos_per_page ?? 2))) as
    | 1
    | 2
    | 3
    | 4;

  // -------------------- Image cache --------------------
  const imgCache = new Map<string, PDFImage | null>();
  async function getImg(photoId: string): Promise<PDFImage | null> {
    if (imgCache.has(photoId)) return imgCache.get(photoId)!;
    const url = urlById.get(photoId) ?? "";
    const img = url ? await tryEmbedImage(pdf, url) : null;
    imgCache.set(photoId, img);
    return img;
  }

  // -------------------- Cover page --------------------
  // Total unique photos included in the report
  const totalPhotoIds = new Set<string>();
  sectionList.forEach((s) =>
    (s.photos ?? []).forEach((p: any) => p?.photo_id && totalPhotoIds.add(p.photo_id)),
  );
  coverPhotoIds.forEach((id) => totalPhotoIds.add(id));
  if (!hasSections) legacyIds.forEach((id) => totalPhotoIds.add(id));
  const totalPhotoCount = totalPhotoIds.size;

  if (report.cover_enabled !== false) {
    let page = pdf.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - MARGIN;

    // Company header
    y = await drawCompanyHeader(pdf, page, fonts, MARGIN, y, profile, TEXT, MUTED);
    page.drawLine({
      start: { x: MARGIN, y: y - 6 },
      end: { x: PAGE_W - MARGIN, y: y - 6 },
      thickness: 0.5,
      color: BORDER,
    });
    y -= 60;

    // Small label
    const labelText = "PROJECT REPORT";
    const labelSize = 9;
    const labelW = fonts.bold.widthOfTextAtSize(labelText, labelSize);
    page.drawText(labelText, {
      x: (PAGE_W - labelW) / 2,
      y,
      size: labelSize,
      font: fonts.bold,
      color: ACCENT,
    });
    y -= 24;

    // Centered big title (wrap manually across up to 3 lines)
    const titleSize = 26;
    const titleLines = wrapCentered(safeTitle, fonts.bold, titleSize, CONTENT_W);
    for (const line of titleLines) {
      const lw = fonts.bold.widthOfTextAtSize(line, titleSize);
      page.drawText(sanitizeForWinAnsi(line), {
        x: (PAGE_W - lw) / 2,
        y: y - titleSize,
        size: titleSize,
        font: fonts.bold,
        color: TEXT,
      });
      y -= titleSize + 6;
    }
    y -= 10;

    // Centered subtitle (optional, plain text)
    const subtitleRaw = (report as any).subtitle as string | null | undefined;
    if (subtitleRaw && subtitleRaw.trim()) {
      const subtitle = subtitleRaw.trim().slice(0, 240);
      const subSize = 12;
      const subLines = wrapCentered(subtitle, fonts.regular, subSize, CONTENT_W * 0.78);
      for (const line of subLines.slice(0, 3)) {
        const lw = fonts.regular.widthOfTextAtSize(line, subSize);
        page.drawText(sanitizeForWinAnsi(line), {
          x: (PAGE_W - lw) / 2,
          y: y - subSize,
          size: subSize,
          font: fonts.regular,
          color: MUTED,
        });
        y -= subSize + 4;
      }
      y -= 8;
    }

    y -= 20;

    // Meta stats row (Prepared by · Date · Photos)
    const stats: Array<{ label: string; value: string }> = [];
    const authorName = (profile as any)?.full_name as string | null;
    if (report.cover_show_author !== false && authorName) {
      stats.push({ label: "PREPARED BY", value: authorName });
    }
    if (report.cover_show_date !== false) {
      stats.push({
        label: "DATE",
        value: new Date(report.created_at).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        }),
      });
    }
    stats.push({ label: "PHOTOS", value: `${totalPhotoCount} included` });

    if (stats.length) {
      const colW = CONTENT_W / stats.length;
      const rowTop = y;
      for (let i = 0; i < stats.length; i++) {
        const s = stats[i];
        const cx = MARGIN + colW * i + colW / 2;
        const labelW = fonts.bold.widthOfTextAtSize(s.label, 8);
        page.drawText(s.label, {
          x: cx - labelW / 2,
          y: rowTop - 10,
          size: 8,
          font: fonts.bold,
          color: SUBTLE,
        });
        const valStr = sanitizeForWinAnsi(truncate(s.value, 32));
        const valW = fonts.bold.widthOfTextAtSize(valStr, 12);
        page.drawText(valStr, {
          x: cx - valW / 2,
          y: rowTop - 28,
          size: 12,
          font: fonts.bold,
          color: TEXT,
        });
      }
      y = rowTop - 46;
    }

    // Project card (centered)
    if (report.cover_show_project_name !== false && project) {
      const addrParts = [
        (project as any).street,
        [(project as any).city, (project as any).state].filter(Boolean).join(", "),
        (project as any).zip,
      ].filter(Boolean);
      const showAddr = report.cover_show_address !== false && addrParts.length > 0;
      const cardW = Math.min(CONTENT_W, 380);
      const cardH = showAddr ? 82 : 60;
      const cardX = (PAGE_W - cardW) / 2;
      const cardTop = y - 6;
      page.drawRectangle({
        x: cardX,
        y: cardTop - cardH,
        width: cardW,
        height: cardH,
        color: FAINT,
        borderColor: BORDER,
        borderWidth: 0.5,
      });
      const projLabel = "PROJECT";
      const plW = fonts.bold.widthOfTextAtSize(projLabel, 8);
      page.drawText(projLabel, {
        x: cardX + (cardW - plW) / 2,
        y: cardTop - 20,
        size: 8,
        font: fonts.bold,
        color: ACCENT,
      });
      const projName = sanitizeForWinAnsi(truncate(String((project as any).name), 60));
      const pnW = fonts.bold.widthOfTextAtSize(projName, 14);
      page.drawText(projName, {
        x: cardX + (cardW - pnW) / 2,
        y: cardTop - 42,
        size: 14,
        font: fonts.bold,
        color: TEXT,
      });
      if (showAddr) {
        const addrStr = sanitizeForWinAnsi(truncate(addrParts.join(" · "), 80));
        const aW = fonts.regular.widthOfTextAtSize(addrStr, 10);
        page.drawText(addrStr, {
          x: cardX + (cardW - aW) / 2,
          y: cardTop - 62,
          size: 10,
          font: fonts.regular,
          color: MUTED,
        });
      }
      y = cardTop - cardH - 22;
    }

    // Cover photos
    if (coverPhotoIds.length > 0) {
      const remaining = y - MARGIN - 32;
      const cols = coverPhotoIds.length === 1 ? 1 : coverPhotoIds.length === 2 ? 2 : 3;
      const rows = Math.ceil(coverPhotoIds.length / cols);
      const gap = 10;
      const cellW = (CONTENT_W - gap * (cols - 1)) / cols;
      const cellH = Math.min(cellW * 0.72, (remaining - gap * (rows - 1)) / rows);
      if (cellH > 60) {
        for (let i = 0; i < coverPhotoIds.length; i++) {
          const id = coverPhotoIds[i];
          const img = await getImg(id);
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = MARGIN + col * (cellW + gap);
          const yTop = y - row * (cellH + gap);
          drawFittedImage(page, img, x, yTop - cellH, cellW, cellH, BORDER, fonts.regular, MUTED);
        }
        y -= rows * cellH + (rows - 1) * gap + 12;
      } else if (rows >= 1) {
        // Not enough space - push to a fresh page
        page = pdf.addPage([PAGE_W, PAGE_H]);
        y = PAGE_H - MARGIN;
        drawRunningHeader(page, fonts.regular, safeTitle, "Cover photos", MARGIN, PAGE_W, MUTED);
        y -= 14;
        page.drawLine({
          start: { x: MARGIN, y },
          end: { x: PAGE_W - MARGIN, y },
          thickness: 0.5,
          color: BORDER,
        });
        y -= 18;
        const availH = y - MARGIN - 32;
        const cellH2 = Math.min(cellW * 0.72, (availH - gap * (rows - 1)) / rows);
        for (let i = 0; i < coverPhotoIds.length; i++) {
          const id = coverPhotoIds[i];
          const img = await getImg(id);
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = MARGIN + col * (cellW + gap);
          const yTop = y - row * (cellH2 + gap);
          drawFittedImage(page, img, x, yTop - cellH2, cellW, cellH2, BORDER, fonts.regular, MUTED);
        }
      }
    }

    drawFooter(page, fonts.regular, companyName, MARGIN, MUTED);
  }

  // -------------------- Sections --------------------
  /*
   * Photo batches are drawn after the text pass. `drawPhotoBatch` is
   * async (it fetches and embeds images) and the page plan is walked
   * synchronously, so the draws are queued against the page they belong
   * to and drained below. pdf-lib does not care about draw order within a
   * page, only that the page object is the right one.
   */
  const photoDraws: Array<{ page: PDFPage; batch: any[]; top: number; availH: number }> = [];

  if (hasSections) {
    /*
     * Page boundaries come from `planSectionPages`, the same function
     * ReportDocument uses for the on-screen preview and the public share
     * view - so what the author sees is what the client downloads. The
     * old rule here was `!(i === 0 && py > PAGE_H * 0.55)`, a font-metrics
     * cursor test no DOM renderer could reproduce, which is why the two
     * disagreed about page count.
     *
     * Within a planned page the body can still outgrow the sheet; the
     * cursor below adds continuation pages so nothing is lost.
     */
    for (const [secIdx, sec] of sectionList.entries()) {
      const secPhotos: any[] = (sec.photos ?? []).map((p: any) => ({
        ...p,
        caption: dated(p?.photo_id, sanitizeCaption(p?.caption)),
      }));
      const sectionLabel = sec.title || `Section ${secIdx + 1}`;
      const plan = planSectionPages<any>({
        body: sec.body,
        photos: secPhotos,
        photosPerPage: photosPerPage as 1 | 2 | 3 | 4,
      });

      let page!: PDFPage;
      let py = 0;

      /** Start a fresh sheet with the running header and rule. */
      const startPage = (label: string) => {
        page = pdf.addPage([PAGE_W, PAGE_H]);
        py = PAGE_H - MARGIN;
        drawRunningHeader(page, fonts.regular, safeTitle, label, MARGIN, PAGE_W, MUTED);
        py -= 14;
        page.drawLine({
          start: { x: MARGIN, y: py },
          end: { x: PAGE_W - MARGIN, y: py },
          thickness: 0.5,
          color: BORDER,
        });
        // One leading everywhere. This was 26 on a section's first page
        // and 18 on its photo pages, so continuation sheets sat higher.
        py -= 26;
        drawFooter(page, fonts.regular, companyName, MARGIN, MUTED);
        return py;
      };

      /*
       * Reserve the footer band. `drawFooter` writes at y=24, so text
       * allowed below MARGIN would collide with it - which is what used
       * to happen two lines before the text went off-page entirely.
       */
      const BOTTOM = MARGIN + 12;
      const surface: Surface = {
        get page() {
          return page;
        },
        ensure(y, h) {
          if (Number.isFinite(h) && y - h >= BOTTOM) return { page, y };
          const top = startPage(`${sectionLabel} (cont.)`);
          return { page, y: top };
        },
      };

      plan.forEach((pg, pageIdx) => {
        py = startPage(pageIdx === 0 ? `Section ${secIdx + 1}` : `${sectionLabel} (cont.)`);

        if (pageIdx === 0 && sec.title) {
          // Capped like the report title: an uncapped 26pt heading could
          // eat the whole sheet before the body drew a single line.
          py = drawRuns(surface, [{ text: truncate(String(sec.title), 200), bold: true }], {
            x: MARGIN,
            y: py,
            maxWidth: CONTENT_W,
            size: 26,
            color: TEXT,
            fonts,
            lineGap: 6,
          });
          py -= 14;
        }
        if (pg.blocks.length) {
          py = drawRichBlocks(surface, pg.blocks, {
            x: MARGIN,
            y: py,
            maxWidth: CONTENT_W,
            baseSize: 11,
            color: TEXT,
            muted: MUTED,
            fonts,
            lineGap: 4,
          });
          py -= 14;
        }
        if (pg.photos.length) {
          photoDraws.push({
            page,
            batch: pg.photos,
            top: py,
            availH: py - MARGIN - 28,
          });
        }
      });
    }
  } else {
    // Legacy
    const legacyPhotos = legacyIds
      .filter((id) => metaById.has(id))
      .map((id) => ({ photo_id: id, caption: metaById.get(id)?.caption ?? "" }));
    for (let i = 0; i < legacyPhotos.length; i += photosPerPage) {
      const batch = legacyPhotos.slice(i, i + photosPerPage);
      const page = pdf.addPage([PAGE_W, PAGE_H]);
      let py = PAGE_H - MARGIN;
      drawRunningHeader(
        page,
        fonts.regular,
        safeTitle,
        `Photos ${i + 1}-${Math.min(i + photosPerPage, legacyPhotos.length)} of ${legacyPhotos.length}`,
        MARGIN,
        PAGE_W,
        MUTED,
      );
      py -= 14;
      page.drawLine({
        start: { x: MARGIN, y: py },
        end: { x: PAGE_W - MARGIN, y: py },
        thickness: 0.5,
        color: BORDER,
      });
      py -= 18;
      const availH = py - MARGIN - 28;
      await drawPhotoBatch(
        page,
        batch,
        getImg,
        photosPerPage,
        MARGIN,
        py,
        CONTENT_W,
        availH,
        fonts,
        TEXT,
        MUTED,
        BORDER,
      );
      drawFooter(page, fonts.regular, companyName, MARGIN, MUTED);
    }
  }

  // Drain the queued section photo batches onto the pages they were
  // planned for.
  for (const d of photoDraws) {
    await drawPhotoBatch(
      d.page,
      d.batch,
      getImg,
      photosPerPage,
      MARGIN,
      d.top,
      CONTENT_W,
      d.availH,
      fonts,
      TEXT,
      MUTED,
      BORDER,
    );
  }

  const bytes = await pdf.save();
  const filename = `${safeTitle.replace(/[^\w\-]+/g, "_").slice(0, 60) || "report"}.pdf`;

  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store, max-age=0, must-revalidate",
    },
  });
}

// =========================================================================
// Photo layout
// =========================================================================
async function drawPhotoBatch(
  page: PDFPage,
  batch: Array<{ photo_id: string; caption: string }>,
  getImg: (id: string) => Promise<PDFImage | null>,
  perPage: number,
  margin: number,
  topY: number,
  contentW: number,
  availH: number,
  fonts: FontSet,
  text: ReturnType<typeof rgb>,
  muted: ReturnType<typeof rgb>,
  border: ReturnType<typeof rgb>,
) {
  const captionOpts = (size: number) => ({
    fonts,
    baseSize: size,
    color: text,
    muted,
    lineGap: 3,
  });

  if (perPage === 1) {
    const sp = batch[0];
    const img = await getImg(sp.photo_id);
    const imgBoxW = contentW * 0.6;
    const capBoxW = contentW - imgBoxW - 18;
    const boxH = Math.min(availH, 540);
    const x0 = margin;
    const y0 = topY - boxH;
    drawFittedImage(page, img, x0, y0, imgBoxW, boxH, border, fonts.regular, muted);
    if (!richIsEmpty(sp.caption)) {
      drawRichBlocks(fixedSurface(page), parseRich(sp.caption), {
        ...captionOpts(13),
        x: x0 + imgBoxW + 18,
        y: topY - 6,
        maxWidth: capBoxW,
      });
    }
  } else if (perPage === 2) {
    const rowH = (availH - 18) / 2;
    for (let i = 0; i < batch.length; i++) {
      const sp = batch[i];
      const img = await getImg(sp.photo_id);
      const imgBoxW = contentW * 0.55;
      const capBoxW = contentW - imgBoxW - 16;
      const rowTop = topY - i * (rowH + 18);
      const rowBottom = rowTop - rowH;
      drawFittedImage(page, img, margin, rowBottom, imgBoxW, rowH, border, fonts.regular, muted);
      if (!richIsEmpty(sp.caption)) {
        drawRichBlocks(fixedSurface(page), parseRich(sp.caption), {
          ...captionOpts(12),
          x: margin + imgBoxW + 16,
          y: rowTop - 6,
          maxWidth: capBoxW,
        });
      }
    }
  } else if (perPage === 3) {
    const rowH = (availH - 24) / 3;
    for (let i = 0; i < batch.length; i++) {
      const sp = batch[i];
      const img = await getImg(sp.photo_id);
      const imgBoxW = contentW * 0.58;
      const capBoxW = contentW - imgBoxW - 14;
      const rowTop = topY - i * (rowH + 12);
      const rowBottom = rowTop - rowH;
      drawFittedImage(page, img, margin, rowBottom, imgBoxW, rowH, border, fonts.regular, muted);
      if (!richIsEmpty(sp.caption)) {
        drawRichBlocks(fixedSurface(page), parseRich(sp.caption), {
          ...captionOpts(11),
          x: margin + imgBoxW + 14,
          y: rowTop - 6,
          maxWidth: capBoxW,
        });
      }
    }
  } else {
    const rowH = (availH - 30) / 4;
    for (let i = 0; i < batch.length; i++) {
      const sp = batch[i];
      const img = await getImg(sp.photo_id);
      const imgBoxW = contentW * 0.58;
      const capBoxW = contentW - imgBoxW - 12;
      const rowTop = topY - i * (rowH + 10);
      const rowBottom = rowTop - rowH;
      drawFittedImage(page, img, margin, rowBottom, imgBoxW, rowH, border, fonts.regular, muted);
      if (!richIsEmpty(sp.caption)) {
        drawRichBlocks(fixedSurface(page), parseRich(sp.caption), {
          ...captionOpts(10),
          x: margin + imgBoxW + 12,
          y: rowTop - 6,
          maxWidth: capBoxW,
        });
      }
    }
  }
}

function drawFittedImage(
  page: PDFPage,
  img: PDFImage | null,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  border: ReturnType<typeof rgb>,
  helv: PDFFont,
  muted: ReturnType<typeof rgb>,
) {
  // soft frame
  page.drawRectangle({ x, y, width: boxW, height: boxH, borderColor: border, borderWidth: 0.5 });
  if (!img) {
    page.drawText("Image unavailable", {
      x: x + 8,
      y: y + boxH / 2 - 4,
      size: 9,
      font: helv,
      color: muted,
    });
    return;
  }
  const ratio = img.height / img.width;
  let w = boxW;
  let h = w * ratio;
  if (h > boxH) {
    h = boxH;
    w = h / ratio;
  }
  const ix = x + (boxW - w) / 2;
  const iy = y + (boxH - h) / 2;
  page.drawImage(img, { x: ix, y: iy, width: w, height: h });
}

function drawRunningHeader(
  page: PDFPage,
  font: PDFFont,
  left: string,
  right: string,
  margin: number,
  pageW: number,
  color: ReturnType<typeof rgb>,
) {
  page.drawText(sanitizeForWinAnsi(truncate(left, 60)), {
    x: margin,
    y: page.getHeight() - margin,
    size: 9,
    font,
    color,
  });
  const rw = font.widthOfTextAtSize(right, 9);
  page.drawText(sanitizeForWinAnsi(right), {
    x: pageW - margin - rw,
    y: page.getHeight() - margin,
    size: 9,
    font,
    color,
  });
}

async function drawCompanyHeader(
  pdf: PDFDocument,
  page: PDFPage,
  fonts: FontSet,
  margin: number,
  y: number,
  profile: any,
  text: ReturnType<typeof rgb>,
  muted: ReturnType<typeof rgb>,
): Promise<number> {
  const name = profile?.company || "Everlumen";
  const logoUrl = profile?.company_logo_url as string | null;
  let textX = margin;
  let topY = y;
  if (logoUrl) {
    const logo = await tryEmbedImage(pdf, logoUrl);
    if (logo) {
      const lw = 48;
      const lh = lw * (logo.height / logo.width);
      page.drawImage(logo, { x: margin, y: y - lh, width: lw, height: lh });
      textX = margin + lw + 12;
      topY = y - 4;
    }
  }
  page.drawText(sanitizeForWinAnsi(name), {
    x: textX,
    y: topY - 14,
    size: 14,
    font: fonts.bold,
    color: text,
  });
  let cy = topY - 28;
  if (profile?.company_phone) {
    page.drawText(sanitizeForWinAnsi(String(profile.company_phone)), {
      x: textX,
      y: cy,
      size: 9,
      font: fonts.regular,
      color: muted,
    });
    cy -= 12;
  }
  if (profile?.company_address) {
    page.drawText(sanitizeForWinAnsi(truncate(String(profile.company_address), 80)), {
      x: textX,
      y: cy,
      size: 9,
      font: fonts.regular,
      color: muted,
    });
    cy -= 12;
  }
  return Math.min(cy, y - 50);
}

function drawFooter(
  page: PDFPage,
  font: PDFFont,
  company: string,
  margin: number,
  color: ReturnType<typeof rgb>,
) {
  page.drawText(sanitizeForWinAnsi(`Generated with Everlumen · ${company}`), {
    x: margin,
    y: 24,
    size: 8,
    font,
    color,
  });
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function wrapCentered(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? current + " " + w : w;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function extractPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Per-image budget. Storage normally answers in well under a second, so this is
 * an upper bound on pathology, not a performance tuning knob.
 *
 * Without it a single stalled connection hangs the whole PDF request forever,
 * and this API runs as ONE Railway instance - so one wedged public share link
 * can occupy the process while every other customer waits behind it. `fetch`
 * has no default timeout in Node.
 */
const IMAGE_FETCH_TIMEOUT_MS = 15_000;

/**
 * Ceiling on a single embedded image.
 *
 * Every photo is embedded at full resolution and held in memory until the PDF
 * is serialised, so a report over a few hundred photos is an OOM waiting to
 * happen on a small instance. Skipping an absurdly large image loses one photo;
 * not skipping it loses the whole report.
 */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

async function tryEmbedImage(pdf: PDFDocument, url: string): Promise<PDFImage | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared && declared > MAX_IMAGE_BYTES) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_IMAGE_BYTES) return null;
    if (buf.length < 8) return null;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
      return await pdf.embedPng(buf);
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return await pdf.embedJpg(buf);
    try {
      return await pdf.embedJpg(buf);
    } catch {}
    try {
      return await pdf.embedPng(buf);
    } catch {}
    return null;
  } catch {
    return null;
  }
}
