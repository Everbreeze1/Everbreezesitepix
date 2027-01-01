import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/everlumen/client";
import { useAuth } from "@/hooks/use-auth";
import { useConfirm } from "@/hooks/use-confirm";
import { useIsMobile } from "@/hooks/use-mobile";
import { useProfile } from "@/hooks/use-profile";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/EmptyState";
import { HelpTip } from "@/components/HelpTip";
import { SURFACE_BUTTON, SURFACE_CARD_INTERACTIVE } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { REFERENCE_MONO } from "@/components/ui/reference";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import { TextStyle, FontFamily, FontSize } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import { Highlight } from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import LinkExtension from "@tiptap/extension-link";
import TextAlign from "@tiptap/extension-text-align";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import { ProjectImage } from "@/lib/tiptap-project-image";
import { Spacer } from "@/lib/tiptap-spacer";
import { CheckField, FillField, MergeToken } from "@/lib/tiptap-fill-field";
import {
  FormFieldCard,
  AddTile,
  FormFieldPicker,
  stepPastSelectedNode,
} from "@/features/projects/components/FormFieldMenu";
import { DocumentToolbar } from "@/features/projects/components/DocumentToolbar";
import { BlankHint } from "@/lib/tiptap-blank-hint";
import { TemplateToken, pillsToTokens, tokensToPills } from "@/lib/tiptap-template-token";
import { Pagination, documentHeading, refreshPagination } from "@/lib/tiptap-pagination";
import {
  changeOrderSectionHtml,
  COMPANY_FEED_STATUS,
  completionSectionHtml,
  INITIALS_SLOT_SRC,
  SIGNATURE_PANEL_HTML,
  SIGNATURE_SLOT_SRC,
} from "@everlumen/shared";
import { photoRowHtml } from "@/lib/tiptap-photo-slot";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  FileText,
  Loader2,
  Plus,
  Trash2,
  Pencil,
  Archive,
  ArchiveRestore,
  Copy,
  Eye,
  Sparkles,
  FileSignature,
  FileCheck2,
  Newspaper,
  Footprints,
  ClipboardList,
  Download,
  ChevronDown,
  ArrowLeft,
  Check,
  LayoutTemplate,
  FilePlus2,
  MoreHorizontal,
  Monitor,
  X,
  AlertCircle,
  Heading as HeadingIcon,
  Image as ImageIcon,
  ListChecks,
  ListOrdered,
  Table as TableIcon,
} from "lucide-react";
import { toast } from "sonner";
import { getDocumentTemplate } from "@/lib/project-pages.functions";
import { UseTemplateDialog } from "@/features/projects/components/UseTemplateDialog";
import { TemplateAiPanel, useTemplateAi } from "@/features/settings/components/TemplateAiPanel";
import { TableBar, TableSizePicker } from "@/features/settings/components/TableControls";
import { tableHtml } from "@/lib/template-table";
import { ReportTemplatesManager } from "@/features/settings/components/ReportTemplatesManager";
import {
  DocumentTemplateWizard,
  type DocumentWizardPayload,
} from "@/features/settings/components/DocumentTemplateWizard";
import {
  CATEGORY_ORDER,
  GENERAL_CATEGORY,
  categoryIcon,
  makeCategoryRank,
} from "@/lib/template-categories";
import { useCompanySetup } from "@/hooks/use-company-setup";
import { nextCopyName } from "@/lib/duplicate-name";
import { tradeCategoryFor } from "@everlumen/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
/**
 * The starting layouts "New template" offers.
 *
 * Rows written before a given rewrite can hold a style this union has dropped
 * ("sitelog_basic" and friends, which were the three sample-site-log bodies).
 * Nothing breaks: `parseBody` casts whatever is stored, and every lookup here
 * falls back to `STYLE_PRESETS[0]`.
 */
type DocStyle = "report" | "letter" | "checklist" | "memo" | "walkthrough" | "sitelog";

/** Where pages made from a template file. Mirrors the API's FilingBucket. */
type FilingBucket = "report" | "invoice" | "document";

const FILING_META: Record<FilingBucket, { label: string; hint: string }> = {
  report: { label: "Reports", hint: "Lands in the project's Reports tab" },
  invoice: { label: "Invoices", hint: "Lands in Documents, filed as an invoice" },
  document: { label: "Documents", hint: "Lands in the project's Documents tab" },
};

/** Tinted badge per document style - the mockup's `.type-badge`. */
const TYPE_BADGE_TINT: Record<DocStyle, string> = {
  report: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300",
  letter: "bg-violet-100 text-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
  checklist: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  memo: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  walkthrough: "bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  sitelog: "bg-stone-100 text-stone-700 dark:bg-stone-900/40 dark:text-stone-300",
};

export interface DocumentTemplate {
  id: string;
  team_id: string | null;
  created_by: string;
  name: string;
  body: any;
  fields: string[];
  archived: boolean;
  created_at: string;
  updated_at: string;
}

interface DocBody {
  style: DocStyle;
  html: string;
  description?: string;
  /**
   * The trade this document belongs to - "HVAC", "Plumbing", and the rest of
   * @/lib/template-categories. Built-ins are seeded with one; a team's own
   * template has one only if its author picked a trade, and reads as General
   * until they do.
   */
  category?: string;
  /**
   * Which project tab pages made from this template land in.
   *
   * Defaults to "report", which is what all but a handful of templates in this
   * product are - the library is site visit reports, condition surveys, punch
   * lists. `style` cannot carry this: every seeded template is `style: 'report'`,
   * so it is a constant. The server reads the same field; see
   * apps/api/src/domains/projects/page-filing.ts.
   */
  filesUnder?: FilingBucket;
  /**
   * The built-in this row is the company's version of, by id.
   *
   * Set when Edit is pressed on an example: those are shared with every company
   * and RLS refuses the write, so editing one has to produce a row of the team's
   * own. Recording which built-in it replaces is what keeps that from being
   * visible as duplication - `shadowedExamples` hides the example behind it, so
   * the library holds one card for the document either way.
   *
   * Stored in `body` rather than a column of its own: `body` is jsonb, so this
   * needed no migration, and nothing outside the two places that read it has to
   * know the key exists.
   */
  copiedFrom?: string;
}

/** The editor dialog's working copy, before it is written back to the row. */
interface EditorState {
  template: DocumentTemplate | null;
  name: string;
  body: DocBody;
  /**
   * This row was created by "Make an editable copy" for the edit currently on
   * screen, and has never been saved.
   *
   * A copy that is closed without a save is deleted again rather than left in
   * the grid - see `closeEditor`. Every stray "(copy)" card the client reported
   * arrived the same way: the old Duplicate button inserted a byte-identical row
   * and toasted, so a click made out of curiosity left a permanent card behind.
   */
  fresh?: boolean;
  /** Stays true once saved: this row did not exist before the editor opened. */
  copied?: boolean;
  /**
   * The name and body as they were the moment the editor opened.
   *
   * The only reliable answer to "has this been edited yet". Comparing against
   * `template.body` does not work: `openForEdit` loads the html back through
   * the API sanitiser, so the string in hand differs from the column it came
   * from before anybody has touched anything, and every close would ask.
   */
  original: { name: string; html: string; category?: string };
}

interface Props {
  teamId: string | null;
  canManage: boolean;
  /** Which half of the merged Documents tab (the mockup's two sub-tabs). */
  initialTab?: "documents" | "reports";
}

// ---------------------------------------------------------------------------
// Placeholders + style presets
// ---------------------------------------------------------------------------
const PLACEHOLDERS: { token: string; label: string; group: string }[] = [
  { token: "project_name", label: "Project name", group: "Project" },
  { token: "project_address", label: "Project address", group: "Project" },
  { token: "project_number", label: "Project number", group: "Project" },
  { token: "client_name", label: "Client name", group: "Project" },
  { token: "client_contact", label: "Client contact", group: "Project" },
  { token: "date", label: "Date", group: "General" },
  { token: "prepared_by", label: "Prepared by", group: "General" },
  // Labels match apps/api/.../pages.ts PLACEHOLDER_LABELS: the same field is
  // named to the author here and to the reader in the document itself.
  //
  // The token has to match too. This chip used to insert a merge tag named
  // prepared_by_title under a label reading "Job title", so the raw template
  // disagreed with the panel that wrote it, and anyone reading the HTML
  // afterwards had to work out whether the two were the same field. The old
  // spelling still resolves - see PLACEHOLDER_LABELS in apps/api - so every
  // template already written keeps working; it is simply not what a new one
  // gets any more.
  { token: "job_title", label: "Job title", group: "General" },
  { token: "weather", label: "Weather", group: "General" },
  { token: "company_name", label: "Company name", group: "Company" },
  { token: "company_address", label: "Company address", group: "Company" },
  { token: "company_phone", label: "Company phone", group: "Company" },
];
type Placeholder = (typeof PLACEHOLDERS)[number];

// Relevant placeholder tokens per template style, in preferred order.
const RELEVANT_BY_STYLE: Record<string, string[]> = {
  report: ["project_name", "project_address", "date", "prepared_by", "job_title", "company_name"],
  letter: [
    "date",
    "client_name",
    "client_contact",
    "project_address",
    "project_name",
    "prepared_by",
    "job_title",
    "company_name",
  ],
  checklist: ["project_name", "date", "prepared_by"],
  memo: ["date", "client_name", "prepared_by", "project_name", "company_name"],
  walkthrough: [
    "project_name",
    "project_address",
    "date",
    "weather",
    "prepared_by",
    "job_title",
    "client_name",
  ],
  sitelog: [
    "project_name",
    "project_address",
    "project_number",
    "date",
    "weather",
    "prepared_by",
    "job_title",
    "company_name",
  ],
};

function getRelevantPlaceholders(style: string, detected: string[]): Placeholder[] {
  const preferred = RELEVANT_BY_STYLE[style] ?? RELEVANT_BY_STYLE.report;
  const merged = Array.from(new Set([...(detected ?? []), ...preferred]));
  return merged
    .map((t) => PLACEHOLDERS.find((p) => p.token === t))
    .filter((p): p is Placeholder => Boolean(p));
}

/**
 * The side panel's field list: the ones the document already uses first, then
 * the ones this kind of template usually needs, one entry per label. Two
 * tokens can share a label - the legacy `{{company}}` and `{{company_name}}`
 * are both "Company name" - and listing it twice only looked like a mistake.
 */
function sidePanelTokens(relevant: Placeholder[], detected: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of [...detected, ...relevant.map((p) => p.token)]) {
    const label = tokenLabel(token).trim().toLowerCase();
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(token);
  }
  return out;
}

/*
 * Photo slots, byte-identical to the ones the seeded library ships (see
 * supabase/migrations/*_document_templates_*_seed.sql).
 *
 * `isPhotoSlot` in the project page editor keys off the `data:image/svg+xml`
 * src, so a slot written here is the same tap-to-fill target as a slot that
 * came out of SQL. Written out in full rather than built by a helper because
 * tests/document-template-library.test.ts reads these bodies out of this file
 * as text, and a function call is not something it can evaluate.
 */
const PHOTO_SLOT =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20width%3D'240'%20height%3D'260'%3E%3Crect%20x%3D'0.5'%20y%3D'0.5'%20width%3D'239'%20height%3D'259'%20rx%3D'8'%20fill%3D'rgb(246%2C247%2C249)'%20stroke%3D'rgb(199%2C205%2C214)'%20stroke-dasharray%3D'6%205'%2F%3E%3Ctext%20x%3D'120'%20y%3D'124'%20font-family%3D'sans-serif'%20font-size%3D'13'%20font-weight%3D'700'%20fill%3D'rgb(100%2C108%2C124)'%20text-anchor%3D'middle'%3EPhoto%3C%2Ftext%3E%3Ctext%20x%3D'120'%20y%3D'144'%20font-family%3D'sans-serif'%20font-size%3D'11'%20fill%3D'rgb(150%2C158%2C172)'%20text-anchor%3D'middle'%3ETap%20to%20add%20photo%3C%2Ftext%3E%3C%2Fsvg%3E";
const PHOTO_SLOT_BEFORE =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20width%3D'240'%20height%3D'260'%3E%3Crect%20x%3D'0.5'%20y%3D'0.5'%20width%3D'239'%20height%3D'259'%20rx%3D'8'%20fill%3D'rgb(246%2C247%2C249)'%20stroke%3D'rgb(199%2C205%2C214)'%20stroke-dasharray%3D'6%205'%2F%3E%3Ctext%20x%3D'120'%20y%3D'124'%20font-family%3D'sans-serif'%20font-size%3D'13'%20font-weight%3D'700'%20fill%3D'rgb(100%2C108%2C124)'%20text-anchor%3D'middle'%3EBefore%3C%2Ftext%3E%3Ctext%20x%3D'120'%20y%3D'144'%20font-family%3D'sans-serif'%20font-size%3D'11'%20fill%3D'rgb(150%2C158%2C172)'%20text-anchor%3D'middle'%3ETap%20to%20add%20photo%3C%2Ftext%3E%3C%2Fsvg%3E";
const PHOTO_SLOT_AFTER =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20width%3D'240'%20height%3D'260'%3E%3Crect%20x%3D'0.5'%20y%3D'0.5'%20width%3D'239'%20height%3D'259'%20rx%3D'8'%20fill%3D'rgb(246%2C247%2C249)'%20stroke%3D'rgb(199%2C205%2C214)'%20stroke-dasharray%3D'6%205'%2F%3E%3Ctext%20x%3D'120'%20y%3D'124'%20font-family%3D'sans-serif'%20font-size%3D'13'%20font-weight%3D'700'%20fill%3D'rgb(100%2C108%2C124)'%20text-anchor%3D'middle'%3EAfter%3C%2Ftext%3E%3Ctext%20x%3D'120'%20y%3D'144'%20font-family%3D'sans-serif'%20font-size%3D'11'%20fill%3D'rgb(150%2C158%2C172)'%20text-anchor%3D'middle'%3ETap%20to%20add%20photo%3C%2Ftext%3E%3C%2Fsvg%3E";
const PHOTO_SLOT_WIDE =
  "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20width%3D'720'%20height%3D'300'%3E%3Crect%20x%3D'0.5'%20y%3D'0.5'%20width%3D'719'%20height%3D'299'%20rx%3D'8'%20fill%3D'rgb(246%2C247%2C249)'%20stroke%3D'rgb(199%2C205%2C214)'%20stroke-dasharray%3D'6%205'%2F%3E%3Ctext%20x%3D'360'%20y%3D'144'%20font-family%3D'sans-serif'%20font-size%3D'13'%20font-weight%3D'700'%20fill%3D'rgb(100%2C108%2C124)'%20text-anchor%3D'middle'%3EPhoto%3C%2Ftext%3E%3Ctext%20x%3D'360'%20y%3D'164'%20font-family%3D'sans-serif'%20font-size%3D'11'%20fill%3D'rgb(150%2C158%2C172)'%20text-anchor%3D'middle'%3ETap%20to%20add%20photo%3C%2Ftext%3E%3C%2Fsvg%3E";

/**
 * The layouts behind "New template".
 *
 * These are held to the same standard as the seeded library, and the reason is
 * a client's words about this exact screen: the built-ins "look nice and
 * editable" while the templates a team owns "are terrible". Both sets sit in
 * one grid, so the difference was the whole impression of the page.
 *
 * The old bodies were a run of bare headings over `<ul>` bullets. The library
 * next to them opens with a titled cover line, states the job in a key/value
 * table, and lays out grids to fill and photo slots to tap. What follows is
 * that same shape, so a team's own first template arrives looking like the
 * library it sits beside rather than like a draft of it.
 *
 * The house style, matched deliberately:
 *   - `<h1>` naming the document, then the project line, then a grey meta line;
 *   - `<hr>`, then a key/value table for the facts about the visit;
 *   - grey italic guidance above a section, never filler prose inside it;
 *   - `[Bracketed prompts]` in cells, which `bracketsToFillFields` turns into
 *     click-to-type blanks when the document is created;
 *   - photo slots and a sign-off table where the document is one someone hands
 *     over.
 *
 * No newlines inside a `<table>`: the HTML parser foster-parents stray text out
 * of table markup, which quietly relocates it above the table.
 */
