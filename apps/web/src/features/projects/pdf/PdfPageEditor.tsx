import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckSquare,
  FileDown,
  Loader2,
  PenLine,
  Plus,
  Save,
  Signature,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import {
  CHECKED_TEXT,
  isDrawnBox,
  MAX_ANSWER_CHARS,
  MAX_PDF_BOXES,
  newPdfBox,
  PDF_BOX_NAMES,
  pdfBoxesHtml,
  pdfSheetHtml,
  readPdfBoxes,
  type PdfBox,
} from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useMyPermissions } from "@/hooks/use-my-permissions";
import { usePrompt } from "@/hooks/use-prompt";
import { PageTemplateMenu } from "@/features/projects/components/PageTemplateMenu";
import { SharePageButton } from "@/features/projects/components/SharePageButton";
import { SignatureDialog } from "@/features/projects/components/SignatureDialog";
import {
  SendForSignatureDialog,
  SigningStatus,
  isPageLocked,
  usePageSigning,
} from "@/features/projects/components/SendForSignature";
import { savedMessage, useSaveOrDiscard } from "@/features/projects/components/use-save-or-discard";
import { downloadBase64File } from "@/lib/download-file";
import { todayForDocument } from "@/lib/fill-field-input";
import {
  deleteProjectPage,
  generatePagePdf,
  getProjectPage,
  updateProjectPage,
  type PdfPages,
  type ProjectPage,
} from "@/lib/project-pages.functions";
import { cn } from "@/lib/utils";
import { PdfBoxCanvas, personColor, type PlacedBox } from "./PdfBoxCanvas";
import { PdfSheet } from "./PdfSheet";

type Kind = PdfBox["kind"];
const TOOLS: { kind: Kind; icon: typeof Type }[] = [
  { kind: "signature", icon: Signature },
  { kind: "initials", icon: PenLine },
  { kind: "check", icon: CheckSquare },
  { kind: "date", icon: Calendar },
  { kind: "text", icon: Type },
];
const PEOPLE = ["Customer", "Technician"];

let nextId = 1;
const place = (box: PdfBox): PlacedBox => ({ ...box, id: nextId++ });
const placed = (page: LoadedPdfPage) => readPdfBoxes(page.content_html, page.pdf.pages).map(place);

export type LoadedPdfPage = ProjectPage & { pdf: PdfPages };

/**
 * Somebody's own PDF, with boxes put on top for people to fill in and sign. The
 * PDF is never changed: only its name and its boxes are saved.
 */
