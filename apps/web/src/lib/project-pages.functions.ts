import type { ReportMaking, SigningField } from "@everlumen/shared";
import { rpcOp } from "./everlumen-api";

export interface DocumentTreeFolder {
  id: string;
  name: string;
  /** The folder this one sits in. Absent from an API that predates subfolders. */
  parentId?: string | null;
  createdAt: string;
}
/**
 * Which of the project's lists a page belongs to.
 *
 * Decided on the server (apps/api/src/domains/projects/page-filing.ts) so the
 * Reports tab, the Documents tab and the tab counts can never disagree about
 * what a report is. Invoices are a Documents category, not a tab of their own.
 *
 * "daily_log" is in neither tab. The Reports tab holds the two outward-facing
 * artefacts - the AI Summary and the Report - and a Daily Log is the
 * technician's internal record, surfaced in the Capture flow where it is
 * written rather than filed among things a client sees.
 */
export type FilingBucket = "report" | "daily_log" | "invoice" | "document";

export interface DocumentTreePage {
  id: string;
  kind: "page";
  folderId: string | null;
  title: string;
  updatedAt: string;
  /** Document template this came from, for the blueprint badge. */
  sourceTemplateId: string | null;
  /**
   * Reports tab or Documents tab. Optional so a browser still holding the
   * previous bundle against a newer API, or the reverse, degrades to filing
   * everything under Documents instead of emptying both lists.
   */
  bucket?: FilingBucket;
  /** How it was written. Absent from an older API. */
  making?: ReportMaking;
  /** Somebody's own PDF with boxes on it. Absent from an older API. */
  isPdf?: boolean;
  /** Sent for signature: the role it waits on, or that it is signed. */
  signing?: { status: "out" | "completed" | "declined"; waitingFor: string | null } | null;
}
export interface DocumentTreeFile {
  id: string;
  kind: "file";
  folderId: string | null;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
}
export interface DocumentTree {
  /** False or absent until the API and database can both nest folders. */
  subfolders?: boolean;
  /** False or absent until the API and database can put boxes on a PDF. */
  pdfBoxes?: boolean;
  folders: DocumentTreeFolder[];
  pages: DocumentTreePage[];
  files: DocumentTreeFile[];
}

export interface ProjectPage {
  id: string;
  project_id: string;
  folder_id: string | null;
  title: string;
  content_html: string;
  header_html: string | null;
  footer_html: string | null;
  share_token: string;
  revoked_at: string | null;
  updated_at: string;
  /**
   * The document template this page was created from, bare uuid, or null for a
   * blank page and for the AI-generated kinds. What lets the editor offer to
   * update that template instead of only ever adding another one beside it.
   */
  sourceTemplateId: string | null;
  /**
   * Set when this is somebody's own PDF. `content_html` then holds its boxes
   * (packages/shared/src/pdf-boxes.ts) and these are the pages they sit on.
   */
  pdf?: PdfPages;
}

export interface PdfPages {
  pages: { width: number; height: number; url: string }[];
  /** Filed under Invoices: kept and shared, not signed. */
  invoice: boolean;
}

/** A report page on the all-projects Reports screen. */
export interface ReportPageSummary {
  id: string;
  projectId: string;
  projectName: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  shareToken: string;
  revokedAt: string | null;
}

export const listReportPages = rpcOp<Record<string, never>, { reports: ReportPageSummary[] }>(
  "listReportPages",
);

export const listProjectDocumentTree = rpcOp<{ projectId: string }, DocumentTree>(
  "listProjectDocumentTree",
);

export const createDocumentFolder = rpcOp<
  { projectId: string; name: string; parentId?: string | null },
  { folder: DocumentTreeFolder }
>("createDocumentFolder");

export const renameDocumentFolder = rpcOp<{ folderId: string; name: string }, { ok: true }>(
  "renameDocumentFolder",
);

export const moveDocumentFolder = rpcOp<
  { folderId: string; parentId: string | null },
  { ok: true }
>("moveDocumentFolder");

export const deleteDocumentFolder = rpcOp<{ folderId: string }, { ok: true }>(
  "deleteDocumentFolder",
);

export const moveDocument = rpcOp<
  { kind: "page" | "file"; id: string; folderId: string | null },
  { ok: true }
>("moveDocument");

export const createProjectPage = rpcOp<
  {
    projectId: string;
    folderId?: string | null;
    title?: string;
    template?: "daily_log" | "summary" | "blank";
  },
  { page: { id: string; title: string; content_html: string; updated_at: string } }
>("createProjectPage");