const STYLE_PRESETS: {
  key: DocStyle;
  label: string;
  icon: typeof FileText;
  description: string;
  html: string;
}[] = [
  {
    key: "report",
    label: "Report",
    icon: Newspaper,
    description: "Findings and recommendations, with photos and a sign-off.",
    html: `<h1>Field Report</h1>
<p><strong>{{project_name}}</strong> &nbsp;·&nbsp; {{project_address}}</p>
<p><span style="color: rgb(120,128,142)">{{date}} &nbsp;·&nbsp; Prepared by {{prepared_by}} &nbsp;·&nbsp; {{company_name}}</span></p>
<hr>
<table><tbody><tr><th><p>Report #</p></th><td><p>[Report #]</p></td></tr><tr><th><p>Visit type</p></th><td><p>[Routine / callout / follow-up]</p></td></tr><tr><th><p>Site contact</p></th><td><p>[Name and number]</p></td></tr><tr><th><p>Weather</p></th><td><p>{{weather}}</p></td></tr></tbody></table>
<h2>Overview</h2>
<p><em><span style="color: rgb(140,148,162)">Why you were on site, who you met, and the overall condition.</span></em></p>
<p></p>
<h2>What we found</h2>
<table><tbody><tr><th><p>Location</p></th><th><p>What we found</p></th><th><p>Priority</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<p><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Finding 1"><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Finding 2"><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Finding 3"></p>
<h2>Recommendations</h2>
<table><tbody><tr><th><p>#</p></th><th><p>What should happen</p></th><th><p>Owner</p></th><th><p>By when</p></th></tr><tr><td><p>1</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p>2</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p>3</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<hr>
<h2>Sign-off</h2>
<table><tbody><tr><th><p></p></th><th><p>Name</p></th><th><p>Date</p></th><th><p>Signature</p></th></tr><tr><td><p><strong>Prepared by</strong></p></td><td><p>{{prepared_by}}</p></td><td><p>{{date}}</p></td><td><p></p></td></tr><tr><td><p><strong>Client</strong></p></td><td><p>{{client_name}}</p></td><td><p></p></td><td><p></p></td></tr></tbody></table>`,
  },
  {
    key: "letter",
    label: "Letter",
    icon: FileSignature,
    description: "Letterhead, the ask set out in a table, and a signature block.",
    html: `<p><span style="color: rgb(120,128,142)">{{company_name}} &nbsp;·&nbsp; {{company_address}} &nbsp;·&nbsp; {{company_phone}}</span></p>
<hr>
<p>{{date}}</p>
<p><strong>{{client_name}}</strong><br>{{client_contact}}<br>{{project_address}}</p>
<p><strong>Re: {{project_name}}</strong></p>
<p>Dear {{client_name}},</p>
<p><em><span style="color: rgb(140,148,162)">One line on why you are writing, then the detail below.</span></em></p>
<p>[Why you are writing]</p>
<p></p>
<h2>What we are asking for</h2>
<table><tbody><tr><th><p>Item</p></th><th><p>Detail</p></th><th><p>By when</p></th></tr><tr><td><p>[Item]</p></td><td><p>[Detail]</p></td><td><p>[Date]</p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<p>Please come back to us with anything you need from our side.</p>
<p>Sincerely,</p>
<p>{{prepared_by}}<br>{{job_title}}<br>{{company_name}}</p>`,
  },
  {
    key: "checklist",
    label: "Checklist summary",
    icon: FileCheck2,
    description: "Tick boxes for what was done, a table for what is still open.",
    html: `<h1>Checklist Summary</h1>
<p><strong>{{project_name}}</strong> &nbsp;·&nbsp; {{project_address}}</p>
<p><span style="color: rgb(120,128,142)">{{date}} &nbsp;·&nbsp; Completed by {{prepared_by}} &nbsp;·&nbsp; {{company_name}}</span></p>
<hr>
<h2>Completed</h2>
<p><em><span style="color: rgb(140,148,162)">Tick what was done. Add a line for anything the list did not cover.</span></em></p>
<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>[First item]</p></li><li data-type="taskItem" data-checked="false"><p>[Second item]</p></li><li data-type="taskItem" data-checked="false"><p>[Third item]</p></li><li data-type="taskItem" data-checked="false"><p>[Fourth item]</p></li></ul>
<p><img src="${PHOTO_SLOT}" width="48%" height="260" alt="Work completed"><img src="${PHOTO_SLOT}" width="48%" height="260" alt="Work completed"></p>
<h2>Still open</h2>
<table><tbody><tr><th><p>Item</p></th><th><p>Why it is open</p></th><th><p>Owner</p></th><th><p>By when</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<hr>
<p><span style="color: rgb(120,128,142)">Signed {{prepared_by}}, {{job_title}} &nbsp;·&nbsp; {{date}}</span></p>`,
  },
  {
    key: "memo",
    label: "Memo",
    icon: FileText,
    description: "Short internal note with a header block and an action list.",
    html: `<h1>Memorandum</h1>
<table><tbody><tr><th><p>To</p></th><td><p>{{client_name}}</p></td></tr><tr><th><p>From</p></th><td><p>{{prepared_by}}, {{job_title}}</p></td></tr><tr><th><p>Date</p></th><td><p>{{date}}</p></td></tr><tr><th><p>Re</p></th><td><p>{{project_name}}</p></td></tr></tbody></table>
<hr>
<p><em><span style="color: rgb(140,148,162)">Lead with the decision or the ask. Detail underneath it.</span></em></p>
<p>[The point of this memo]</p>
<p></p>
<h2>Actions</h2>
<table><tbody><tr><th><p>Action</p></th><th><p>Owner</p></th><th><p>By when</p></th></tr><tr><td><p>[Action]</p></td><td><p>[Owner]</p></td><td><p>[Date]</p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>`,
  },
  {
    key: "walkthrough",
    label: "Walkthrough report",
    icon: Footprints,
    description: "Area-by-area observations with before and after photos.",
    html: `<h1>Walkthrough Report</h1>
<p><strong>{{project_name}}</strong> &nbsp;·&nbsp; {{project_address}}</p>
<p><span style="color: rgb(120,128,142)">{{date}} &nbsp;·&nbsp; Led by {{prepared_by}} &nbsp;·&nbsp; {{company_name}}</span></p>
<hr>
<table><tbody><tr><th><p>Project #</p></th><td><p>{{project_number}}</p></td></tr><tr><th><p>Weather</p></th><td><p>{{weather}}</p></td></tr><tr><th><p>Purpose</p></th><td><p>[Progress / handover / snag review]</p></td></tr></tbody></table>
<h2>Attendees</h2>
<table><tbody><tr><th><p>Name</p></th><th><p>Role</p></th><th><p>Company</p></th></tr><tr><td><p>{{prepared_by}}</p></td><td><p>{{job_title}}</p></td><td><p>{{company_name}}</p></td></tr><tr><td><p>{{client_name}}</p></td><td><p>[Role]</p></td><td><p>[Company]</p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<h2>Area 1</h2>
<p><em><span style="color: rgb(140,148,162)">Name the area, then what you saw and whether it is on track.</span></em></p>
<table><tbody><tr><th><p>Area</p></th><td><p>[Area]</p></td></tr><tr><th><p>Observation</p></th><td><p>[What was seen]</p></td></tr><tr><th><p>Status</p></th><td><p>[On track / delayed / needs attention]</p></td></tr></tbody></table>
<p><img src="${PHOTO_SLOT_BEFORE}" width="48%" height="260" alt="Area 1 before"><img src="${PHOTO_SLOT_AFTER}" width="48%" height="260" alt="Area 1 after"></p>
<h2>Area 2</h2>
<table><tbody><tr><th><p>Area</p></th><td><p>[Area]</p></td></tr><tr><th><p>Observation</p></th><td><p>[What was seen]</p></td></tr><tr><th><p>Status</p></th><td><p>[On track / delayed / needs attention]</p></td></tr></tbody></table>
<p><img src="${PHOTO_SLOT_BEFORE}" width="48%" height="260" alt="Area 2 before"><img src="${PHOTO_SLOT_AFTER}" width="48%" height="260" alt="Area 2 after"></p>
<h2>Action items</h2>
<table><tbody><tr><th><p>#</p></th><th><p>Action</p></th><th><p>Owner</p></th><th><p>By when</p></th></tr><tr><td><p>1</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p>2</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p>3</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<h2>Next walkthrough</h2>
<table><tbody><tr><th><p>Date</p></th><td><p>[Date]</p></td></tr><tr><th><p>Focus</p></th><td><p>[Areas to cover next]</p></td></tr></tbody></table>
<hr>
<p><span style="color: rgb(120,128,142)">Signed {{prepared_by}} &nbsp;·&nbsp; {{date}}</span></p>`,
  },
  {
    key: "sitelog",
    label: "Site log",
    icon: ClipboardList,
    description: "Daily record of crew, deliveries, progress, delays and photos.",
    html: `<h1>Daily Site Log</h1>
<p><strong>{{project_name}}</strong> &nbsp;·&nbsp; {{project_address}}</p>
<p><span style="color: rgb(120,128,142)">{{date}} &nbsp;·&nbsp; Prepared by {{prepared_by}} &nbsp;·&nbsp; {{company_name}}</span></p>
<hr>
<table><tbody><tr><th><p>Project #</p></th><td><p>{{project_number}}</p></td></tr><tr><th><p>Weather</p></th><td><p>{{weather}}</p></td></tr><tr><th><p>Hours on site</p></th><td><p>[Start and finish]</p></td></tr><tr><th><p>Supervisor</p></th><td><p>[Name]</p></td></tr></tbody></table>
<h2>Crew on site</h2>
<table><tbody><tr><th><p>Trade</p></th><th><p>Company</p></th><th><p>Headcount</p></th><th><p>Hours</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<h2>Work performed</h2>
<table><tbody><tr><th><p>Area</p></th><th><p>What was done</p></th><th><p>% done</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<p><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Progress 1"><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Progress 2"><img src="${PHOTO_SLOT}" width="32%" height="260" alt="Progress 3"></p>
<h2>Deliveries and equipment</h2>
<table><tbody><tr><th><p>Time</p></th><th><p>Item</p></th><th><p>Qty</p></th><th><p>Received by</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<h2>Delays, issues and safety</h2>
<p><em><span style="color: rgb(140,148,162)">Anything that cost time, and who was told about it.</span></em></p>
<table><tbody><tr><th><p>Issue</p></th><th><p>Raised with</p></th><th><p>Time lost</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>
<p><img src="${PHOTO_SLOT_WIDE}" width="100%" height="300" alt="Site conditions"></p>
<h2>Plan for tomorrow</h2>
<table><tbody><tr><th><p>Priority</p></th><th><p>Trade responsible</p></th></tr><tr><td><p>[Task]</p></td><td><p>[Trade]</p></td></tr><tr><td><p></p></td><td><p></p></td></tr></tbody></table>
<hr>
<p><span style="color: rgb(120,128,142)">Signed {{prepared_by}}, {{job_title}} &nbsp;·&nbsp; {{date}}</span></p>`,
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseBody(raw: any): DocBody {
  if (raw && typeof raw === "object" && typeof raw.html === "string") {
    return {
      style: (raw.style as DocStyle) ?? "report",
      html: raw.html,
      description: raw.description ?? "",
      category: typeof raw.category === "string" && raw.category ? raw.category : undefined,
      filesUnder:
        raw.filesUnder === "invoice" || raw.filesUnder === "document" ? raw.filesUnder : "report",
      copiedFrom: typeof raw.copiedFrom === "string" && raw.copiedFrom ? raw.copiedFrom : undefined,
    };
  }
  return { style: "report", html: "", description: "", filesUnder: "report" };
}

/** The section heading a template files under. Same key the picker groups by. */
function templateCategory(t: DocumentTemplate): string {
  return parseBody(t.body).category ?? GENERAL_CATEGORY;
}

function extractFields(html: string): string[] {
  const set = new Set<string>();
  const re = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) set.add(m[1].toLowerCase());
  return Array.from(set).sort();
}

/*
 * Letter, in inches, and the ONE place either surface gets it from.
 *
 * "we need a clear indication of where the page break is when we Edit these
 * templates. when I edit them I export and the page breaks the paragraph or
 * photo set up."
 *
 * A guide line is only worth drawing if it is telling the truth, and it could
 * not be before: the editor laid the document out in a 48rem column at 15px
 * with 3.5rem of padding, while the export used a 0.85in margin at 12pt. Two
 * different column widths wrap text in two different places, so there was no
 * honest answer to "where does page 2 start" to draw.
 *
 * These numbers are now the editor's paper AND the export's @page, so a line
 * in the editor is a line on the paper. 0.75in matches the margin the API's
 * PDF renderer uses (MARGIN = 54pt in apps/api/.../page-pdf.ts), so the two
 * exports agree on the column as well.
 *
 * CSS treats 1in as exactly 96px regardless of the screen, which is what makes
 * the arithmetic below safe to do in either unit.
 */
const PAGE_IN = { width: 8.5, height: 11, margin: 0.75 };
/** The printable box: what actually holds content once the margins are off. */
const CONTENT_IN = {
  width: PAGE_IN.width - PAGE_IN.margin * 2,
  height: PAGE_IN.height - PAGE_IN.margin * 2,
};
const PX_PER_IN = 96;
const PAGE_CONTENT_PX = CONTENT_IN.height * PX_PER_IN;
/** The running header on pages two onward (document name, page number). */
const PAGE_HEADER_PX = 40;

/**
 * The typography the editor, the preview and the export all share.
 *
 * Everything is in `em` off a 12pt base so there is one size to change and the
 * three surfaces cannot drift apart again. Previously the export restated all
 * of it in points, slightly differently, and shipped no table rules at all -
 * so a template built out of tables, which most of the built-ins are, exported
 * borderless.
 *
 * The same sans the rest of the app and the project page editor use, and close
 * to the Helvetica the API's PDF is set in. It was a serif here only, so a
 * template was written in one typeface and came out in another.
 */
const DOC_TYPOGRAPHY = `
  font-family: "Work Sans", Helvetica, Arial, sans-serif;
  font-size: 12pt;
  line-height: 1.6;
`;

/** The print window is a bare document, so it has to ask for the typeface. */
const PRINT_FONT_HREF =
  "https://fonts.googleapis.com/css2?family=Work+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700&display=swap";

const SAMPLE: Record<string, string> = {
  project_name: "Sample project",
  project_address: "123 Sample Street",
  project_number: "PRJ-00001",
  client_name: "Sample client",
  client_contact: "client@example.com",
  date: new Date().toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }),
  prepared_by: "Sample author",
  job_title: "Project Manager",
  prepared_by_title: "Project Manager",
  weather: "Clear, mild",
  company: "Your Company",
  company_name: "Your Company",
  company_address: "Company address",
  company_phone: "(555) 000-0000",
};

function fillPreview(
  html: string,
  mode: "sample" | "token" = "sample",
  overrides: Record<string, string> = {},
): string {
  return html.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, k) => {
    const token = k.toLowerCase();
    const label = LABEL_BY_TOKEN[token] ?? token.replace(/_/g, " ");
    if (mode === "token") {
      return `<span class="doc-chip doc-chip-token" title="${escapeAttr(token)}">${escapeAttr(label)}</span>`;
    }
    const v = overrides[token] ?? SAMPLE[token];
    return v
      ? `<span class="doc-chip doc-chip-filled">${escapeAttr(v)}</span>`
      : `<span class="doc-chip doc-chip-missing">${escapeAttr(label)}</span>`;
  });
}

function escapeAttr(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

/**
 * Fields the seeded SQL library merges that the authoring list above has no
 * entry for. `{{company}}` is the big one - 30 uses across the built-ins - and
 * it is deliberately not in PLACEHOLDERS, which would offer the author two
 * identical "Company name" chips inserting different tokens.
 */
const SNIPPET_ALIASES: Record<string, string> = { company: "Company name" };

/**
 * Tokens the chips no longer insert but templates in the wild still contain.
 *
 * `prepared_by_title` is the old spelling of `job_title`: it is all over the
 * seed migrations and in any template a team wrote before the two names were
 * brought together. The resolver still fills it, so the panel and the preview
 * have to name it too - otherwise the one place it ever shows up is as its own
 * lowercased token text, which is exactly the "unfriendly info" the rename was
 * meant to remove.
 */
const LEGACY_TOKEN_LABELS: Record<string, string> = { prepared_by_title: "Job title" };

/** Mirrors `fieldLabel` in apps/api/.../pages.ts, for text the server never sees. */
function snippetLabel(token: string): string {
  const known = LABEL_BY_TOKEN[token] ?? SNIPPET_ALIASES[token];
  if (known) return known;
  const words = token.replace(/_+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : token;
}

/**
 * The grey summary line on a template card.
 *
 * Reads as prose rather than as source. Stripping tags alone left the card
 * previewing `{{project_name}} &nbsp;-&nbsp; Walkthrough Log`, which is both
 * the merge syntax and a raw entity, on the one screen whose whole job is
 * helping someone recognise a document by sight.
 */
function templateSnippet(html: string): string {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, raw: string) => snippetLabel(raw.toLowerCase()))
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    // Last, so an escaped entity like `&amp;nbsp;` is not decoded twice.
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 180) || "Empty document";
}

// ---------------------------------------------------------------------------
// Placeholder labels
// ---------------------------------------------------------------------------
const LABEL_BY_TOKEN: Record<string, string> = PLACEHOLDERS.reduce(
  (acc, p) => {
    acc[p.token] = p.label;
    return acc;
  },
  { ...LEGACY_TOKEN_LABELS } as Record<string, string>,
);