export function PdfPageEditor({ projectId, loaded }: { projectId: string; loaded: LoadedPdfPage }) {
  const pageId = loaded.id;
  const { pages } = loaded.pdf;
  const navigate = useNavigate();
  const prompt = usePrompt();
  const { can } = useMyPermissions();

  const [title, setTitle] = useState(loaded.title);
  const [boxes, setBoxes] = useState<PlacedBox[]>(() => placed(loaded));
  const [share, setShare] = useState({
    token: loaded.share_token as string | null,
    revoked: !!loaded.revoked_at,
  });
  const [updatedAt, setUpdatedAt] = useState(loaded.updated_at);
  const [selected, setSelected] = useState<number | null>(null);
  const [tool, setTool] = useState<Kind | null>(null);
  const [ghost, setGhost] = useState<{ kind: Kind; x: number; y: number } | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [who, setWho] = useState(PEOPLE[0]);
  const [signing, setSigning] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedByHand, setSavedByHand] = useState(false);
  const [exporting, setExporting] = useState(false);

  const { data: signature, refetch: refetchSignature } = usePageSigning(pageId);
  const locked = isPageLocked(signature);
  // Invoices are kept and shared, not signed.
  const boxable = !locked && !loaded.pdf.invoice;

  const people = useMemo(() => {
    const all = [...PEOPLE];
    for (const name of [...boxes.map((b) => b.who), ...added]) {
      if (name && !all.some((p) => p.toLowerCase() === name.toLowerCase())) all.push(name);
    }
    return all;
  }, [boxes, added]);
  const html = useMemo(() => pdfBoxesHtml(boxes), [boxes]);
  const box = boxes.find((b) => b.id === selected) ?? null;

  // ---------------------------------------------------------------- saving

  const latest = useRef({ title, html });
  latest.current = { title, html };
  const opened = useRef({ title: loaded.title, html });
  const stored = useRef({ title: loaded.title, html });
  const version = useRef(loaded.updated_at);
  const discarded = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const differs = (from: { title: string; html: string }) =>
    latest.current.html !== from.html ||
    (!!latest.current.title.trim() && latest.current.title.trim() !== from.title);

  async function write(next: { title: string; html: string }) {
    const res = await updateProjectPage({
      data: {
        pageId,
        title: next.title,
        contentHtml: next.html,
        expectedUpdatedAt: version.current,
      },
    });
    if (res?.updatedAt) {
      version.current = res.updatedAt;
      setUpdatedAt(res.updatedAt);
    }
    stored.current = next;
  }

  /** Write what is on screen, after anything already on its way. True once it is stored. */
  function flush(): Promise<boolean> {
    const run = chain.current
      .catch(() => {})
      .then(async () => {
        if (discarded.current) return false;
        if (!differs(stored.current)) return true;
        setSaving(true);
        try {
          await write({
            title: latest.current.title.trim() || stored.current.title,
            html: latest.current.html,
          });
          return true;
        } catch (e: any) {
          toast.error(e?.message ?? "Could not save");
          return false;
        } finally {
          setSaving(false);
        }
      });
    chain.current = run;
    return run;
  }

  const settledTitle = useDebouncedValue(title, 1000);
  const settledHtml = useDebouncedValue(html, 1000);
  useEffect(() => {
    if (!locked && differs(stored.current)) void flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledTitle, settledHtml]);

  const changed = (update: () => void) => {
    setSavedByHand(false);
    update();
  };

  const asking = useSaveOrDiscard({
    reportId: pageId,
    save: flush,
    discard: async () => {
      // A save still on its way would otherwise land on a deleted document.
      await chain.current.catch(() => {});
      await deleteProjectPage({ data: { pageId } });
      discarded.current = true;
    },
    revert: async () => {
      discarded.current = true;
      try {
        await chain.current.catch(() => {});
        if (
          stored.current.html !== opened.current.html ||
          stored.current.title !== opened.current.title
        ) {
          await write(opened.current);
        }
      } catch (e: any) {
        // Somebody else's version is the one stored, and it stays.
        if (e?.status === 409) return;
        discarded.current = false;
        throw e;
      }
    },
    accept: () => {
      opened.current = {
        title: latest.current.title.trim() || stored.current.title,
        html: latest.current.html,
      };
    },
  });

  useBlocker({
    shouldBlockFn: async () => {
      if (asking.undecided || (!locked && differs(opened.current))) return asking.shouldStay();
      return false;
    },
    enableBeforeUnload: () => !locked && differs(stored.current),
  });

  /** Sending fills in and locks the stored boxes, so the ones here are out of date. */
  async function reload() {
    await refetchSignature();
    try {
      const { page } = await getProjectPage({ data: { pageId } });
      if (!page.pdf) return;
      const fresh = placed(page as LoadedPdfPage);
      const now = { title: page.title, html: pdfBoxesHtml(fresh) };
      stored.current = now;
      opened.current = now;
      version.current = page.updated_at;
      setTitle(page.title);
      setBoxes(fresh);
      setUpdatedAt(page.updated_at);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not load the document");
    }
  }

  const status = signature?.signing?.status ?? null;
  const shownStatus = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!signature) return;
    const before = shownStatus.current;
    shownStatus.current = status;
    if (before !== undefined && before !== status) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, status]);

  async function save() {
    if (!(await flush())) return;
    const { made } = asking;
    asking.keep();
    setSavedByHand(true);
    toast.success(made ? savedMessage(made) : "Document saved");
  }

  async function download() {
    setExporting(true);
    try {
      if (!(await flush())) return;
      const res = await generatePagePdf({ data: { pageId } });
      downloadBase64File(res.pdfBase64, res.filename);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not download it");
    } finally {
      setExporting(false);
    }
  }

  // ---------------------------------------------------------------- boxes

  function put(kind: Kind, page: number, at: { x: number; y: number }) {
    if (boxes.length >= MAX_PDF_BOXES) {
      toast.error(`A PDF can hold ${MAX_PDF_BOXES} boxes.`);
      return;
    }
    const next = place(newPdfBox(kind, who, page, at, pages[page]));
    changed(() => setBoxes((all) => [...all, next]));
    setSelected(next.id);
    setTool(null);
  }

  const change = (id: number, patch: Partial<PdfBox>) =>
    changed(() => setBoxes((all) => all.map((b) => (b.id === id ? { ...b, ...patch } : b))));

  function remove(id: number) {
    const gone = boxes.find((b) => b.id === id);
    if (!gone) return;
    changed(() => setBoxes((all) => all.filter((b) => b.id !== id)));
    setSelected(null);
    toast("Box removed", {
      action: { label: "Undo", onClick: () => changed(() => setBoxes((all) => [...all, gone])) },
    });
  }

  async function addPerson() {
    const name = (
      await prompt({
        title: "Add a person",
        description: "Who else fills in or signs this? For example Property manager.",
        label: "Who they are",
      })
    )
      ?.trim()
      .slice(0, 40);
    if (!name) return;
    setAdded((all) => [...all, name]);
    setWho(people.find((p) => p.toLowerCase() === name.toLowerCase()) ?? name);
  }

  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  function toolMove(e: PointerEvent, kind: Kind) {
    const from = dragFrom.current;
    if (!from) return;
    if (!dragged.current && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
    dragged.current = true;
    setGhost({ kind, x: e.clientX, y: e.clientY });
  }

  function toolDrop(e: PointerEvent, kind: Kind) {
    dragFrom.current = null;
    setGhost(null);
    if (!dragged.current) return;
    const sheet = document
      .elementsFromPoint(e.clientX, e.clientY)
      .find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.page !== undefined);
    if (!sheet) return;
    const r = sheet.getBoundingClientRect();
    put(kind, Number(sheet.dataset.page), {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    });
  }

  function toolClick(kind: Kind, fromKeyboard: boolean) {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (!fromKeyboard) {
      setTool((t) => (t === kind ? null : kind));
      setSelected(null);
      return;
    }
    // No pointer to say where: the middle of whichever page is on screen.
    const middle = window.innerHeight / 2;
    const sheets = [...document.querySelectorAll<HTMLElement>("[data-page]")];
    const on = sheets.find((el) => el.getBoundingClientRect().bottom > middle) ?? sheets[0];
    if (on) put(kind, Number(on.dataset.page), { x: 0.5, y: 0.5 });
  }

  // ---------------------------------------------------------------- page

  return (
    <div className="min-h-screen bg-muted/30 pb-20">
      <div className="sticky top-14 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label="Back to documents"
              onClick={() =>
                navigate({
                  to: "/projects/$projectId",
                  params: { projectId },
                  search: { panel: "documents", folder: loaded.folder_id ?? undefined },
                })
              }
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <Input
              aria-label="Document name"
              value={title}
              readOnly={locked}
              maxLength={200}
              title={title}
              onChange={(e) => changed(() => setTitle(e.target.value))}
              onBlur={() => !title.trim() && setTitle(stored.current.title)}
              className="h-8 w-full min-w-40 max-w-xl border-none bg-transparent px-1 text-base font-extrabold shadow-none focus-visible:ring-1"
            />
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="hidden lg:inline" aria-live="polite">
              {saving
                ? "Saving…"
                : asking.undecided
                  ? "New document"
                  : `Last updated ${new Date(updatedAt).toLocaleString()}`}
            </span>
            {!locked && (
              <Button size="sm" variant="outline" onClick={() => void save()}>
                {saving ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : savedByHand ? (
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                {savedByHand ? "Saved" : "Save"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void download()}
              disabled={exporting}
            >
              {exporting ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="mr-1.5 h-3.5 w-3.5" />
              )}
              Download
            </Button>
            {can("share_links") && (
              <SharePageButton
                pageId={pageId}
                title={title}
                share={share}
                primary={loaded.pdf.invoice}
                onChange={(next) => {
                  setShare(next);
                  // Somebody may be opening it, so it is no longer a draft to throw away.
                  if (!next.revoked) asking.keep();
                }}
              />
            )}
            {boxable && signature?.available && can("send_contracts") && (
              <Button
                size="sm"
                onClick={async () => {
                  if (await flush()) setSendOpen(true);
                }}
              >
                <PenLine className="mr-1.5 h-3.5 w-3.5" />
                Send for signature
              </Button>
            )}
            {can("manage_templates") && (
              <PageTemplateMenu
                pageId={pageId}
                title={title}
                projectName={null}
                sourceTemplateId={loaded.sourceTemplateId}
                flush={flush}
              />
            )}
          </div>
        </div>
      </div>

      <SigningStatus signing={signature?.signing ?? null} onChanged={reload} />

      {!boxable ? (
        <div className="mx-auto max-w-[850px] px-4 py-6">
          <PdfSheet
            html={pdfSheetHtml(
              pages,
              html,
              locked && signature?.signing?.status !== "completed" ? "" : undefined,
            )}
          />
        </div>
      ) : (
        <div className="mx-auto grid max-w-[1320px] gap-5 px-4 py-5 lg:grid-cols-[210px_minmax(0,1fr)_240px] lg:items-start">
          <aside className="sticky top-32 z-10 max-h-[calc(100vh-9rem)] space-y-4 overflow-y-auto rounded-xl border border-border bg-card p-3 lg:p-4">
            <div>
              <h2 className="mb-2 text-xs font-bold text-muted-foreground">Who fills it in</h2>
              <div className="flex flex-wrap gap-1.5 lg:flex-col">
                {people.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={who === name}
                    onClick={() => setWho(name)}
                    className={cn(
                      "flex min-h-9 items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold",
                      who === name ? "border-primary bg-primary/10" : "border-border bg-background",
                    )}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ background: personColor(people, name) }}
                    />
                    <span className="truncate">{name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void addPerson()}
                  className="flex min-h-9 items-center gap-2 rounded-lg border border-dashed border-border px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" /> Person
                </button>
              </div>
            </div>
            <div>
              <h2 className="mb-2 text-xs font-bold text-muted-foreground">
                {tool
                  ? `Now press the page where the ${PDF_BOX_NAMES[tool].toLowerCase()} goes`
                  : "Drag a box onto the page"}
              </h2>
              <div className="flex flex-wrap gap-1.5 lg:flex-col">
                {TOOLS.map(({ kind, icon: Icon }) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={tool === kind}
                    className={cn(
                      "flex min-h-10 cursor-grab touch-none select-none items-center gap-2 rounded-lg border px-3 text-sm font-semibold active:cursor-grabbing",
                      tool === kind
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:border-primary",
                    )}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      dragged.current = false;
                      dragFrom.current = { x: e.clientX, y: e.clientY };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => toolMove(e, kind)}
                    onPointerUp={(e) => toolDrop(e, kind)}
                    onPointerCancel={() => {
                      dragFrom.current = null;
                      setGhost(null);
                    }}
                    onClick={(e) => toolClick(kind, e.detail === 0)}
                  >
                    <Icon className="h-4 w-4" />
                    {PDF_BOX_NAMES[kind]}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <PdfBoxCanvas
            pages={pages}
            boxes={boxes}
            people={people}
            selected={selected}
            placing={!!tool}
            onSelect={setSelected}
            onPlace={(page, at) => tool && put(tool, page, at)}
            onChange={change}
            onRemove={remove}
          />

          <aside className="sticky bottom-3 z-10 rounded-xl border border-border bg-card p-4 lg:bottom-auto lg:top-32">
            <h2 className="mb-3 text-sm font-bold">This box</h2>
            {box ? (
              <BoxDetails
                key={box.id}
                box={box}
                people={people}
                onChange={(patch) => change(box.id, patch)}
                onRemove={() => remove(box.id)}
                onSign={() => setSigning(true)}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {boxes.length
                  ? "Press a box to change it. Your PDF stays exactly as it is."
                  : "Put a box where people sign or fill something in. Your PDF stays exactly as it is."}
              </p>
            )}
          </aside>
        </div>
      )}

      {ghost && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rounded border-2 border-dashed px-4 py-1.5 text-xs font-bold"
          style={{
            left: ghost.x,
            top: ghost.y,
            color: personColor(people, who),
            borderColor: personColor(people, who),
            background: `${personColor(people, who)}26`,
          }}
        >
          {PDF_BOX_NAMES[ghost.kind]}
        </div>
      )}

      <SignatureDialog
        open={signing && !!box}
        who={box ? `${box.who} ${box.kind}` : "Signature"}
        signed={!!box?.value}
        onSign={(png) => {
          if (box) change(box.id, { value: png });
          setSigning(false);
        }}
        onClear={() => {
          if (box) change(box.id, { value: "" });
          setSigning(false);
        }}
        onClose={() => setSigning(false)}
      />
      <SendForSignatureDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        pageId={pageId}
        title={title}
        html={html}
        nowhereToSign="There is nowhere to sign yet. Drag a Signature box onto the page, then send it."
        onSent={() => {
          asking.keep();
          void reload();
        }}
      />
      {asking.dialog}
    </div>
  );
}

function BoxDetails({
  box,
  people,
  onChange,
  onRemove,
  onSign,
}: {
  box: PlacedBox;
  people: string[];
  onChange: (patch: Partial<PdfBox>) => void;
  onRemove: () => void;
  onSign: () => void;
}) {
  const drawn = isDrawnBox(box.kind);
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-1">
      <label className="block font-semibold">
        Filled in by
        <Select value={box.who} onValueChange={(who) => onChange({ who })}>
          <SelectTrigger className="mt-1" aria-label="Filled in by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {people.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      {!drawn && (
        <label className="block font-semibold">
          Name
          <Input
            className="mt-1"
            value={box.label}
            maxLength={80}
            onChange={(e) => onChange({ label: e.target.value })}
            onBlur={() => !box.label.trim() && onChange({ label: PDF_BOX_NAMES[box.kind] })}
          />
        </label>
      )}
      {!drawn && (
        <label className="flex items-center gap-2 font-semibold">
          <Checkbox
            checked={box.required}
            onCheckedChange={(v) => onChange({ required: v === true })}
          />
          Must be filled in
        </label>
      )}
      {box.kind === "check" ? (
        <label className="flex items-center gap-2 font-semibold">
          <Checkbox
            checked={!!box.value}
            onCheckedChange={(v) => onChange({ value: v === true ? CHECKED_TEXT : "" })}
          />
          Tick it now
        </label>
      ) : drawn ? (
        <Button size="sm" variant="outline" onClick={onSign}>
          <PenLine className="mr-1.5 h-3.5 w-3.5" />
          {box.value ? "Change what is signed" : "Sign it here now"}
        </Button>
      ) : (
        <label className="block font-semibold">
          Fill it in now (optional)
          <span className="mt-1 flex gap-1.5">
            <Input
              value={box.value}
              maxLength={MAX_ANSWER_CHARS}
              placeholder={`Left for ${box.who}`}
              onChange={(e) => onChange({ value: e.target.value })}
            />
            {box.kind === "date" && !box.value && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9"
                onClick={() => onChange({ value: todayForDocument() })}
              >
                Today
              </Button>
            )}
          </span>
        </label>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="justify-start text-destructive hover:text-destructive"
        onClick={onRemove}
      >
        <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Remove box
      </Button>
    </div>
  );
}