/** A PDF just uploaded, or one already in the project's files, made ready for boxes. */
export const createPdfPage = rpcOp<
  {
    projectId: string;
    folderId?: string | null;
    fileName?: string;
    uploadPath?: string;
    documentId?: string;
  },
  { page: { id: string; title: string; updated_at: string } }
>("createPdfPage");

export const getProjectPage = rpcOp<{ pageId: string }, { page: ProjectPage }>("getProjectPage");

export const updateProjectPage = rpcOp<
  {
    pageId: string;
    title?: string;
    contentHtml?: string;
    headerHtml?: string | null;
    footerHtml?: string | null;
    /**
     * The `updated_at` this client last saw. Send it and a save that would
     * overwrite someone else's concurrent edit is rejected with a 409 instead of
     * silently winning. Omit it to keep last-write-wins.
     */
    expectedUpdatedAt?: string;
  },
  { ok: true; updatedAt?: string }
>("updateProjectPage");

export const deleteProjectPage = rpcOp<{ pageId: string }, { ok: true }>("deleteProjectPage");

export const duplicateProjectPage = rpcOp<
  { pageId: string },
  { page: { id: string; title: string; updated_at: string } }
>("duplicateProjectPage");

export const generateProjectPage = rpcOp<
  {
    projectId: string;
    folderId?: string | null;
    /*
     * "summary" is intentionally absent: a Summary is filed under Walkthroughs
     * now (generateWalkthroughSummary), not as a project page. "daily_log" is
     * absent too, and for a different reason - nobody generates one by hand any
     * more; the capture flow writes it via `autoDailyLog` below. Both stay in
     * the server enum so existing pages and any direct RPC caller keep working.
     */
    template: "report";
    photoIds: string[];
    title?: string;
    /** Report only - the Daily Log is single-column by design. */
    photosPerPage?: 1 | 2 | 3 | 4;
  },
  { page: { id: string; title: string; updated_at: string }; aiFailed: string | null }
>("generateProjectPage", { idempotent: true });

/**
 * Every field a Daily Log needs to render, without opening the page.
 *
 * The client's ask was that the log be "a lightweight, always-available result
 * right there in the Capture flow", so the Capture-flow card shows the bullets
 * themselves. Reading `content_html` in the browser to find them would mean
 * shipping the whole document body to draw four lines of text.
 */
export interface DailyLogSummary {
  pageId: string;
  title: string;
  /**
   * When the log was started, as an absolute instant.
   *
   * There is no `day` field, and that is the point: "which calendar day is
   * this" has no server-side answer. The API runs in UTC, so a log started at
   * 6:30pm in California belongs to a day the server has already left. The
   * browser resolves this instant against its own clock instead.
   */
  createdAt: string;
  updatedAt: string;
  entries: string[];
  photoCount: number;
}

export interface AutoDailyLogResult extends Omit<DailyLogSummary, "createdAt"> {
  /** True when this call started today's log rather than appending to it. */
  created: boolean;
  aiFailed: string | null;
}

/**
 * Append a finished capture session to today's Daily Log, creating it on the
 * day's first session.
 *
 * `tzOffsetMinutes` decides what "today" means and is not optional in practice:
 * without it the server groups on its own UTC day, which merges an evening job
 * and the next morning's into one log for anyone west of Greenwich.
 *
 * Idempotent so a retried upload cannot log the same session twice.
 */
export const autoDailyLog = rpcOp<
  {
    projectId: string;
    photoIds: string[];
    source?: "camera" | "upload";
    tzOffsetMinutes?: number;
  },
  AutoDailyLogResult
>("autoDailyLog", { idempotent: true });

export const listProjectDailyLogs = rpcOp<{ projectId: string }, DailyLogSummary[]>(
  "listProjectDailyLogs",
);

export interface DocumentTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  /** Trade grouping for built-ins ("Field Reports", …); null for team templates. */
  category: string | null;
  isExample: boolean;
  /** The project tab its documents land in. Absent from an older API. */
  filesUnder?: "report" | "invoice" | "document";
  fields: string[];
  updatedAt: string;
  /** Somebody's own PDF with boxes on it. */
  isPdf?: boolean;
}

export const listDocumentTemplates = rpcOp<undefined, { templates: DocumentTemplateSummary[] }>(
  "listDocumentTemplates",
);

export const getDocumentTemplate = rpcOp<
  { templateId: string },
  { id: string; name: string; html: string; fields: string[]; isPdf?: boolean }
>("getDocumentTemplate");

/** Where an empty field's value would come from, so the input can say so. */
export type TemplateFieldSource = "auto" | "settings" | "manual";

export interface TemplateFieldPreview {
  token: string;
  label: string;
  /** Resolved from the project/company. null means it has to be typed in. */
  value: string | null;
  source: TemplateFieldSource;
}