/** A placeholder's name as a person reads it: `client_name` is "Client name". */
const tokenLabel = snippetLabel;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function DocumentTemplatesManager({ teamId, canManage, initialTab = "documents" }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  /*
   * Authoring is a desktop job; using a template is not.
   *
   * The editor is a full-bleed page of paper with a two-row formatting toolbar
   * on top and a fields panel down the side. Below 768px the panel is not
   * rendered at all, the toolbar wraps to four rows, and the paper is narrower
   * than the tables the built-in templates are made of - so what a phone
   * offers is not a smaller version of the editor, it is a worse one. The
   * client's call, and it matches what the surface can actually do: "the edits
   * should only be available to be created on desktop. Mobile can apply
   * templates and use it."
   *
   * So every route into the editor - New template, Edit, Duplicate - says so
   * on a phone instead of opening it, and "Use in a project" is untouched.
   * The controls stay on the card either way: a button that vanishes on a
   * phone reads as a missing feature, and someone who taps it deserves to be
   * told where it lives rather than left guessing.
   */
  const isMobile = useIsMobile();
  function editorNeedsDesktop(): boolean {
    if (!isMobile) return false;
    toast.info("Template editing needs a bigger screen", {
      description:
        "Open Templates on a desktop or tablet to write or change one. On a phone you can still use any template on a project.",
    });
    return true;
  }
  const [items, setItems] = useState<DocumentTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  /** The mockup's two sub-tabs inside Documents: document or report templates. */
  const [subTab, setSubTab] = useState<"documents" | "reports">(initialTab);
  const [reportCount, setReportCount] = useState(0);
  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);
  /** Which trade section is on screen. `null` = every one of them. */
  const [trade, setTrade] = useState<string | null>(null);
  /*
   * The company's own trades, from the account setup wizard. They reorder the
   * sections below and decide which chip the trade filter opens on, so a
   * cleaning contractor stops finding their templates seventh.
   */
  const { profile: company } = useCompanySetup();
  const rank = useMemo(
    () => makeCategoryRank(company.industry, company.trades),
    [company.industry, company.trades],
  );
  /** Template awaiting a project to be applied to. */
  const [useFor, setUseFor] = useState<DocumentTemplate | null>(null);
  const [projects, setProjects] = useState<
    Array<{ id: string; name: string; location: string | null }>
  >([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  /*
   * Step two: the project is chosen, and now the fields nothing can auto-fill
   * get asked for against a preview of the finished document. Picking a project
   * used to create the page immediately and drop the author into the editor to
   * repair whatever came out of it.
   */
  const [useIn, setUseIn] = useState<{
    template: DocumentTemplate;
    project: { id: string; name: string };
  } | null>(null);

  const openUse = (t: DocumentTemplate) => {
    setUseFor(t);
    setProjectsLoading(true);
    void (async () => {
      try {
        const { data } = await supabase
          .from("projects")
          .select("id, name, location, street, city, state")
          .neq("status", COMPANY_FEED_STATUS)
          .order("updated_at", { ascending: false })
          .limit(50);
        setProjects(
          ((data as any[]) ?? []).map((p) => ({
            id: p.id,
            name: p.name,
            location: p.location ?? [p.street, p.city, p.state].filter(Boolean).join(", ") ?? null,
          })),
        );
      } catch {
        setProjects([]);
      } finally {
        setProjectsLoading(false);
      }
    })();
  };

  const chooseProject = (project: { id: string; name: string }) => {
    if (!useFor) return;
    setUseIn({ template: useFor, project });
    setUseFor(null);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId]);

  async function load() {
    setLoading(true);
    let q = supabase
      .from("document_templates" as any)
      .select("*")
      .order("updated_at", { ascending: false });
    if (teamId) q = q.or(`team_id.eq.${teamId},team_id.is.null`);
    const { data, error } = await q;
    if (error) toast.error(error.message);
    else setItems((data ?? []) as unknown as DocumentTemplate[]);
    // The reports sub-tab's count for the mockup's strip. Absent becomes zero
    // rather than an error banner - a pre-migration database still lists 0.
    const { count } = await supabase
      .from("report_templates" as any)
      .select("id", { count: "exact", head: true })
      .eq("archived", false);
    setReportCount(count ?? 0);
    setLoading(false);
  }

  /**
   * Built-ins the team has made their own version of, by id.
   *
   * The company's row stands in for the example rather than sitting next to it,
   * which is what stops "I edited an example" from reading as "the library grew
   * a card". One document, one card, whoever owns it.
   *
   * Only a live row shadows: archive or delete the company's version and the
   * example is back on the page, which is also the undo for having made one.
   * Reading `items` rather than `visible` keeps that true under "Show archived",
   * where an archived copy is on screen and must not hide anything.
   */
  const shadowedExamples = useMemo(() => {
    const out = new Set<string>();
    for (const t of items) {
      if (t.team_id === null || t.archived) continue;
      const from = parseBody(t.body).copiedFrom;
      if (from) out.add(from);
    }
    return out;
  }, [items]);

  const visible = useMemo(
    () =>
      items.filter(
        (i) =>
          (showArchived ? true : !i.archived) &&
          !(i.team_id === null && shadowedExamples.has(i.id)),
      ),
    [items, showArchived, shadowedExamples],
  );

  /**
   * Template id -> the name of the older card holding the exact same document.
   *
   * The client's report was "massive duplication", and the part of it that
   * survived the cleanup migrations is the part nothing on screen admitted to:
   * "HVAC Service Call Report (copy)" and "... (copy) (copy)" are one document
   * on two cards, and the only clue was counting the word "copy". Names are a
   * bad test anyway - the pair created 24 seconds apart is a Duplicate click,
   * while "CLEANING SERVICES - Invoice With Photos (copy)" says copy in its name
   * and is a document of its own.
   *
   * So the body is the test, compared whole rather than hashed: exact string
   * equality is what "the same document" means here, and it is what the
   * companion migration (20260904000000) partitions on, so the badge and the
   * sweep can never disagree about what counts as a duplicate.
   *
   * Only the newer rows are listed. The oldest is what the copies were made
   * from, so it stays unmarked and the badge points at the cards that can go -
   * a card that says "delete me" beats N cards that each say "one of us is
   * redundant".
   */
  const duplicateOf = useMemo(() => {
    const byBody = new Map<string, DocumentTemplate[]>();
    for (const t of visible) {
      // Built-ins are shared by every team and identical for everyone, so they
      // are not duplicates of each other and not anyone's to tidy.
      if (t.team_id === null) continue;
      const html = parseBody(t.body).html;
      if (!html) continue;
      const list = byBody.get(html);
      if (list) list.push(t);
      else byBody.set(html, [t]);
    }
    const out = new Map<string, string>();
    for (const list of byBody.values()) {
      if (list.length < 2) continue;
      const [keeper, ...rest] = [...list].sort(
        (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      );
      for (const dupe of rest) out.set(dupe.id, keeper.name);
    }
    return out;
  }, [visible]);

  /**
   * The library split by trade, which is how a crew actually looks for a
   * document: this page used to be one flat grid of thirty cards where an
   * electrician's panel inspection sat between a water heater install and a
   * cleaning invoice.
   *
   * Sections follow the picker's trade order, so the sheet a tech finds under
   * HVAC in a project is under HVAC here too. Within a section the team's own
   * templates come first - those are the editable ones - then the read-only
   * built-ins, each alphabetically.
   */
  const sections = useMemo<Array<[string, DocumentTemplate[]]>>(() => {
    const byCategory = new Map<string, DocumentTemplate[]>();
    for (const t of visible) {
      const key = templateCategory(t);
      const list = byCategory.get(key);
      if (list) list.push(t);
      else byCategory.set(key, [t]);
    }
    for (const list of byCategory.values()) {
      list.sort((a, b) => {
        const aExample = a.team_id === null;
        const bExample = b.team_id === null;
        if (aExample !== bExample) return aExample ? 1 : -1;
        return a.name.localeCompare(b.name);
      });
    }
    return Array.from(byCategory.entries()).sort(
      (a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]),
    );
  }, [visible, rank]);

  /**
   * The company's own trade, when the library has anything filed under it.
   *
   * Same source as the in-project picker, so the heading badged "Your trade"
   * here is the one that opens itself there. Null for a company that has not
   * answered, and for the two industries with no trade section of their own.
   */
  const ownTrade = useMemo(() => {
    const trade = tradeCategoryFor(company.industry);
    return trade && sections.some(([heading]) => heading === trade) ? trade : null;
  }, [sections, company.industry]);

  /*
   * A filter that outlives its section is a page that looks empty: archive the
   * last plumbing template while Plumbing is selected and every card
   * disappears with no way back except a reload.
   */
  useEffect(() => {
    if (trade && !sections.some(([heading]) => heading === trade)) setTrade(null);
  }, [sections, trade]);

  const shownSections = trade ? sections.filter(([heading]) => heading === trade) : sections;

  const editing = useDocumentTemplateEditing({ teamId, items, onChanged: load });

  /**
   * Refile a template under another trade, from the card.
   *
   * The editor has the same control, but reaching it means opening a
   * full-screen document editor and saving it to move one card - which is a
   * lot of ceremony for the templates that predate trades and sit in General.
   *
   * The stored body is spread rather than rebuilt from `parseBody`, which only
   * knows four keys: anything else a template carries has to survive being
   * refiled.
   */
  async function assignTrade(t: DocumentTemplate, category: string | null) {
    const raw =
      t.body && typeof t.body === "object" ? { ...(t.body as Record<string, unknown>) } : {};
    if (category) raw.category = category;
    else delete raw.category;
    const { error } = await supabase
      .from("document_templates" as any)
      .update({ body: raw as any })
      .eq("id", t.id);
    if (error) return toast.error(error.message);
    setItems((prev) => prev.map((i) => (i.id === t.id ? { ...i, body: raw } : i)));
    toast.success(`Filed under ${category ?? GENERAL_CATEGORY}`);
  }

  /**
   * Sets where pages made from this template file.
   *
   * The client asked to be "asked to save it under Reprots? Or Invoices? Or
   * something else to Differnciate the reports templates". Asked once, here,
   * rather than on every save: the answer is a property of the template, not
   * of the moment, and a prompt on every use would be a tax on the common case
   * where the answer never changes.
   *
   * Same spread-don't-rebuild rule as `assignTrade` - the body carries keys
   * this screen does not know about, and refiling must not drop them.
   */
  async function assignFiling(t: DocumentTemplate, filesUnder: FilingBucket) {
    const raw =
      t.body && typeof t.body === "object" ? { ...(t.body as Record<string, unknown>) } : {};
    raw.filesUnder = filesUnder;
    const { error } = await supabase
      .from("document_templates" as any)
      .update({ body: raw as any })
      .eq("id", t.id);
    if (error) return toast.error(error.message);
    setItems((prev) => prev.map((i) => (i.id === t.id ? { ...i, body: raw } : i)));
    toast.success(`New pages file under ${FILING_META[filesUnder].label}`);
  }

  async function toggleArchive(t: DocumentTemplate) {
    const { error } = await supabase
      .from("document_templates" as any)
      .update({ archived: !t.archived })
      .eq("id", t.id);
    if (error) return toast.error(error.message);
    setItems((prev) => prev.map((i) => (i.id === t.id ? { ...i, archived: !t.archived } : i)));
  }

  async function remove(t: DocumentTemplate) {
    if (
      !(await confirm({
        description: `Delete "${t.name}"? This can't be undone.`,
        variant: "destructive",
      }))
    )
      return;
    const { error } = await supabase
      .from("document_templates" as any)
      .delete()
      .eq("id", t.id);
    if (error) return toast.error(error.message);
    setItems((prev) => prev.filter((i) => i.id !== t.id));
    toast.success("Deleted");
  }

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ChipStyles />
      {/* The mockup's two tabs inside Documents. Reports no longer has its own
          top-level strip entry - it lives here, and an old ?tab=reports link
          lands on the right sub-tab. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-7 overflow-x-auto border-b border-border">
          <button
            type="button"
            onClick={() => setSubTab("documents")}
            aria-current={subTab === "documents" ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap border-b-[2.5px] pb-2.5 pt-2.5 text-sm font-semibold transition-colors",
              subTab === "documents"
                ? "border-primary text-foreground"
                : "border-transparent text-faint hover:text-muted-foreground",
            )}
          >
            Document templates <span className={REFERENCE_MONO}>{visible.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("reports")}
            aria-current={subTab === "reports" ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap border-b-[2.5px] pb-2.5 pt-2.5 text-sm font-semibold transition-colors",
              subTab === "reports"
                ? "border-primary text-foreground"
                : "border-transparent text-faint hover:text-muted-foreground",
            )}
          >
            Report templates <span className={REFERENCE_MONO}>{reportCount}</span>
          </button>
        </div>
        {subTab === "documents" && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className={SURFACE_BUTTON}
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
            {/* Sits with the button rather than on it, so the button keeps its
                own click and the explanation keeps its own hover. */}
            <HelpTip label="archiving" side="bottom" align="end" className="w-72">
              Archiving takes a template out of this list and out of the project picker without
              deleting it. Documents already made from it are untouched. Turn this on to see the
              archived ones and restore any of them.
            </HelpTip>
            {canManage && (
              <Button
                className={SURFACE_BUTTON}
                onClick={() => {
                  if (editorNeedsDesktop()) return;
                  editing.openCreate();
                }}
              >
                <Plus className="h-4 w-4" /> New template
                {isMobile && <Monitor className="h-3.5 w-3.5 opacity-70" />}
              </Button>
            )}
          </div>
        )}
      </div>

      {subTab === "documents" ? (
        <>
          {/*
        The model in one line, with the whole of it one hover away.

        The paragraphs that used to print here were right, and nobody read them:
        six lines of prose above the templates is a wall, and the one sentence
        that changes behaviour was buried in the middle of it. The client's
        instruction was to keep the sentence and hide the rest - "replace the
        long paragraph with 'Templates stay clean, choose a Document Template,
        assign to and modify in a Project', make it hidden behind a question
        mark". Nothing was cut; the old copy is in the HelpTip verbatim.

        It still states the model outright, because the page once implied a
        different one. "Duplicate to edit" sat next to "Use in a project" at the
        same weight, so the obvious reading was that a template has to be copied
        before it can be changed - and following that reading leaves a new
        template behind on every job. The client's words: "Clean templates
        should be allowed to be applied to projects ... creating duplicates is
        a big mess."
      */}
          <div className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
            <Sparkles className="h-4 w-4 shrink-0" />
            <p className="font-semibold">
              Templates stay clean. Choose a document template, assign it to a project and modify it
              there.
            </p>
            <HelpTip
              label="using a template on a job"
              side="bottom"
              align="start"
              className="w-[24rem] space-y-2"
              triggerClassName="opacity-70"
            >
              <p>
                Hit <strong>Use in a project</strong> on any template below and pick the job. You
                get a preview with that project&rsquo;s details already merged in, plus a box for
                each thing it can&rsquo;t know, so the document arrives finished. It&rsquo;s filed
                under that project&rsquo;s <strong>Documents</strong>, where you can rewrite as much
                of it as the job needs: the template itself never changes, and no copy of it is
                created. The same templates are in a project under{" "}
                <strong>Documents → New document → Use a template</strong>.
              </p>
              <p>
                To change a template for good, hit <strong>Edit</strong>. On an example that gives
                you your company&rsquo;s own version, which takes the example&rsquo;s place here and
                in the project picker, so the list stays the same length. Delete it and the example
                is back.
              </p>
            </HelpTip>
          </div>

          {/* What a phone can do here, said once at the top rather than only when
          somebody taps Edit and gets a toast back. Same breakpoint as the
          editor's own `md` split. */}
          {isMobile && canManage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Writing and editing templates is a desktop job.
                </span>{" "}
                On a phone you can use any template on a project and finish the document there.
              </p>
            </div>
          )}

          {/* Trade filter. Eleven sections is a long page to scroll, so a sparky can
          cut it to the one that is theirs. Hidden when everything on the page
          is one trade already, where it would only ever be a no-op.

          A dropdown, not a row of chips. "These different trades should be a
          drop down. It's super messy here." Eleven chips wrapped onto three
          lines above the library and read as eleven buttons competing with the
          cards under them; one control that names the trade you are on says
          the same thing in one line, and the count rides in each option rather
          than in a badge on every chip.

          Options follow `sections`, which the business profile reorders, so the
          company's own trade is the first one after "All trades" rather than
          wherever the fixed order happens to put it. */}
          {sections.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[1.4px] text-muted-foreground">
                Trade
                <HelpTip label="the trade filter" side="bottom" align="start" className="w-72">
                  Cuts the page down to the templates filed under one trade. It only changes what
                  you are looking at, nothing is hidden from anyone else, and the star marks your
                  own trade from your business profile.
                </HelpTip>
              </span>
              {/* The mockup's pill row. Clicking the trade you are already on clears the filter. */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTrade(null)}
                  aria-current={trade === null ? "true" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors",
                    trade === null && "border-foreground bg-foreground text-background",
                  )}
                >
                  All trades
                  <span className="font-mono text-[11px]">{visible.length}</span>
                </button>
                {sections.map(([heading, list]) => {
                  const TradeIcon = categoryIcon(heading);
                  const on = trade === heading;
                  return (
                    <button
                      key={heading}
                      type="button"
                      onClick={() => setTrade(on ? null : heading)}
                      aria-current={on ? "true" : undefined}
                      title={on ? "Click again to show every trade" : undefined}
                      className={cn(
                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors",
                        on && "border-foreground bg-foreground text-background",
                      )}
                    >
                      <TradeIcon className="h-3.5 w-3.5 shrink-0" />
                      {heading}
                      {heading === ownTrade && <span aria-label="Your trade">★</span>}
                      <span className="font-mono text-[11px]">{list.length}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No document templates yet"
              description="Create reusable Word-style documents with dynamic project placeholders."
              action={
                canManage ? (
                  <Button onClick={() => editing.openCreate()}>
                    <Plus className="mr-1 h-4 w-4" /> Create template
                  </Button>
                ) : null
              }
            />
          ) : (
            shownSections.map(([heading, list]) => {
              const TradeIcon = categoryIcon(heading);
              return (
                <section key={heading} className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <TradeIcon className="h-4 w-4" />
                    </span>
                    <h3 className="text-sm font-bold tracking-tight text-foreground">{heading}</h3>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                      {list.length}
                    </span>
                    {heading === ownTrade && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.6px] text-primary">
                        Your trade
                      </span>
                    )}
                    <span className="h-px flex-1 bg-border/60" />
                  </div>
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {list.map((t) => {
                      const body = parseBody(t.body);
                      const preset =
                        STYLE_PRESETS.find((p) => p.key === body.style) ?? STYLE_PRESETS[0];
                      // Built-in examples (no team, no owner) are read-only for everyone -
                      // RLS rejects writes to them, so only Duplicate is offered.
                      const isExample = t.team_id === null;
                      /** The older card holding this exact document, if there is one. */
                      const twinOf = duplicateOf.get(t.id);
                      return (
                        <Card
                          key={t.id}
                          className={cn(SURFACE_CARD_INTERACTIVE, "flex flex-col gap-3.5 p-5")}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span
                              className={cn(
                                "rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.03em]",
                                TYPE_BADGE_TINT[preset.key],
                              )}
                            >
                              {preset.label}
                            </span>
                            <span
                              className={cn(REFERENCE_MONO, "text-[11px] text-muted-foreground")}
                            >
                              {t.fields.length} token{t.fields.length === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div className="min-w-0 truncate text-[15px] font-bold tracking-tight text-foreground">
                            {t.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {/* The trade, changeable in place. Read-only on the built-ins, which RLS will not let anyone rewrite anyway. */}
                            <TradeChip
                              category={body.category ?? GENERAL_CATEGORY}
                              editable={canManage && !isExample}
                              onChange={(next) => void assignTrade(t, next)}
                            />
                            {/* Where its pages land. Read-only on built-ins for the same reason. */}
                            <FilingChip
                              filesUnder={body.filesUnder ?? "report"}
                              editable={canManage && !isExample}
                              onChange={(next) => void assignFiling(t, next)}
                            />
                            {isExample ? (
                              <Badge variant="outline" className="shrink-0 text-[10px]">
                                Example
                              </Badge>
                            ) : body.copiedFrom ? (
                              <Badge
                                variant="outline"
                                title={
                                  "Your company's version of an example template. It replaces the example here and in the project picker. Delete it and the example comes back."
                                }
                                className="shrink-0 text-[10px]"
                              >
                                Your version
                              </Badge>
                            ) : t.archived ? (
                              <Badge variant="secondary" className="text-[10px]">
                                Archived
                              </Badge>
                            ) : twinOf ? (
                              <Badge
                                variant="outline"
                                title={
                                  'Byte-for-byte the same document as "' +
                                  twinOf +
                                  '". Deleting this one changes nothing except the length of this page.'
                                }
                                className="shrink-0 gap-1 border-amber-300 bg-amber-50 text-[10px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                Duplicate
                              </Badge>
                            ) : null}
                          </div>
                          {twinOf && !t.archived && (
                            <p className="-mt-2 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                              Same document as <span className="font-semibold">{twinOf}</span>.
                              Nothing here is lost by deleting it.
                            </p>
                          )}
                          <div className="rounded-lg border border-border/60 bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground line-clamp-3">
                            {templateSnippet(body.html)}
                          </div>
                          {/*
                        Two verbs on the card, everything else behind the "···".

                        This row used to carry up to five buttons of equal
                        weight, two of which made copies - and on a built-in the
                        copy button read "Duplicate to edit", which states that
                        editing a template requires copying it first. It does
                        not: a document is tailored per job by using the
                        template in that project and editing it there, and a
                        built-in is made yours by pressing Edit like any other
                        card. The client read the row exactly as it was written
                        and answered "creating duplicates is a big mess".

                        Duplicate survives only where it means something a verb
                        above cannot: a SECOND template beside one you already
                        own. On a built-in there is nothing left for it to do,
                        so it is not offered.
                      */}
                          <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-border/60 pt-3">
                            {/* The primary verb. Without it the Templates page could only
                      author templates, never apply one - which is exactly why
                      "not sure how to use that template again" came back as
                      feedback. Available on examples too: using one doesn't
                      write to it, so the read-only rule doesn't apply. */}
                            <Button size="sm" onClick={() => openUse(t)}>
                              <FilePlus2 className="mr-1 h-3.5 w-3.5" /> Use in a project
                            </Button>
                            {canManage && (
                              <Button
                                size="sm"
                                variant="outline"
                                className={cn(isMobile && "text-muted-foreground")}
                                title={
                                  isMobile
                                    ? "Editing a template needs a desktop or tablet"
                                    : undefined
                                }
                                onClick={() => {
                                  if (editorNeedsDesktop()) return;
                                  void editing.edit(t);
                                }}
                              >
                                <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                                {isMobile && <Monitor className="ml-1 h-3.5 w-3.5" />}
                              </Button>
                            )}
                            {canManage && !isExample && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="ml-auto h-8 w-8"
                                    aria-label={`More actions for ${t.name}`}
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-72">
                                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                    Changes the library, not this job
                                  </DropdownMenuLabel>
                                  <DropdownMenuItem
                                    onSelect={(e) => {
                                      // Duplicating opens the editor on the new row,
                                      // and closing it unedited deletes that row
                                      // again - so on a phone this would write and
                                      // then abandon a template for nothing.
                                      if (editorNeedsDesktop()) {
                                        e.preventDefault();
                                        return;
                                      }
                                      void editing.copyForEditing(t);
                                    }}
                                  >
                                    <Copy className="mr-2 h-4 w-4" />
                                    <span>
                                      <span className="block font-bold">Duplicate</span>
                                      <span className="block text-xs text-muted-foreground">
                                        A second template you can change without touching this one.
                                      </span>
                                    </span>
                                    {isMobile && (
                                      <Monitor className="ml-auto h-3.5 w-3.5 opacity-70" />
                                    )}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => void toggleArchive(t)}>
                                    {t.archived ? (
                                      <>
                                        <ArchiveRestore className="mr-2 h-4 w-4" /> Restore
                                      </>
                                    ) : (
                                      <>
                                        <Archive className="mr-2 h-4 w-4" /> Archive
                                      </>
                                    )}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onClick={() => void remove(t)}
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    <span>
                                      <span className="block">Delete</span>
                                      {body.copiedFrom && (
                                        <span className="block text-xs text-muted-foreground">
                                          Brings the example back.
                                        </span>
                                      )}
                                    </span>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </Card>
                      );
                    })}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editorNeedsDesktop()) return;
                          editing.openCreate();
                        }}
                        className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[13px] border border-dashed border-border text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                      >
                        <Plus className="h-[22px] w-[22px]" />
                        <span className="text-[13px] font-medium">Build a new template</span>
                      </button>
                    )}{" "}
                  </div>
                </section>
              );
            })
          )}

          {/* Use-in-a-project picker */}
          <Dialog open={!!useFor} onOpenChange={(o) => !o && setUseFor(null)}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle className="truncate">Use “{useFor?.name}”</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                Pick a project. The next step fills in everything that project knows and asks you
                for the rest, before the document is created.
              </p>
              {projectsLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : projects.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  You don&rsquo;t have any projects yet.
                </p>
              ) : (
                <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                  {projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => chooseProject({ id: p.id, name: p.name })}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition hover:border-primary/50 hover:bg-accent"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{p.name}</p>
                        {p.location && (
                          <p className="truncate text-xs text-muted-foreground">{p.location}</p>
                        )}
                      </div>
                      <FilePlus2 className="h-4 w-4 shrink-0 text-primary" />
                    </button>
                  ))}
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* Step two: fill the blanks against a preview, then create. */}
          <UseTemplateDialog
            templateId={useIn?.template.id ?? null}
            project={useIn?.project ?? null}
            onOpenChange={(o) => !o && setUseIn(null)}
            onCreated={(projectId, pageId) => {
              setUseIn(null);
              // Straight into the new page: the point of "use" is to end up with the
              // document open, not back on a settings screen wondering if it worked.
              navigate({
                to: "/projects/$projectId/pages/$pageId",
                params: { projectId, pageId },
              });
            }}
          />
        </>
      ) : (
        <div className="pt-1">
          <ReportTemplatesManager teamId={teamId} canManage={canManage} />
        </div>
      )}

      {editing.dialogs}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Template editing - the New template wizard and the rich text editor
// ---------------------------------------------------------------------------
/**
 * Everything it takes to create or edit a document template, so any library
 * view can offer it: the guided New template wizard (which saves the row), the
 * full-screen rich text editor, the copy-on-edit for built-in examples, and the
 * unsaved-changes guard on close. Render `dialogs` once; call `edit`,
 * `copyForEditing` or `openCreate` from the cards and buttons.
 */
/** Where the editor's working copy stands against its row. */
type SaveState = "saved" | "dirty" | "saving" | "error";

/** Has anything the editor writes changed since it opened, or last saved? */
function isEdited(open: EditorState): boolean {
  return (
    open.body.html !== open.original.html ||
    open.name !== open.original.name ||
    (open.body.category ?? undefined) !== (open.original.category ?? undefined)
  );
}

function editSignature(open: EditorState): string {
  return JSON.stringify([open.name, open.body.html, open.body.category ?? null]);
}

/** What leaving the editor has to ask about after Change with AI. */
interface AiExit {
  /** A request is still running. */
  busy: boolean;
  /** Keep a change still waiting, and return the document as it then is. */
  keep: () => string;
}

export function useDocumentTemplateEditing({
  teamId,
  items,
  onChanged,
}: {
  teamId: string | null;
  /** Every row the library holds, archived included - copies avoid their names. */
  items: DocumentTemplate[];
  /** Reload the library after a template is created, saved or cleaned up. */
  onChanged: () => void | Promise<void>;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [createOpen, setCreateOpen] = useState(false);
  /*
   * The latest working copy, for the autosave timer and the close path: both
   * run after renders they did not see, and must write what is on screen now.
   */
  const editorRef = useRef<EditorState | null>(null);
  editorRef.current = editor;
  const inFlight = useRef<Promise<boolean> | null>(null);
  /** What the last failed write tried to save, so a failure is not retried
      on a timer until something changes. */
  const failedSnapshot = useRef<string | null>(null);
  /** What Change with AI did since the editor opened, for the way out. */
  const aiExit = useRef<AiExit | null>(null);
  /** The name, body and trade the editor opened with, to go back to. */
  const opened = useRef<{ id: string; name: string; body: DocBody } | null>(null);
  if (!editor) opened.current = null;
  else if (editor.template && opened.current?.id !== editor.template.id) {
    opened.current = { id: editor.template.id, name: editor.name, body: editor.body };
  }
  const [askOnExit, setAskOnExit] = useState(false);

  /**
   * After a change with AI, leaving asks whether to save it. Everything typed
   * by hand is saved as it happens and needs no question, but a change somebody
   * else wrote is one they may only have been trying out.
   */
  function askAboutAi(): boolean {
    const ai = aiExit.current;
    if (!ai) return false;
    if (ai.busy) {
      toast.info("Still changing your template. One moment.", { id: "ai-pending" });
      return true;
    }
    setAskOnExit(true);
    return true;
  }

  /** "Save changes": keeps a change still waiting, then leaves as usual. */
  async function saveAiAndClose() {
    const html = aiExit.current?.keep();
    aiExit.current = null;
    setAskOnExit(false);
    const open = editorRef.current;
    if (open && html !== undefined) {
      const next = { ...open, body: { ...open.body, html } };
      editorRef.current = next;
      setEditor(next);
    }
    if (await saveNow()) toast.success("Template saved");
    await closeEditor(true);
  }

  /** "Discard changes": back to the template as it was when it was opened. */
  async function discardAndClose() {
    aiExit.current = null;
    setAskOnExit(false);
    const open = editorRef.current;
    const was = opened.current;
    if (open && was) {
      const next = { ...open, name: was.name, body: was.body };
      editorRef.current = next;
      setEditor(next);
      // A copy of an example made for this edit goes with it.
      if (open.copied && open.template) {
        if (inFlight.current) await inFlight.current;
        setEditor(null);
        const { error } = await supabase
          .from("document_templates" as any)
          .delete()
          .eq("id", open.template.id);
        if (error) toast.error("Couldn't discard the changes", { description: error.message });
        await onChanged();
        return;
      }
    }
    await closeEditor(true);
  }

  /** The New template wizard's Save: write the finished template, back to
   *  the list. The rich editor opens from a card's Edit button. */
  const wizardSave = async (payload: DocumentWizardPayload): Promise<boolean> => {
    if (!payload.name.trim()) {
      toast.error("Give your template a name");
      return false;
    }
    const body: DocBody = {
      style: "report",
      html: payload.html,
      description: payload.description.trim() || "",
      // General is the absence of a trade, not a trade of its own - storing it
      // would file the template under a category the picker does not rank.
      category: payload.category === GENERAL_CATEGORY ? undefined : payload.category,
    };
    const { data, error } = await supabase
      .from("document_templates" as any)
      .insert({
        name: payload.name.trim(),
        team_id: teamId,
        created_by: user?.id,
        body: body as any,
        fields: payload.fields,
      })
      .select()
      .single();
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success("Template created");
    await onChanged();
    setCreateOpen(false);
    return true;
  };

  /*
   * Open an EXISTING template through the API rather than from the row we
   * already hold.
   *
   * `load()` reads `document_templates` straight from the browser with
   * `select("*")`, and the editor renders `editor.body.html` through
   * `dangerouslySetInnerHTML`. Template bodies are authored HTML that came from
   * a project page, they are shared across the whole team, and a teammate can
   * write one directly via PostgREST - so rendering the raw column is stored
   * XSS against every other member of the team.
   *
   * `getDocumentTemplate` runs the same sanitiser the public page share uses
   * (apps/api sanitize-page-html.ts, covered by tests/sanitize-page-html.test.ts)
   * and returns cleaned HTML. Reusing it beats adding a second, unproven
   * sanitiser to the client - and it disarms rows that are already poisoned,
   * which a write-side fix alone would not.
   *
   * `style` and `description` still come from the local row: they are plain
   * strings the API does not return, and neither is ever rendered as HTML.
   */
  async function openForEdit(t: DocumentTemplate) {
    const local = parseBody(t.body);
    try {
      const fresh = await getDocumentTemplate({ data: { templateId: t.id } });
      const html = (fresh as { html?: string })?.html ?? "";
      setEditor({
        template: t,
        name: t.name,
        body: { ...local, html },
        original: { name: t.name, html, category: local.category },
      });
    } catch (e: any) {
      // Never fall back to the unsanitised local copy - that is the bug.
      toast.error(e?.message ?? "Could not open this template");
    }
  }

  /*
   * The sample-site-logs button used to sit here. It wrote three team-owned
   * copies of the preset bodies - a basic log, a walkthrough log and an HVAC
   * log - and it is where the templates the client called terrible came from.
   *
   * Every one of the three is covered better by a built-in the library already
   * ships: Daily Site Report and Site Visit Report under Field Reports, and the
   * HVAC service and maintenance sheets under HVAC. So the button's only real
   * effect was to drop worse duplicates of existing cards into General, owned
   * by the team and therefore the only ones on the page carrying an Edit and a
   * delete. Two tiers of quality in one grid, with the worse tier the one that
   * looked editable.
   *
   * Anyone wanting an editable copy of a sample now takes "Make an editable
   * copy" on the built-in itself, which starts them from the good body.
   */

  /**
   * Write the working copy to its row, without leaving the editor.
   *
   * The editor autosaves: a pause in typing writes, Ctrl+S writes, and leaving
   * writes. Nothing is lost to a stray click, which is what the old confirm on
   * close was standing in for. The saved name and body become the new
   * "original", so edits made while a write is in flight still count as
   * unsaved and are picked up by the next one.
   */
  async function saveNow(): Promise<boolean> {
    if (inFlight.current) {
      await inFlight.current;
    }
    const open = editorRef.current;
    if (!open?.template) return true;
    if (!isEdited(open)) {
      setSaveState("saved");
      return true;
    }
    const id = open.template.id;
    const snapshot = {
      name: open.name,
      html: open.body.html,
      category: open.body.category,
    };
    const run = (async () => {
      setSaveState("saving");
      const { error } = await supabase
        .from("document_templates" as any)
        .update({
          name: open.name.trim() || "Untitled document",
          body: open.body as any,
          fields: extractFields(open.body.html),
        })
        .eq("id", id);
      if (error) {
        failedSnapshot.current = editSignature(open);
        setSaveState("error");
        toast.error("Couldn't save the template", { description: error.message });
        return false;
      }
      failedSnapshot.current = null;
      // A saved copy is a real template now, so closing it keeps it.
      setEditor((prev) =>
        prev && prev.template?.id === id ? { ...prev, fresh: false, original: snapshot } : prev,
      );
      return true;
    })();
    inFlight.current = run;
    try {
      return await run;
    } finally {
      inFlight.current = null;
    }
  }

  /*
   * Autosave: a second and a half after the last change. Also keeps the
   * status the header shows ("Saved", "Unsaved changes", ...) in step.
   */
  useEffect(() => {
    if (!editor?.template) return;
    if (!isEdited(editor)) {
      setSaveState("saved");
      return;
    }
    if (failedSnapshot.current === editSignature(editor)) return;
    setSaveState("dirty");
    const timer = window.setTimeout(() => void saveNow(), 1500);
    return () => window.clearTimeout(timer);
  }, [editor]);

  /**
   * Edit a template, whoever owns it.
   *
   * On the team's own row this is a plain edit. On a built-in it cannot be:
   * those belong to no team, every company sees the same row, and RLS rejects
   * the write. The page used to answer that with a second button reading
   * "Duplicate to edit" - a database constraint written out as a chore for
   * whoever is holding the phone, and following it left a second card in the
   * grid. The client, pointing at that button: "I am not sure what the point of
   * duplicating is ... creating duplicates is a big mess."
   *
   * So the copy happens here instead, and `shadowedExamples` hides the built-in
   * behind the row it produced. Press Edit, get the editor, and the number of
   * cards on the page does not move.
   */
  async function edit(t: DocumentTemplate) {
    if (t.team_id !== null) return openForEdit(t);
    await copyForEditing(t);
    toast.success("Editing your company's version", {
      description: `The example "${t.name}" is shared with every company, so this is yours to change. Delete it and the example comes back.`,
    });
  }

  /**
   * Make a copy of a template and open it for editing, as one action.
   *
   * Copying used to end at the insert: it wrote a row byte-identical to the one
   * it came from, toasted "Duplicated", and left a second card in the section -
   * so the grid grew a twin every time someone pressed it to find out what it
   * did, and the twin was indistinguishable from its original.
   *
   * A copy is only worth having once it differs from the original, so the copy
   * and the edit are one gesture: this opens the editor on the new row
   * immediately, and `closeEditor` deletes it again if it is closed unchanged.
   * The library can no longer accumulate a card nobody meant to create.
   */
  async function copyForEditing(t: DocumentTemplate) {
    const isExample = t.team_id === null;
    const body = t.body && typeof t.body === "object" ? { ...(t.body as object) } : t.body;
    /*
     * A copy of an example replaces it on the page, so it takes the original's
     * name rather than "... (copy)": there is nothing left beside it for the
     * suffix to distinguish it from. `nextCopyName` still runs when that name is
     * somehow taken - by a copy made before this existed, say - because two
     * cards reading exactly the same thing is worse than a suffix.
     *
     * `items` and not `visible`, so an archived row still reserves its name: a
     * collision the user cannot see is still a collision.
     */
    const taken = items.map((i) => i.name);
    const free = !taken.some((n) => n.trim().toLowerCase() === t.name.trim().toLowerCase());
    const { data, error } = await supabase
      .from("document_templates" as any)
      .insert({
        name: isExample && free ? t.name : nextCopyName(t.name, taken),
        // Never inherit a null team_id from an example - the copy must belong
        // to the caller's team so it is editable.
        team_id: teamId ?? null,
        created_by: user?.id,
        // Provenance, so the example this stands in for can step aside. Only
        // for an example: a copy of the team's own template is a second
        // template, and both belong on the page.
        body: isExample ? { ...(body as object), copiedFrom: t.id } : body,
        fields: t.fields,
      })
      .select()
      .single();
    if (error) return toast.error(error.message);
    const copy = data as unknown as DocumentTemplate;
    /*
     * Deliberately not added to `items` here. Until the editor is saved this
     * row is provisional, and listing it would put the identical twin back on
     * the page - which is the thing being fixed. `persist` reloads the library,
     * and `closeEditor` deletes the row if nothing came of the edit.
     */
    const copyBody = parseBody(copy.body);
    setEditor({
      template: copy,
      name: copy.name,
      body: copyBody,
      fresh: true,
      copied: true,
      original: { name: copy.name, html: copyBody.html, category: copyBody.category },
    });
  }

  /**
   * Leave the editor. Never silently, if there is anything to lose.
   *
   * This used to discard an ordinary edit without a word. The `fresh` branch
   * below asked before throwing away an unsaved COPY, because that also deletes
   * a row - but editing a template you already own fell through to
   * `setEditor(null)`, so every keystroke since the last Save went with it.
   * Nothing on this screen autosaves, and the editor is opened from a dialog
   * whose overlay is one stray click away from the document.
   *
   * The client, having done exactly that: "i just opened one to fill it out,
   * when i clicked out of it accidentally the whole thing disappeared."
   *
   * So there are two questions now, in this order. Is there unsaved work? Ask.
   * Is this a copy that never became a template? Say so, and delete the row.
   * A clean editor still closes on the first press, because adding friction to
   * "I opened this to look at it" is how confirmations start being ignored.
   */
  async function closeEditor(asked = false) {
    const open = editorRef.current;
    if (!open || (!asked && askAboutAi())) return;

    // A copy made for this edit and never changed is not a template anyone
    // asked for: delete it rather than leave a twin card in the grid.
    if (open.fresh && open.template && !isEdited(open)) {
      setEditor(null);
      const { error } = await supabase
        .from("document_templates" as any)
        .delete()
        .eq("id", open.template.id);
      // The row survived the delete, so it is on the page whether we say so or
      // not. Reload rather than leave the grid disagreeing with the database.
      if (error) await onChanged();
      return;
    }

    if (isEdited(open)) {
      const saved = await saveNow();
      if (!saved) {
        const leave = await confirm({
          title: "Close without saving?",
          description: `Your latest changes to "${open.name || "this template"}" couldn't be saved. Closing now loses them.`,
          confirmText: "Close anyway",
          cancelText: "Keep editing",
          variant: "destructive",
        });
        if (!leave) return;
      }
    }
    setEditor(null);
    await onChanged();
  }

  /** The header's Save & close. */
  async function saveAndClose() {
    if (askAboutAi() || !(await saveNow())) return;
    toast.success("Template saved");
    await closeEditor();
  }

  const dialogs = (
    <>
      {/* New template - the mockup's three-step wizard (Basics, Sections,
          Placeholders), with Save writing the finished template straight to
          the library. The rich editor still opens from a card's Edit button. */}
      <DocumentTemplateWizard open={createOpen} onOpenChange={setCreateOpen} onSave={wizardSave} />

      {/* Editor - full-screen Word-like surface */}
      <Dialog
        open={!!editor}
        onOpenChange={(v) => {
          // Escape and Back close through one path, so a never-edited copy is
          // cleaned up and the last edits are saved however the editor is
          // left. The overlay no longer closes at all.
          if (!v) void closeEditor();
        }}
      >
        <DialogContent
          /*
           * A click outside does nothing at all here.
           *
           * The surface is w-screen/h-screen, so "outside" is a few pixels of
           * overlay at the edge and whatever sits under a menu that is closing
           * - which is to say the only clicks that land there are accidents.
           * Weighed against a document somebody has been typing into, there is
           * no version of that click worth honouring. Escape and Back still
           * leave, and both save first; this just stops the mouse from doing it.
           */
          // Opening lands on the page as a whole, not with a ring around Back.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          // Escape puts an open field card away first, not the whole editor.
          onEscapeKeyDown={(e) => {
            if (document.querySelector("[data-form-field-card]")) e.preventDefault();
          }}
          onInteractOutside={(e) => e.preventDefault()}
          className="max-w-none w-screen h-screen max-h-[100dvh] p-0 gap-0 rounded-none border-0 sm:rounded-none [&>button]:hidden"
          style={{ background: "var(--muted)" }}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Document template editor</DialogTitle>
          </DialogHeader>
          {editor && (
            <DocumentEditorSurface
              editor={editor}
              setEditor={setEditor}
              saveState={saveState}
              onSaveNow={() => void saveNow()}
              onDone={() => void saveAndClose()}
              onClose={() => void closeEditor()}
              aiExit={aiExit}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={askOnExit && !!editor} onOpenChange={setAskOnExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save your changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Discarding puts this template back to how it was when you opened it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <Button variant="outline" onClick={() => void discardAndClose()}>
              Discard changes
            </Button>
            <Button onClick={() => void saveAiAndClose()}>Save changes</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return {
    edit,
    copyForEditing,
    openCreate: () => setCreateOpen(true),
    dialogs,
  };
}

// ---------------------------------------------------------------------------
// Trade chip - the card's "which section am I in", and how to change it
// ---------------------------------------------------------------------------
function TradeChip({
  category,
  editable,
  onChange,
}: {
  category: string;
  editable: boolean;
  /** `null` files it back under General, which stores no category at all. */
  onChange: (category: string | null) => void;
}) {
  const Icon = categoryIcon(category);
  const face = (
    <>
      <Icon className="h-3 w-3" />
      {category}
    </>
  );
  if (!editable) {
    return (
      <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
        {face}
      </span>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Change which trade this files under"
          className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          {face}
          <ChevronDown className="h-3 w-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
          File under
        </DropdownMenuLabel>
        {[GENERAL_CATEGORY, ...CATEGORY_ORDER].map((c) => {
          const RowIcon = categoryIcon(c);
          return (
            <DropdownMenuItem
              key={c}
              onSelect={() => onChange(c === GENERAL_CATEGORY ? null : c)}
              className="flex items-center gap-2"
            >
              <RowIcon className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="flex-1">{c}</span>
              {c === category && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * "Files under Reports / Invoices / Documents", as a chip beside the trade.
 *
 * Same shape as TradeChip on purpose: these are the two questions about where a
 * template belongs, and answering them should not be two different gestures.
 */
function FilingChip({
  filesUnder,
  editable,
  onChange,
}: {
  filesUnder: FilingBucket;
  editable: boolean;
  onChange: (next: FilingBucket) => void;
}) {
  const face = (
    <>
      <FileText className="h-3 w-3" />
      {FILING_META[filesUnder].label}
    </>
  );
  if (!editable) {
    return (
      <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
        {face}
      </span>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Change which project tab pages made from this land in"
          className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          {face}
          <ChevronDown className="h-3 w-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Pages made from this file under
        </DropdownMenuLabel>
        {(["report", "invoice", "document"] as const).map((b) => (
          <DropdownMenuItem key={b} onSelect={() => onChange(b)} className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{FILING_META[b].label}</span>
              <span className="block text-[11px] leading-snug text-muted-foreground">
                {FILING_META[b].hint}
              </span>
            </span>
            {b === filesUnder && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------------------
// Chip styling (shared by editor + preview + print)
// ---------------------------------------------------------------------------
function ChipStyles() {
  return (
    <style>{`
      .tiptap-template-field {
        display: inline-block;
        padding: 0 8px;
        margin: 0 1px;
        border-radius: 5px;
        background: #e8f0fe;
        color: #1e4a9c;
        font-size: 0.95em;
        font-weight: 500;
        line-height: 1.5;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
      }
      .tiptap-template-field:hover {
        background: #cfe0ff;
      }
      .ProseMirror-selectednode.tiptap-template-field {
        outline: 2px solid #3b82f6;
        outline-offset: 1px;
      }
      /* A [blank] to type into later: there, but quieter than the words. */
      .doc-page .doc-blank { color: #756e62; }
      /* What an AI change added or rewrote, until it is kept. */
      .doc-page .doc-ai-new {
        margin: 0.4em -10px;
        padding: 1px 10px;
        border-radius: 4px;
        background: #e9f9ef;
        box-shadow: inset 3px 0 0 #22a35a;
      }
      .doc-chip {
        display: inline-block;
        padding: 1px 8px;
        margin: 0 1px;
        border-radius: 9999px;
        font-size: 0.85em;
        font-weight: 500;
        line-height: 1.4;
        white-space: nowrap;
      }
      .doc-chip-token {
        background: #dbeafe;
        color: #1e3a8a;
        border: 1px solid #93c5fd;
        cursor: default;
        vertical-align: baseline;
      }
      /* Editor: style the raw {{token}} text as a pill - still fully editable */
      .doc-chip-inline {
        background: #dbeafe;
        color: #1e3a8a;
        border: 1px solid #93c5fd;
        border-radius: 9999px;
        padding: 0 6px;
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 0.85em;
        font-weight: 500;
        white-space: nowrap;
      }
      .doc-chip-filled-inline {
        background: #dcfce7 !important;
        color: #14532d !important;
        border-color: #86efac !important;
      }
      .doc-chip-hidden {
        display: none;
      }
      .doc-chip-filled {
        background: #dcfce7;
        color: #14532d;
        border: 1px solid #86efac;
      }
      .doc-chip-missing {
        background: #fef3c7;
        color: #78350f;
        border: 1px solid #fcd34d;
      }
      .doc-page {
        background: white;
        color: #111827;
        border-radius: 8px;
        box-shadow: 0 10px 30px -12px rgba(0,0,0,0.15), 0 2px 6px rgba(0,0,0,0.06);
      }
      /*
       * The paper, and the chrome sitting on it, are permanently in light mode.
       *
       * .doc-page is hardcoded white in both themes, above. Everything drawn on
       * it is not: the formatting toolbar and the Add section / Insert
       * placeholder row are the app's own shadcn components, and the document
       * body is a TipTap editor picking up the .tiptap rules in styles.css -
       * all of which resolve their colours through the theme variables.
       *
       * In dark mode that pairing is what the client photographed. The toolbar
       * icons resolve text-foreground to near-white and vanish into the page
       * ("most of the formatting icons look grayed-out/disabled"); the two
       * outline Buttons resolve bg-background to the app's dark navy and land
       * on the white row as unreadable pills; and inside the document every
       * table header resolves .tiptap table th's var(--muted) to dark navy and
       * then prints .doc-page's #111827 text on top of it.
       *
       * Rather than hardcode a colour per control - which would mean editing
       * DocumentToolbar, shared with the project page editor, and the .tiptap
       * block, shared with every other editor in the app - this pins the light
       * palette for the subtree. Everything inside then renders exactly as it
       * does in light mode, which is the mode a sheet of paper is permanently
       * in. Values copied from the :root block in styles.css.
       *
       * Radix portals its menus to the body, so the dropdowns these triggers
       * open are deliberately NOT covered: they float over the app, not over
       * the page, and they should keep matching the app.
       */
      .doc-page,
      .doc-chrome {
        --background: oklch(0.97 0.01 75);
        --foreground: oklch(0.23 0.02 75);
        --card: oklch(0.99 0.004 75);
        --card-foreground: oklch(0.23 0.02 75);
        --primary: oklch(0.64 0.14 55);
        --primary-foreground: oklch(0.99 0.01 75);
        --secondary: oklch(0.945 0.012 75);
        --secondary-foreground: oklch(0.3 0.02 75);
        --muted: oklch(0.945 0.012 75);
        --muted-foreground: oklch(0.48 0.02 75);
        --accent: oklch(0.93 0.025 200);
        --accent-foreground: oklch(0.38 0.1 200);
        --border: oklch(0.89 0.012 75);
        --input: oklch(0.89 0.012 75);
        --ring: oklch(0.64 0.14 55);
        color: oklch(0.23 0.02 75);
      }
      .doc-page .ProseMirror {
        outline: none;
        /* One empty page, not an arbitrary slice of the viewport - so a blank
           template shows exactly one page's worth of paper and no guide. */
        min-height: ${CONTENT_IN.height}in;
        ${DOC_TYPOGRAPHY}
      }
      /*
       * Where each printed page ends.
       *
       * Absolutely positioned over the paper at every multiple of the
       * printable height, and inert - it changes nothing about the layout, it
       * only says where the layout is about to be cut. Drawn from the same
       * constants the export's @page uses, which is the only reason it can be
       * trusted.
       */
      /*
       * Blue and dashed, because that is already what a page break looks like
       * in this app: the report builder draws its manual breaks as a 2px
       * dashed var(--primary) rule with an uppercase caption (see .tiptap hr
       * in styles.css). Same idea, same look - and unmistakably a guide rather
       * than a rule somebody put in the document.
       */
      /*
       * An automatic page break (see lib/tiptap-pagination.ts): the rest of
       * the sheet left blank, a grey gap the width of the paper, and the new
       * sheet's header. Drawn as a widget, so none of it is in the document.
       */
      .doc-page-gap {
        position: relative;
        pointer-events: none;
        user-select: none;
      }
      .doc-page-gap-band {
        position: absolute;
        margin: 0 -1px;
        background: oklch(0.93 0.008 75);
        box-shadow:
          inset 0 6px 6px -6px rgb(0 0 0 / 0.22),
          inset 0 -6px 6px -6px rgb(0 0 0 / 0.22);
      }
      .doc-page-gap-header {
        position: absolute;
        left: 0;
        right: 0;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 6px;
        border-bottom: 1px solid oklch(0.89 0.012 75);
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 11px;
        font-weight: 600;
        color: oklch(0.5 0.02 75);
        box-sizing: border-box;
        height: auto !important;
        max-height: ${PAGE_HEADER_PX - 12}px;
        overflow: hidden;
        white-space: nowrap;
      }
      .doc-page-gap-header span:first-child {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* A block taller than a whole page still has to split; mark where. */
      .doc-page-cut {
        position: relative;
        height: 0;
      }
      .doc-page-break-guide {
        position: absolute;
        left: 0;
        right: 0;
        border-top: 2px dashed color-mix(in oklab, var(--primary) 60%, transparent);
        pointer-events: none;
        z-index: 4;
      }
      .doc-page-break-guide::after {
        content: attr(data-label);
        position: absolute;
        /* Inside the right margin, where the text never reaches, so the
           caption cannot sit on top of a word. */
        right: 0.1in;
        top: -0.85em;
        padding: 0 7px;
        background: #ffffff;
        border: 1px solid color-mix(in oklab, var(--primary) 35%, transparent);
        border-radius: 999px;
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.09em;
        text-transform: uppercase;
        color: var(--primary);
        white-space: nowrap;
      }
      /* The label rides in the right-hand margin, where there is never text
         to sit on top of. */
      /* The preview pane is the same document, so it gets the same face and
         measure - otherwise "preview" means "the same words in a different
         typeface". */
      .doc-page .doc-preview {
        ${DOC_TYPOGRAPHY}
        color: #111827;
      }
      /* Every rule below is shared with .doc-preview, the read-only pane the
         Preview toggle shows. That pane's className leans on the prose
         utilities, which are a no-op in this app - @tailwindcss/typography is
         not installed, and the codebase declares typography per surface
         instead (see the .tiptap and .wt-markdown blocks in styles.css).
         Nobody ever declared it for this one, so Tailwind's preflight was left
         in charge: headings rendered at body size, lists lost their markers and
         every block lost its margins. An author previewing a template saw
         something that looked nothing like the document it produces. */
      .doc-page .ProseMirror > :first-child, .doc-page .doc-preview > :first-child { margin-top: 0; }
      .doc-page .ProseMirror h1, .doc-page .doc-preview h1 { font-size: 2em; font-weight: 700; line-height: 1.2; margin: 0.6em 0 0.35em; letter-spacing: -0.02em; }
      .doc-page .ProseMirror h2, .doc-page .doc-preview h2 { font-size: 1.25em; font-weight: 600; margin: 1.4em 0 0.45em; }
      .doc-page .ProseMirror h3, .doc-page .doc-preview h3 { font-size: 1.1em; font-weight: 600; margin: 0.9em 0 0.3em; }
      .doc-page .ProseMirror p, .doc-page .doc-preview p { margin: 0.5em 0; }
      .doc-page .ProseMirror ul, .doc-page .ProseMirror ol,
      .doc-page .doc-preview ul, .doc-page .doc-preview ol { margin: 0.4em 0 0.6em 1.4em; }
      .doc-page .doc-preview ul { list-style: disc; }
      .doc-page .doc-preview ul[data-type="taskList"] { list-style: none; margin-left: 0; }
      .doc-page .doc-preview ul[data-type="taskList"] li { display: flex; gap: 0.6em; }
      .doc-page .doc-preview ul[data-type="taskList"] p { margin: 0; }
      .doc-page .doc-preview ol { list-style: decimal; }
      .doc-page .ProseMirror li, .doc-page .doc-preview li { margin: 0.2em 0; }
      .doc-page .ProseMirror hr, .doc-page .doc-preview hr { border: 0; border-top: 1px solid #e5e7eb; margin: 1.4em 0; }
      .doc-page .ProseMirror blockquote, .doc-page .doc-preview blockquote {
        margin: 0.8em 0;
        padding: 0.4em 1em;
        border-left: 3px solid #93c5fd;
        background: #f8fafc;
        color: #334155;
        border-radius: 0 6px 6px 0;
      }
      .doc-page .ProseMirror blockquote p, .doc-page .doc-preview blockquote p { margin: 0.3em 0; }
      .doc-page .ProseMirror strong, .doc-page .doc-preview strong { color: #0f172a; }
      .doc-page .ProseMirror p.is-editor-empty:first-child::before {
        color: #9ca3af;
        content: attr(data-placeholder);
        float: left;
        height: 0;
        pointer-events: none;
      }
      /* Photo slots get the same box model the project page editor gives them
         (styles.css:256-279). Those rules are all scoped to .tiptap, a class
         this surface deliberately does not use - it has its own typography
         above - so without restating them here a "2 photos per page" slot row
         previews STACKED and full-width, while the project page it is authored
         for renders it as a side-by-side pair. Scoped to .doc-page, which
         wraps both the editor and the preview pane.
         The .tiptap-photo selector covers the editor (ProjectImage's NodeView
         wraps each image in that span); the bare img covers the preview, which
         renders the stored HTML directly. Tailwind's preflight sets images to
         display:block, which is what stacks them. */
      /* Tables.
         The editor picks up .tiptap table in styles.css; the preview pane does
         not, because it renders the stored HTML into a plain div with no
         .tiptap class on it. So a template full of tables - which most of the
         built-ins are - previewed borderless, as an unaligned run of text. The
         light palette above is what keeps the header row readable; these rules
         are what make the two panes the same document. */
      .doc-page .ProseMirror table,
      .doc-page .doc-preview table {
        border-collapse: collapse;
        table-layout: fixed;
        width: 100%;
        margin: 1em 0;
      }
      .doc-page .ProseMirror table td, .doc-page .ProseMirror table th,
      .doc-page .doc-preview table td, .doc-page .doc-preview table th {
        border: 1px solid #e2ddd4;
        padding: 0.5em 0.625em;
        vertical-align: top;
        min-width: 3rem;
      }
      .doc-page .ProseMirror table th,
      .doc-page .doc-preview table th {
        background: #faf7f2;
        color: #111827;
        font-weight: 700;
        text-align: left;
      }
      .doc-page .ProseMirror table p,
      .doc-page .doc-preview table p { margin: 0; }
      .doc-page img { max-width: 100%; border-radius: 6px; }
      .doc-page img[width][height] { object-fit: cover; }
      .doc-page img[width][height][alt$="initials" i],
      .doc-page img[width][height][alt$="signature" i] { object-fit: contain; }
      .doc-page p > img,
      .doc-page p > .tiptap-photo { display: inline-block; vertical-align: top; margin-right: 6px; }
      .doc-page p > img:last-child,
      .doc-page p > .tiptap-photo:last-child { margin-right: 0; }
    `}</style>
  );
}

// ---------------------------------------------------------------------------
// Word-style editor surface
// ---------------------------------------------------------------------------
function DocumentEditorSurface({
  editor,
  setEditor,
  saveState,
  onSaveNow,
  onDone,
  onClose,
  aiExit,
}: {
  editor: EditorState;
  /*
   * The setter itself, not a value-only wrapper: TipTap's onUpdate closure and
   * the header controls both write to this state, and a value update from a
   * stale closure would quietly revert whatever the other one just changed.
   */
  setEditor: Dispatch<SetStateAction<EditorState | null>>;
  saveState: SaveState;
  /** Write now and stay (Ctrl+S). */
  onSaveNow: () => void;
  /** Save & close. */
  onDone: () => void;
  onClose: () => void;
  /** Set once Change with AI has changed something, or is about to. */
  aiExit: RefObject<AiExit | null>;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  /** The Add panel. Closed to begin with, so a template opens as a page. */
  const [addOpen, setAddOpen] = useState(false);
  const detected = extractFields(editor.body.html);
  const stylePreset = STYLE_PRESETS.find((p) => p.key === editor.body.style) ?? STYLE_PRESETS[0];
  const relevantPlaceholders = useMemo(
    () => getRelevantPlaceholders(editor.body.style, detected),
    [editor.body.style, detected.join("|")],
  );
  /*
   * How many pages the document runs to, and the name each new page's header
   * carries. Both reach the pagination plugin through refs: it is created once
   * with the editor, and must read the current values, not the first ones.
   */
  const [pageCount, setPageCount] = useState(1);
  const nameRef = useRef(editor.name);
  nameRef.current = editor.name;
  const tiptap = useEditor({
    // Deliberately the same extension set as the project page editor. A
    // template is authored here and rendered there, so anything missing from
    // this list is something a user simply cannot put in their own template -
    // which is why the seeded templates (tables, photo slots, task lists,
    // alignment, colour) were previously impossible to reproduce by hand.
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        link: false,
        underline: false,
      }),
      Placeholder.configure({ placeholder: "Start writing your document…" }),
      Underline,
      TextStyle,
      FontFamily,
      FontSize,
      Color,
      Highlight.configure({ multicolor: true }),
      TaskList,
      TaskItem.configure({ nested: false }),
      LinkExtension.configure({ openOnClick: false }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ProjectImage,
      Spacer,
      CheckField,
      FillField,
      MergeToken,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      TemplateToken,
      BlankHint,
      // Automatic page breaks: a form or photo row that would cross the foot
      // of a page moves to the next one whole, and each new page gets a
      // header - the same rules the PDF export follows.
      Pagination.configure({
        pageContentPx: PAGE_CONTENT_PX,
        headerPx: PAGE_HEADER_PX,
        marginPx: PAGE_IN.margin * PX_PER_IN,
        gapPx: 28,
        // The running header repeats the document's own title (its first
        // heading), so editing that title changes every page. The template's
        // name is only the fallback for a document with no heading.
        headerText: (doc) => documentHeading(doc) || nameRef.current.trim() || "Untitled document",
        onPageCount: (n) => setPageCount(n),
      }),
    ],
    // Placeholders edit as pills and are stored as {{token}} text.
    content: tokensToPills(editor.body.html || "<p></p>", tokenLabel),
    onUpdate: ({ editor: e }) => {
      const html = pillsToTokens(e.getHTML());
      setEditor((prev) => (prev ? { ...prev, body: { ...prev.body, html } } : prev));
    },
  });

  // Sync when switching templates
  useEffect(() => {
    if (!tiptap) return;
    if (pillsToTokens(tiptap.getHTML()) !== (editor.body.html || "<p></p>")) {
      tiptap.commands.setContent(tokensToPills(editor.body.html || "<p></p>", tokenLabel), {
        emitUpdate: false,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.template?.id]);

  // Ctrl+S / Cmd+S saves where the browser would otherwise save the page.
  const saveNowRef = useRef(onSaveNow);
  saveNowRef.current = onSaveNow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNowRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pageBoxRef = useRef<HTMLDivElement | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const ai = useTemplateAi({
    // Read back from the editor, never from the row: what the editor holds has
    // been through its schema, so it is safe to draw as HTML.
    readHtml: () => pillsToTokens(tiptap?.getHTML() ?? ""),
    applyHtml: (html) => {
      if (!tiptap) return html;
      // An ordinary edit: it autosaves, and the toolbar's undo steps over it.
      tiptap.commands.setContent(tokensToPills(html, tokenLabel), { emitUpdate: true });
      return pillsToTokens(tiptap.getHTML());
    },
    currentHtml: editor.body.html,
    name: editor.name,
    trade: editor.body.category,
    photoSlots: {
      "photo-slot": PHOTO_SLOT,
      "photo-before": PHOTO_SLOT_BEFORE,
      "photo-after": PHOTO_SLOT_AFTER,
      signature: SIGNATURE_SLOT_SRC,
      initials: INITIALS_SLOT_SRC,
    },
    labelFor: tokenLabel,
  });
  const aiProposal = ai.proposal;
  useEffect(() => {
    aiExit.current =
      aiProposal || ai.busy || ai.keptAny
        ? {
            busy: ai.busy,
            keep: () => {
              if (aiProposal) void ai.keep();
              return pillsToTokens(tiptap?.getHTML() ?? editor.body.html);
            },
          }
        : null;
  });
  useEffect(
    () => () => {
      aiExit.current = null;
    },
    [aiExit],
  );
  // Closing the tab gets the browser's own question while one is undecided.
  useEffect(() => {
    if (!aiProposal) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [aiProposal]);
  // The request is about the document as it was sent, so hold it still.
  useEffect(() => {
    tiptap?.setEditable(!ai.busy, false);
  }, [tiptap, ai.busy]);

  const proposalRef = useRef<HTMLDivElement | null>(null);
  /** Where the last proposal changed the page, until the page is back. */
  const changedAt = useRef<number | null>(null);

  /*
   * The proposal and the page it becomes are different heights, because only
   * the page has page breaks. Left alone, the same scroll position shows a
   * different part, and a change that was kept looks like it vanished. So go to
   * the part that changed: when it is proposed, and again once it is decided.
   */
  useEffect(() => {
    if (!tiptap) return;
    if (aiProposal) {
      changedAt.current = aiProposal.at;
      const target = proposalRef.current?.children[aiProposal.at];
      target?.scrollIntoView({ block: "center" });
      return;
    }
    let frame = requestAnimationFrame(() => {
      if (tiptap.isDestroyed) return;
      // It landed while the page was off screen, where nothing can be measured.
      refreshPagination(tiptap.view);
      const at = changedAt.current;
      changedAt.current = null;
      if (at === null) return;
      // Once the page breaks are in, which takes a frame of its own.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (tiptap.isDestroyed) return;
          const { doc } = tiptap.state;
          let pos = 0;
          for (let i = 0; i < Math.min(at, doc.childCount - 1); i += 1) {
            pos += doc.child(i).nodeSize;
          }
          const el = tiptap.view.nodeDOM(pos);
          if (el instanceof HTMLElement) el.scrollIntoView({ block: "center" });
        });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [tiptap, aiProposal]);

  // The running header falls back to the name, so redraw it when that changes.
  useEffect(() => {
    if (tiptap && !tiptap.isDestroyed) refreshPagination(tiptap.view);
  }, [tiptap, editor.name]);

  function insertPlaceholder(token: string) {
    if (!tiptap) return;
    stepPastSelectedNode(tiptap);
    tiptap
      .chain()
      .focus()
      .insertContent({ type: "templateToken", attrs: { token, label: tokenLabel(token) } })
      .run();
  }

  /**
   * A section goes below the block the cursor is in, never into the middle of
   * it: added at the cursor itself, one landed inside a table cell or split a
   * paragraph. An empty line is what somebody clears for it, so that is used up.
   */
  function insertSection(html: string) {
    if (!tiptap) return;
    const { $to } = tiptap.state.selection;
    const index = Math.min($to.index(0), tiptap.state.doc.childCount - 1);
    const block = tiptap.state.doc.child(index);
    const start = $to.posAtIndex(index, 0);
    const empty = block.type.name === "paragraph" && block.content.size === 0;
    insertBlocks(
      tiptap,
      empty ? { from: start, to: start + block.nodeSize } : start + block.nodeSize,
      html,
    );
  }

  /** Continues the document's "Photo N" numbering for a photo grid. */
  function nextPhotoIndex(): number {
    let n = 0;
    tiptap?.state.doc.descendants((node) => {
      if (node.type.name === "image") n += 1;
    });
    return n + 1;
  }

  function exportPdf() {
    const html = fillPreview(editor.body.html, "sample");
    const title = editor.name || "Document";
    const win = window.open("", "_blank", "width=900,height=1100");
    if (!win) {
      toast.error("Popup blocked - allow popups to export.");
      return;
    }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(
      title,
    )}</title>
      <link rel="stylesheet" href="${PRINT_FONT_HREF}">
      <style>
        /* Same page box the editor draws its guides against. */
        @page { size: Letter; margin: ${PAGE_IN.margin}in; }
        body { ${DOC_TYPOGRAPHY} color: #111827; margin: 0; }
        /* Sizes in em off the 12pt base, identical to the editor's rules, so
           the two wrap in the same places. */
        body > :first-child { margin-top: 0; }
        h1 { font-size: 2em; font-weight: 700; line-height: 1.2; margin: 0.6em 0 0.35em; letter-spacing: -0.02em; }
        h2 { font-size: 1.25em; font-weight: 600; margin: 1.4em 0 0.45em; }
        h3 { font-size: 1.1em; font-weight: 600; margin: 0.9em 0 0.3em; }
        p { margin: 0.5em 0; }
        ul, ol { margin: 0.4em 0 0.6em 1.4em; }
        li { margin: 0.2em 0; }
        ul[data-type="taskList"] { list-style: none; margin-left: 0; padding-left: 0; }
        ul[data-type="taskList"] li { display: flex; gap: 0.6em; }
        ul[data-type="taskList"] p { margin: 0; }
        hr { border: 0; border-top: 1px solid #e5e7eb; margin: 1.4em 0; }
        blockquote { margin: 0.8em 0; padding: 0.4em 1em; border-left: 3px solid #93c5fd; background: #f8fafc; color: #334155; border-radius: 0 6px 6px 0; }
        /* Tables had NO rules here at all, so a template made of tables - which
           most of the built-in ones are - printed as unaligned runs of text. */
        table { border-collapse: collapse; table-layout: fixed; width: 100%; margin: 1em 0; }
        td, th { border: 1px solid #e2ddd4; padding: 0.5em 0.625em; vertical-align: top; }
        th { background: #faf7f2; font-weight: 700; text-align: left; }
        table p { margin: 0; }
        img { max-width: 100%; }
        p > img { display: inline-block; vertical-align: top; margin-right: 6px; }
        /*
         * "the page breaks the paragraph or photo set up."
         *
         * Nothing here told the printer which blocks are indivisible, so a
         * photo row, a table or a signature block was sliced wherever the page
         * happened to end. These push the break out to the nearest gap between
         * blocks instead - which is also what makes the editor's guides
         * predictive rather than decorative.
         */
        table, tr, img, blockquote, li { break-inside: avoid; page-break-inside: avoid; }
        p:has(> img) { break-inside: avoid; page-break-inside: avoid; }
        /* A heading stranded at the foot of a page belongs with what follows. */
        h1, h2, h3 { break-after: avoid; page-break-after: avoid; }
        span[data-fill-field] { display: inline-block; min-width: 90pt; border-bottom: 1px solid #9ca3af; }
        span[data-kind="check"] { min-width: 0; width: 0.8em; height: 0.8em; border: 1px solid #6b7280; font-size: 1em; }
        .doc-chip { display: inline-block; padding: 0 6pt; border-radius: 999pt; font-size: 0.9em; }
        .doc-chip-filled { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }
        .doc-chip-missing { background: #fef3c7; color: #78350f; border: 1px solid #fcd34d; }
      </style></head><body>${html}<script>window.onload=()=>{document.fonts.ready.then(()=>setTimeout(()=>window.print(),200))};</script></body></html>`);
    win.document.close();
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <ChipStyles />
      {/* Top bar: just what a writer reaches for. Everything about the
          template rather than its words lives under Settings. */}
      <header className="flex flex-wrap items-center gap-2 border-b bg-background px-4 py-2">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={onClose}
          aria-label="Back"
          title="Back"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <Input
          value={editor.name}
          onChange={(e) => {
            const name = e.target.value;
            setEditor((prev) => (prev ? { ...prev, name } : prev));
          }}
          // Reads as the page's title, and shows its box once it is used.
          className="h-9 w-72 min-w-32 max-w-full border-transparent bg-transparent px-2 text-base font-semibold shadow-none [field-sizing:content] hover:border-input focus-visible:border-input supports-[field-sizing:content]:w-auto supports-[field-sizing:content]:max-w-md md:text-base"
          placeholder="Untitled document"
          aria-label="Template name"
        />
        <SaveStatus state={saveState} onRetry={onSaveNow} />
        <div className="ml-auto flex items-center gap-2">
          {ai.status?.available && (
            <Button
              variant={aiOpen ? "secondary" : "ghost"}
              size="sm"
              className="text-sm"
              aria-pressed={aiOpen}
              // While a change waits for an answer, the panel holds the buttons.
              disabled={aiOpen && (!!aiProposal || ai.busy)}
              onClick={() => {
                setMode("edit");
                setAddOpen(false);
                setAiOpen((v) => !v);
              }}
            >
              <Sparkles className="mr-1 h-4 w-4" /> Change with AI
            </Button>
          )}
          <Button
            variant={mode === "preview" ? "secondary" : "ghost"}
            size="sm"
            className="text-sm"
            disabled={!!aiProposal || ai.busy}
            onClick={() => setMode(mode === "edit" ? "preview" : "edit")}
          >
            {mode === "edit" ? (
              <>
                <Eye className="mr-1 h-4 w-4" /> Preview
              </>
            ) : (
              <>
                <Pencil className="mr-1 h-4 w-4" /> Edit
              </>
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label="Template settings"
                title="Settings"
              >
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <stylePreset.icon className="h-3.5 w-3.5" /> {stylePreset.label} template
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {/* The trade it files under. Saved with the body, so it is
                  autosaved alongside everything else the editor changes. */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <span className="flex-1">Trade</span>
                  <span className="ml-3 truncate text-xs text-muted-foreground">
                    {editor.body.category ?? GENERAL_CATEGORY}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                  <DropdownMenuRadioGroup
                    value={editor.body.category ?? GENERAL_CATEGORY}
                    onValueChange={(v) =>
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              body: {
                                ...prev.body,
                                category: v === GENERAL_CATEGORY ? undefined : v,
                              },
                            }
                          : prev,
                      )
                    }
                  >
                    {[GENERAL_CATEGORY, ...CATEGORY_ORDER].map((c) => (
                      <DropdownMenuRadioItem key={c} value={c}>
                        {c}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onSelect={exportPdf}>
                <Download className="mr-2 h-4 w-4" /> Export PDF
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
                {detected.length} field{detected.length === 1 ? "" : "s"} · {pageCount} page
                {pageCount === 1 ? "" : "s"}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" className="text-sm" onClick={onDone} disabled={saveState === "saving"}>
            {saveState === "saving" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Done
          </Button>
        </div>
      </header>

      {/* One row of tools across the top, off the paper. Project-only actions
          (insert a project photo, snippets, running header/footer) are left
          out: a template has no project behind it and uses photo *slots*. */}
      {tiptap && mode === "edit" && !aiProposal && (
        <div className="border-b bg-card text-card-foreground">
          <DocumentToolbar editor={tiptap} compact>
            <Button
              size="sm"
              className="text-sm"
              variant={addOpen ? "secondary" : "default"}
              aria-pressed={addOpen}
              disabled={ai.busy}
              onClick={() => {
                setAiOpen(false);
                setAddOpen((v) => !v);
              }}
            >
              <Plus className="mr-1 h-4 w-4" /> Add
            </Button>
          </DocumentToolbar>
        </div>
      )}

      {/* Body */}
      <div className="relative flex flex-1 overflow-hidden bg-muted/60">
        {/* Horizontal scroll rather than a squeezed page: below about 900px
            the paper no longer fits, and a narrowed column would put the
            guides in the wrong place - which is worse than a scrollbar. */}
        <div className="flex-1 overflow-y-auto overflow-x-auto">
          <div className="mx-auto px-4 py-6" style={{ width: `calc(${PAGE_IN.width}in + 2rem)` }}>
            {aiProposal ? (
              <>
                <div className="mb-3 flex items-center gap-2 text-sm text-foreground">
                  <Sparkles className="h-4 w-4 text-primary" />
                  This is how it would look. Keep or undo it on the right.
                </div>
                <div className="doc-page flow-root" style={{ padding: `${PAGE_IN.margin}in` }}>
                  <div
                    ref={proposalRef}
                    className="doc-preview prose prose-neutral max-w-none prose-headings:font-semibold"
                    // Kept blocks come from the editor and new ones through the
                    // API's sanitiser, so neither is raw.
                    dangerouslySetInnerHTML={{
                      __html: aiProposal.blocks
                        .map((b) => {
                          const html = tokensToPills(b.html, tokenLabel).replace(
                            /<span data-template-field=/g,
                            '<span class="tiptap-template-field" data-template-field=',
                          );
                          return b.changed ? `<div class="doc-ai-new">${html}</div>` : html;
                        })
                        .join(""),
                    }}
                  />
                </div>
              </>
            ) : mode === "preview" ? (
              <>
                <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5" />
                  Preview with example values. Real project details fill in when this template is
                  used.
                </div>
                <div className="doc-page flow-root" style={{ padding: `${PAGE_IN.margin}in` }}>
                  <div
                    className="doc-preview prose prose-neutral max-w-none prose-headings:font-semibold"
                    dangerouslySetInnerHTML={{
                      __html: fillPreview(editor.body.html, "sample"),
                    }}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="doc-page">
                  {/*
                  The printable box, at the size it prints at. Page breaks are
                  drawn inside it by the Pagination extension: a grey gap
                  between sheets, then a header on the new page.
                */}
                  <div
                    ref={pageBoxRef}
                    className="relative flow-root"
                    style={{ padding: `${PAGE_IN.margin}in` }}
                  >
                    {tiptap && (
                      <BlockInserter
                        editor={tiptap}
                        containerRef={pageBoxRef}
                        nextPhotoIndex={nextPhotoIndex}
                      />
                    )}
                    {tiptap && <FieldCard editor={tiptap} containerRef={pageBoxRef} />}
                    {tiptap && <FormFieldCard editor={tiptap} containerRef={pageBoxRef} />}
                    {tiptap && <TableBar editor={tiptap} containerRef={pageBoxRef} />}
                    <EditorContent editor={tiptap} />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        {aiOpen && ai.status?.available && mode === "edit" && (
          <TemplateAiPanel
            ai={ai}
            onClose={() => {
              if (aiProposal) toast.info("Keep or undo the AI change first", { id: "ai-pending" });
              else if (!ai.busy) setAiOpen(false);
            }}
          />
        )}
        {addOpen && !aiOpen && tiptap && mode === "edit" && (
          <AddPanel
            editor={tiptap}
            fields={sidePanelTokens(relevantPlaceholders, detected)}
            detected={detected}
            onField={insertPlaceholder}
            onSection={insertSection}
            nextPhotoIndex={nextPhotoIndex}
            onClose={() => setAddOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

/** The sections most templates want, by their plain names. The rest are one click away. */
const COMMON_SECTIONS: { label: string; preset: string; icon: typeof Plus }[] = [
  { label: "Heading", preset: "Heading", icon: HeadingIcon },
  { label: "Checklist", preset: "Checklist", icon: ListChecks },
  { label: "Change order", preset: "Change order", icon: FileSignature },
  { label: "Sign-off", preset: "Completion sign-off", icon: FileCheck2 },
];

/** How many details to offer before "See all". */
const FIELDS_SHOWN = 8;

/**
 * Everything that can be put on the page, in one place.
 *
 * "i don't know if it's the fonts or the size of the page or all the controls
 * that we have around the sides."
 *
 * There were four toolbar menus (Insert, Insert field, Form field, Add section)
 * and a Fields panel, and which one held a given thing had to be learned. They
 * are grouped here by what happens to the thing afterwards: it is just there,
 * it fills in by itself, or somebody fills it in.
 */
function AddPanel({
  editor,
  fields,
  detected,
  onField,
  onSection,
  nextPhotoIndex,
  onClose,
}: {
  editor: Editor;
  /** The fields this kind of template usually needs, plus any already used. */
  fields: string[];
  detected: string[];
  onField: (token: string) => void;
  onSection: (html: string) => void;
  nextPhotoIndex: () => number;
  onClose: () => void;
}) {
  const [allSections, setAllSections] = useState(false);
  const [allFields, setAllFields] = useState(false);
  /** The tile whose "how many" is showing under it. */
  const [asking, setAsking] = useState<"photos" | "table" | "items" | null>(null);
  const ask = (what: NonNullable<typeof asking>) => () =>
    setAsking((was) => (was === what ? null : what));
  const everyField = [...new Set([...fields, ...PLACEHOLDERS.map((p) => p.token)])];
  const shownFields = allFields ? everyField : fields.slice(0, FIELDS_SHOWN);
  const addPreset = (label: string) => {
    const preset = SECTION_PRESETS.find((p) => p.label === label);
    if (preset) onSection(presetHtml(preset, nextPhotoIndex));
  };
  const more = "mt-2 text-sm font-semibold text-primary hover:underline";

  return (
    // Beside the page where there is room, over its edge on a tablet.
    <aside
      aria-label="Add to page"
      className="absolute inset-y-0 right-0 z-20 w-80 max-w-full overflow-y-auto border-l bg-card p-4 text-card-foreground shadow-xl lg:static lg:shrink-0 lg:shadow-none"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Add to page</h2>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={onClose}
          aria-label="Close the Add panel"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Click on the page where you want it first.</p>

      <section className="mt-5">
        <h3 className="mb-2 text-sm font-semibold text-foreground">Sections</h3>
        {allSections ? (
          <SectionGrid onInsert={onSection} nextPhotoIndex={nextPhotoIndex} />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {COMMON_SECTIONS.slice(0, 1).map((c) => (
              <AddTile
                key={c.label}
                icon={c.icon}
                label={c.label}
                onClick={() => addPreset(c.preset)}
              />
            ))}
            <AddTile
              icon={ImageIcon}
              label="Photos"
              aria-expanded={asking === "photos"}
              onClick={ask("photos")}
            />
            {asking === "photos" && (
              <div className="col-span-2 flex items-center gap-1.5 rounded-lg bg-muted px-3 py-2 text-sm">
                <span className="mr-auto text-muted-foreground">How many in a row?</span>
                {([1, 2, 3, 4] as const).map((n) => (
                  <Button
                    key={n}
                    size="sm"
                    variant="outline"
                    className="h-9 w-9 p-0"
                    aria-label={`${n} ${n === 1 ? "photo" : "photos"} in a row`}
                    onClick={() => onSection(photoRowHtml(n, nextPhotoIndex()))}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            )}
            <AddTile
              icon={TableIcon}
              label="Table"
              aria-expanded={asking === "table"}
              onClick={ask("table")}
            />
            <AddTile
              icon={ListOrdered}
              label="Line items"
              aria-expanded={asking === "items"}
              onClick={ask("items")}
            />
            {(asking === "table" || asking === "items") && (
              <TableSizePicker key={asking} kind={asking} onAdd={onSection} />
            )}
            {COMMON_SECTIONS.slice(1).map((c) => (
              <AddTile
                key={c.label}
                icon={c.icon}
                label={c.label}
                onClick={() => addPreset(c.preset)}
              />
            ))}
          </div>
        )}
        <button type="button" className={more} onClick={() => setAllSections((v) => !v)}>
          {allSections ? "Show fewer" : "See all sections"}
        </button>
      </section>

      <section className="mt-5">
        <h3 className="text-sm font-semibold text-foreground">Fills in by itself</h3>
        <p className="mb-2 text-sm text-muted-foreground">
          Everlumen types these for you from the project and your company details.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {shownFields.map((token) => {
            const used = detected.includes(token);
            return (
              <button
                key={token}
                type="button"
                onClick={() => onField(token)}
                title={used ? `${tokenLabel(token)} is already on the page` : undefined}
                className="flex min-h-9 items-center gap-1 rounded-md bg-blue-100 px-2.5 text-sm font-medium text-blue-900 transition-colors hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:hover:bg-blue-900"
              >
                {tokenLabel(token)}
                {used && <Check className="h-3.5 w-3.5" aria-label="In use" />}
              </button>
            );
          })}
        </div>
        {(allFields || everyField.length > shownFields.length) && (
          <button type="button" className={more} onClick={() => setAllFields((v) => !v)}>
            {allFields ? "Show fewer" : "See all"}
          </button>
        )}
      </section>

      <section className="mt-5">
        <h3 className="mb-2 text-sm font-semibold text-foreground">Someone fills in or signs</h3>
        <FormFieldPicker editor={editor} />
      </section>
    </aside>
  );
}

/**
 * The blocks the section picker offers, each with a small sketch of what it
 * adds so nobody has to insert one to find out.
 */
type SectionThumb =
  | "heading"
  | "paragraph"
  | "bullets"
  | "numbered"
  | "divider"
  | "callout"
  | "company"
  | "photos"
  | "notes"
  | "table"
  | "signature"
  | "approval";

const SECTION_PRESETS: {
  label: string;
  thumb: SectionThumb;
  html: string | ((nextPhoto: number) => string);
}[] = [
  { label: "Heading", thumb: "heading", html: "<h2>New section</h2><p></p>" },
  { label: "Paragraph", thumb: "paragraph", html: "<p>Type here…</p>" },
  {
    label: "Company header",
    thumb: "company",
    html: "<h1>{{company_name}}</h1><p>{{company_address}} · {{company_phone}}</p><table><tbody><tr><th>Project</th><td>{{project_name}}</td><th>Date</th><td>{{date}}</td></tr><tr><th>Client</th><td>{{client_name}}</td><th>Address</th><td>{{project_address}}</td></tr></tbody></table><p></p>",
  },
  {
    label: "Photo grid",
    thumb: "photos",
    html: (next) => `<h3>Photos</h3>${photoRowHtml(3, next)}<p></p>`,
  },
  {
    label: "Checklist",
    thumb: "bullets",
    html: '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>First item</p></li><li data-type="taskItem" data-checked="false"><p>Second item</p></li><li data-type="taskItem" data-checked="false"><p>Third item</p></li></ul>',
  },
  {
    label: "Table",
    thumb: "table",
    html: tableHtml("table", 5),
  },
  {
    label: "Bulleted list",
    thumb: "bullets",
    html: "<ul><li>Item one</li><li>Item two</li><li>Item three</li></ul>",
  },
  {
    label: "Numbered list",
    thumb: "numbered",
    html: "<ol><li>Step one</li><li>Step two</li><li>Step three</li></ol>",
  },
  {
    label: "Photo notes",
    thumb: "notes",
    html: "<h3>Photo notes</h3><ul><li>Location: </li><li>Observation: </li><li>Recommendation: </li></ul>",
  },
  {
    label: "Line items",
    thumb: "table",
    html: tableHtml("items", 5),
  },
  {
    label: "Action items",
    thumb: "table",
    html: "<h3>Action items</h3><table><thead><tr><th>#</th><th>Item</th><th>Owner</th><th>Due</th></tr></thead><tbody><tr><td>1</td><td></td><td></td><td></td></tr><tr><td>2</td><td></td><td></td><td></td></tr></tbody></table>",
  },
  {
    label: "Note / callout",
    thumb: "callout",
    html: "<blockquote><p>Important note.</p></blockquote>",
  },
  { label: "Divider", thumb: "divider", html: "<hr/><p></p>" },
  {
    label: "Signature",
    thumb: "signature",
    html: SIGNATURE_PANEL_HTML,
  },
  {
    label: "Change order",
    thumb: "approval",
    html: (next) => changeOrderSectionHtml(photoRowHtml(2, next)),
  },
  {
    label: "Completion sign-off",
    thumb: "approval",
    html: completionSectionHtml(
      `<p><img src="${PHOTO_SLOT_BEFORE}" width="48%" height="260" alt="Before"><img src="${PHOTO_SLOT_AFTER}" width="48%" height="260" alt="After"></p>`,
    ),
  },
];

type SectionPreset = (typeof SECTION_PRESETS)[number];

function presetHtml(preset: SectionPreset, nextPhotoIndex: () => number): string {
  return typeof preset.html === "function" ? preset.html(nextPhotoIndex()) : preset.html;
}

/** A table on its own, or under its own heading. */
const BLANK_TABLE_RE = /^(<h3>[^<]*<\/h3>)?<table>/;

function firstBlankCell(editor: Editor, from: number): number | null {
  let found: number | null = null;
  const { doc } = editor.state;
  doc.nodesBetween(from, doc.content.size, (node, pos) => {
    if (found !== null) return false;
    if (node.type.name === "tableCell" && !node.textContent) found = pos + 2;
    return true;
  });
  return found;
}

/** Put blocks at a gap between blocks, or in place of one, and leave the caret in them. */
function insertBlocks(editor: Editor, where: number | { from: number; to: number }, html: string) {
  const at = typeof where === "number" ? where : where.from;
  editor.chain().insertContentAt(where, tokensToPills(html, tokenLabel)).run();
  // A new heading or paragraph has its sample words selected, so typing
  // replaces them; anything else just gets the caret beside it.
  const first = editor.state.doc.nodeAt(at);
  const cell = BLANK_TABLE_RE.test(html) ? firstBlankCell(editor, at) : null;
  if (cell !== null) {
    // In the table, where the buttons for more rows and columns show.
    editor.chain().setTextSelection(cell).focus().scrollIntoView().run();
  } else if (!first) {
    editor.commands.focus();
  } else if (first.isTextblock) {
    editor
      .chain()
      .setTextSelection({ from: at + 1, to: at + 1 + first.content.size })
      .focus()
      .scrollIntoView()
      .run();
  } else {
    // Its last block, so the next thing added goes below it and not inside.
    editor
      .chain()
      .setTextSelection(Math.min(at + first.nodeSize, editor.state.doc.content.size))
      .focus()
      .scrollIntoView()
      .run();
  }
}

/** A grey sketch of a block, drawn with bars and boxes. */
function SectionSketch({ kind }: { kind: SectionThumb }) {
  const bar = (w: string, h = "h-1.5", tone = "bg-slate-300") => (
    <div className={cn("rounded-full", h, tone)} style={{ width: w }} />
  );
  switch (kind) {
    case "heading":
      return (
        <div className="space-y-1.5">
          {bar("70%", "h-2.5", "bg-slate-500")}
          {bar("90%")}
        </div>
      );
    case "paragraph":
      return (
        <div className="space-y-1">
          {bar("95%")}
          {bar("88%")}
          {bar("60%")}
        </div>
      );
    case "company":
      return (
        <div className="space-y-1">
          {bar("55%", "h-2", "bg-slate-500")}
          {bar("75%", "h-1")}
          <div className="grid grid-cols-2 gap-0.5 pt-0.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-2 rounded-sm border border-slate-300" />
            ))}
          </div>
        </div>
      );
    case "photos":
      return (
        <div className="space-y-1">
          {bar("40%", "h-1.5", "bg-slate-500")}
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="aspect-square rounded-sm bg-slate-300" />
            ))}
          </div>
        </div>
      );
    case "bullets":
    case "numbered":
    case "notes":
      return (
        <div className="space-y-1">
          {kind === "notes" && bar("45%", "h-1.5", "bg-slate-500")}
          {["80%", "70%", "75%"].map((w, i) => (
            <div key={i} className="flex items-center gap-1">
              {kind === "numbered" ? (
                <span className="text-[7px] font-bold leading-none text-slate-500">{i + 1}</span>
              ) : (
                <span className="h-1 w-1 rounded-full bg-slate-500" />
              )}
              {bar(w, "h-1")}
            </div>
          ))}
        </div>
      );
    case "table":
      return (
        <div className="space-y-1">
          {bar("45%", "h-1.5", "bg-slate-500")}
          <div className="grid grid-cols-4 gap-px overflow-hidden rounded-sm border border-slate-300">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className={cn("h-1.5", i < 4 ? "bg-slate-300" : "bg-white")} />
            ))}
          </div>
        </div>
      );
    case "callout":
      return (
        <div className="space-y-1 border-l-2 border-sky-300 bg-slate-100 py-1 pl-1.5">
          {bar("85%", "h-1")}
          {bar("60%", "h-1")}
        </div>
      );
    case "divider":
      return (
        <div className="flex h-full items-center">
          <div className="h-px w-full bg-slate-400" />
        </div>
      );
    case "approval":
      return (
        <div className="space-y-1">
          {bar("50%", "h-1.5", "bg-slate-500")}
          {["75%", "60%"].map((w) => (
            <div key={w} className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-[1px] border border-slate-500" />
              {bar(w, "h-1")}
            </div>
          ))}
          <div className="h-px w-3/4 bg-slate-500" />
        </div>
      );
    case "signature":
      return (
        <div className="space-y-1.5 pt-1">
          <div className="h-px w-full bg-slate-300" />
          {bar("50%", "h-1")}
          <div className="h-px w-3/4 bg-slate-500" />
          {bar("35%", "h-1")}
        </div>
      );
  }
}

/** Every section, sketched: the Add panel's full list and the margin "+". */
function SectionGrid({
  onInsert,
  nextPhotoIndex,
}: {
  onInsert: (html: string) => void;
  nextPhotoIndex: () => number;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {SECTION_PRESETS.map((p) => (
        <button
          key={p.label}
          type="button"
          onClick={() => onInsert(presetHtml(p, nextPhotoIndex))}
          className="group flex flex-col gap-1.5 rounded-lg border border-border bg-background p-2 text-left transition hover:border-primary hover:bg-primary/5"
        >
          <div className="h-12 rounded-md border border-slate-200 bg-white p-1.5">
            <SectionSketch kind={p.thumb} />
          </div>
          <span className="text-[11.5px] font-semibold text-foreground">{p.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The "+" in the left margin beside whichever block the pointer is over.
 *
 * "it would be nice to add a section to a location on a page as we scroll,
 * currently we have to locate where the cursor is then add a section ...
 * doing this distorts the whole document"
 *
 * Inserting at the cursor put a section wherever the caret happened to be,
 * often inside a table cell or halfway through a paragraph, which split it.
 * This button always adds between blocks: directly below the one beside it,
 * never inside it, so nothing around it moves except down.
 *
 * It sits INSIDE the page's own margin. Hanging it outside the sheet left a
 * strip between the two that belongs to neither, and crossing it counted as
 * leaving the page, so the button vanished before the pointer could reach it.
 */
function BlockInserter({
  editor,
  containerRef,
  nextPhotoIndex,
}: {
  editor: Editor;
  containerRef: RefObject<HTMLDivElement | null>;
  nextPhotoIndex: () => number;
}) {
  const [target, setTarget] = useState<{ top: number; after: number } | null>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const buttonRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = containerRef.current;
    if (!box) return;
    let frame = 0;
    let y = 0;
    const cancel = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const locate = () => {
      frame = 0;
      if (openRef.current || editor.isDestroyed) return;
      const view = editor.view;
      const boxTop = box.getBoundingClientRect().top;
      const doc = view.state.doc;
      let offset = 0;
      for (let i = 0; i < doc.childCount; i++) {
        const node = doc.child(i);
        const dom = view.nodeDOM(offset);
        if (dom instanceof HTMLElement) {
          const r = dom.getBoundingClientRect();
          // A little slack above and below, so the gap between two blocks
          // still belongs to one of them and the button does not flicker.
          if (y >= r.top - 8 && y <= r.bottom + 8) {
            setTarget({ top: r.top - boxTop, after: offset + node.nodeSize });
            return;
          }
        }
        offset += node.nodeSize;
      }
    };
    const onMove = (e: PointerEvent) => {
      // Hold still once the pointer is on the button. Its edge can overlap the
      // next block's slack, and it must not jump away from under a click.
      if (buttonRef.current?.contains(e.target as Node)) {
        cancel();
        return;
      }
      y = e.clientY;
      if (!frame) frame = requestAnimationFrame(locate);
    };
    const onLeave = (e: PointerEvent) => {
      // Lifting a finger also counts as leaving, which would take the button
      // away right after the tap that placed it.
      if (e.pointerType === "touch") return;
      cancel();
      if (!openRef.current) setTarget(null);
    };
    box.addEventListener("pointermove", onMove);
    // A tap on a tablet has no hover, so the touch itself places the button.
    box.addEventListener("pointerdown", onMove);
    box.addEventListener("pointerleave", onLeave);
    return () => {
      cancel();
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerdown", onMove);
      box.removeEventListener("pointerleave", onLeave);
    };
  }, [editor, containerRef]);

  if (!target) return null;

  function insert(html: string) {
    if (!target) return;
    insertBlocks(editor, Math.min(target.after, editor.state.doc.content.size), html);
    setOpen(false);
    setTarget(null);
  }

  return (
    <div
      ref={buttonRef}
      className="doc-chrome absolute z-10"
      style={{ top: target.top, left: "0.3in" }}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Add a section below"
            title="Add a section below"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white shadow-sm transition hover:brightness-95"
          >
            <Plus className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent side="right" align="start" className="w-[23rem] p-3">
          <SectionGrid onInsert={(html) => insert(html)} nextPhotoIndex={nextPhotoIndex} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Where a blue field's value comes from, in words, and what it would be right
 * now when we already know (the company details are the author's own).
 * Mirrors the resolver in apps/api/.../pages.ts.
 */
function fieldSource(
  token: string,
  profile: ReturnType<typeof useProfile>["profile"],
): { from: string; now?: string | null } {
  switch (token) {
    case "company":
    case "company_name":
      return { from: "your company name in Settings › Company", now: profile?.company };
    case "company_address":
      return { from: "your company address in Settings › Company", now: profile?.company_address };
    case "company_phone":
      return { from: "your company phone in Settings › Company", now: profile?.company_phone };
    case "prepared_by":
      return { from: "the name of whoever makes the document" };
    case "job_title":
    case "prepared_by_title":
      return { from: "the job title of whoever makes the document" };
    case "date":
      return { from: "the date the document is made" };
    case "project_address":
      return { from: "the project's address" };
    case "weather":
      return { from: "what is typed in when the document is made" };
    default:
      if (token.startsWith("project_") || token.startsWith("client_")) {
        return { from: `the project's ${tokenLabel(token).toLowerCase()}` };
      }
      return { from: "the project when the document is made" };
  }
}

/**
 * What a blue field is, shown when one is clicked.
 *
 * "The blue tablets are not very intuitive for entering company name etc. ...
 * I didn't know I could delete that and write company name."
 *
 * A pill on its own gave no hint that it fills itself in, so it read as a box
 * to type over, and typing "Everbreeze" over Company name hard-codes one
 * company into a template meant for every job. Clicking a field now says where
 * its value comes from, shows that value when it is already known, and offers
 * the two real choices: keep it, or swap it for fixed text.
 */
function FieldCard({
  editor,
  containerRef,
}: {
  editor: Editor;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const { profile } = useProfile();
  const [field, setField] = useState<{
    pos: number;
    token: string;
    label: string;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    const read = () => {
      const sel = editor.state.selection;
      const box = containerRef.current;
      if (!(sel instanceof NodeSelection) || sel.node.type.name !== "templateToken" || !box) {
        setField(null);
        return;
      }
      const dom = editor.view.nodeDOM(sel.from);
      if (!(dom instanceof HTMLElement)) return setField(null);
      const r = dom.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      setField({
        pos: sel.from,
        token: String(sel.node.attrs.token),
        label: String(sel.node.attrs.label || tokenLabel(String(sel.node.attrs.token))),
        top: r.bottom - b.top + 6,
        left: Math.max(0, Math.min(r.left - b.left, b.width - 300)),
      });
    };
    editor.on("selectionUpdate", read);
    editor.on("transaction", read);
    return () => {
      editor.off("selectionUpdate", read);
      editor.off("transaction", read);
    };
  }, [editor, containerRef]);

  if (!field) return null;
  const source = fieldSource(field.token, profile);

  function replaceWithText() {
    if (!field) return;
    const { state, view } = editor;
    const node = state.doc.nodeAt(field.pos);
    if (!node) return;
    const text = field.label;
    const tr = state.tr.replaceWith(field.pos, field.pos + node.nodeSize, state.schema.text(text));
    // Select the words, so whatever is typed next replaces them.
    tr.setSelection(TextSelection.create(tr.doc, field.pos, field.pos + text.length));
    view.dispatch(tr);
    view.focus();
  }

  return (
    <div
      className="doc-chrome absolute z-30 w-[300px] rounded-lg border border-blue-200 bg-white p-3 text-left font-sans shadow-lg"
      style={{ top: field.top, left: field.left }}
      // Keep the field selected while the card is used.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-blue-900">
        <Sparkles className="h-4 w-4 text-blue-600" /> {field.label} fills in by itself
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        When this template is used on a project, this is replaced with {source.from}. Leave it here
        and there's nothing to type.
      </p>
      {source.now ? (
        <p className="mt-1.5 text-xs text-slate-600">
          Right now that's <span className="font-semibold text-slate-900">{source.now}</span>.
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-7 flex-1 text-xs"
          onClick={replaceWithText}
          title="Replace this field with ordinary text you type yourself"
        >
          <Pencil className="mr-1 h-3.5 w-3.5" /> Type my own text
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-xs text-slate-600"
          onClick={() => editor.chain().focus().deleteSelection().run()}
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
        </Button>
      </div>
    </div>
  );
}

/** The header's "Saved" / "Saving…" / "Unsaved changes" line. */
function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error") {
    return (
      <button
        type="button"
        onClick={onRetry}
        className="flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
      >
        <AlertCircle className="h-3.5 w-3.5" /> Not saved. Retry
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite">
      {state === "saving" ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
        </>
      ) : state === "dirty" ? (
        "Unsaved changes"
      ) : (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-600" /> Saved
        </>
      )}
    </span>
  );
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