export const previewDocumentTemplate = rpcOp<
  { templateId: string; projectId: string },
  {
    id: string;
    name: string;
    html: string;
    isPdf?: boolean;
    fields: TemplateFieldPreview[];
    /**
     * The project's name and the template's, already numbered past anything the
     * project holds. The template's own name alone is what used to be stored,
     * and it said nothing about which job the document belonged to.
     */
    suggestedTitle: string;
  }
>("previewDocumentTemplate");

export const createPageFromTemplate = rpcOp<
  {
    projectId: string;
    templateId: string;
    folderId?: string | null;
    /** Omitted lets the server name it after the project and the template. */
    title?: string;
    resolveTokens?: boolean;
    /** Values for the fields the project cannot fill in by itself, keyed by token. */
    values?: Record<string, string>;
  },
  { page: { id: string; title: string; updated_at: string } }
>("createPageFromTemplate");

export const savePageAsTemplate = rpcOp<
  { pageId: string; name: string; replace?: boolean },
  { template: { id: string; name: string } }
>("savePageAsTemplate");

/** Folds this document's layout back into the template it was created from. */
export const updateTemplateFromPage = rpcOp<
  { pageId: string },
  { template: { id: string; name: string } }
>("updateTemplateFromPage");

export const setProjectPageShare = rpcOp<
  { pageId: string; enable: boolean },
  { shareToken: string }
>("setProjectPageShare");

export interface PublicProjectPage {
  status: "ok" | "not_found" | "revoked";
  page: {
    title: string;
    contentHtml: string;
    headerHtml: string | null;
    footerHtml: string | null;
    updatedAt: string;
    /** The pages of a PDF, to be shown without a document's margins or title. */
    isPdf?: boolean;
  } | null;
}
export const getPublicProjectPage = rpcOp<{ token: string }, PublicProjectPage>(
  "getPublicProjectPage",
);

export const generatePagePdf = rpcOp<{ pageId: string }, { pdfBase64: string; filename: string }>(
  "generatePagePdf",
  { idempotent: true },
);

export const getPublicProjectPagePdf = rpcOp<
  { token: string },
  { pdfBase64: string; filename: string }
>("getPublicProjectPagePdf");

/**
 * The AI report, from the whole job or from picked photos. Opens in the report
 * builder, like one written from a walkthrough.
 */
export const generateFullReport = rpcOp<
  { projectId: string; photoIds?: string[]; photosPerPage?: 1 | 2 | 3 | 4 },
  { reportId: string; aiFailed: string | null; photoCount: number }
>("generateFullReport", { idempotent: true });

// ============================================================
// Send for signature
// ============================================================

export interface PageSigner {
  id: string;
  role: string;
  name: string;
  email: string;
  status: "waiting" | "sent" | "viewed" | "signed" | "declined";
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  declineReason: string | null;
}

export interface PageSigning {
  id: string;
  status: "out" | "completed" | "declined" | "cancelled";
  sentAt: string;
  completedAt: string | null;
  signers: PageSigner[];
}

export const getPageSigning = rpcOp<
  { pageId: string },
  { available: boolean; signing: PageSigning | null }
>("getPageSigning");

export const sendForSignature = rpcOp<
  {
    pageId: string;
    message?: string;
    signers: { role: string; name: string; email: string }[];
  },
  { id: string }
>("sendForSignature", { idempotent: true });

export const remindSigner = rpcOp<{ signingId: string }, { ok: true; email: string }>(
  "remindSigner",
);

export const cancelSigning = rpcOp<{ signingId: string }, { ok: true }>("cancelSigning");

export const getSignedPdf = rpcOp<{ signingId: string }, { pdfBase64: string; filename: string }>(
  "getSignedPdf",
);

/** What a signer's private link shows. No account: the token is the key. */
export interface SigningView {
  status: "not_found" | "cancelled" | "declined" | "waiting" | "ready" | "signed" | "completed";
  title?: string;
  senderName?: string;
  signerName?: string;
  role?: string;
  message?: string | null;
  contentHtml?: string;
  headerHtml?: string | null;
  footerHtml?: string | null;
  isPdf?: boolean;
  fields?: SigningField[];
  consent?: string;
}

export const getSigning = rpcOp<{ token: string }, SigningView>("getSigning");

export const signDocument = rpcOp<
  { token: string; name: string; agreed: true; answers: Record<string, string> },
  { status: "signed" | "completed" }
>("signDocument");

export const declineSigning = rpcOp<{ token: string; reason?: string }, { ok: true }>(
  "declineSigning",
);

export const getSigningPdf = rpcOp<{ token: string }, { pdfBase64: string; filename: string }>(
  "getSigningPdf",
);
