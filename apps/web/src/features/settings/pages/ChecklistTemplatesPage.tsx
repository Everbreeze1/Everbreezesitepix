import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Plus,
  Trash2,
  Loader2,
  ClipboardList,
  Archive,
  ArchiveRestore,
  Copy,
  Sparkles,
  CheckSquare,
  Star,
  MoreHorizontal,
  Eye,
  MessageSquareText,
  ListChecks,
  ListPlus,
  Lock,
  Search,
  Camera,
  Ruler,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { supabase } from "@/integrations/everlumen/client";
import { useAuth } from "@/hooks/use-auth";
import { useConfirm } from "@/hooks/use-confirm";
import { usePrompt } from "@/hooks/use-prompt";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { BulkAddItemsDialog } from "@/components/BulkAddItemsDialog";
import { SURFACE_CARD } from "@/components/ui/surface";
import {
  REFERENCE_CARD_INTERACTIVE,
  REFERENCE_CARD_META,
  REFERENCE_CHIP,
  REFERENCE_EYEBROW,
} from "@/components/ui/reference";
import { cn } from "@/lib/utils";
import {
  DragHandle,
  QuietInput,
  QuietTextarea,
  RequiredToggle,
  SaveStatus,
  StatChip,
} from "@/components/builder/builder-ui";
import { restrictToVerticalAxis } from "@/components/builder/builder-tokens";
import { useAutosave } from "@/components/builder/use-autosave";
import { STARTER_TEMPLATES } from "@/features/settings/components/checklist-starters";
import {
  ChecklistAiButton,
  ChecklistAiPanel,
  ChecklistAiReview,
  AiExitDialog,
  aiIsBusy,
  useChecklistAi,
  useScrollToChange,
} from "@/features/settings/components/ChecklistAi";
import { checklistSignature } from "@/lib/checklist-ai";
import {
  CONDITION_TINTS,
  SEVERITY_TINTS,
  TYPE_META,
  TYPE_ORDER,
  type ItemType,
} from "@/lib/checklist-items";
import { GENERAL_CATEGORY, categoryIcon, makeCategoryRank } from "@/lib/template-categories";
import { TradeSelect } from "@/components/builder/TradeSelect";
import { useCompanySetup } from "@/hooks/use-company-setup";
import { useTemplateAuthoringAccess } from "@/hooks/use-template-authoring-access";
import {
  CONDITION_OPTIONS,
  MEASUREMENT_UNITS,
  SEVERITY_LEVELS,
  normalizeUnit,
  tradeCategoryFor,
} from "@everlumen/shared";

interface Template {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
  /**
   * The trade this checklist belongs to, or null for one filed under nothing.
   *
   * Optional rather than merely nullable: a database that predates
   * 20260828000000_checklist_template_trades.sql does not return the column at
   * all, and every reader here treats a missing one as "General".
   */
  category?: string | null;
}
interface TemplateItem {
  id: string;
  template_id: string;
  position: number;
  label: string;
  required: boolean;
  item_type: ItemType;
  description: string | null;
  /** What a Number item measures in; null for every other type. */
  unit: string | null;
  /** The crew must attach a photo to this item before completing. */
  photo_required: boolean;
}

/** Every column a `TemplateItem` needs, so each select returns the same shape. */
const TEMPLATE_ITEM_COLUMNS =
  "id, template_id, position, label, required, item_type, description, unit, photo_required";

/** What an item says and where it sits: everything that gets written back. */
const ITEM_FIELDS = [
  "position",
  "label",
  "required",
  "item_type",
  "description",
  "unit",
  "photo_required",
] as const;

const TABLES = {
  templates: "checklist_templates",
  items: "checklist_template_items",
} as const;

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}

export function ChecklistTemplatesPage({
  embedded = false,
  createOpen: createOpenProp,
  onCreateOpenChange,
  showActions = true,
}: {
  embedded?: boolean;
  /**
   * The create dialog, controlled from outside.
   *
   * The Templates hub renders this library's one primary action in the page
   * hero, where the mockup puts it - level with the title, not in a row below
   * it - so the hub owns the button and has to be able to open this dialog.
   * Left uncontrolled (the standalone `/settings/checklists` route) it behaves
   * exactly as it did.
   */
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  /** False when the caller renders the create button in its own chrome. */
  showActions?: boolean;
} = {}) {
  const access = useTemplateAuthoringAccess();

  if (access.loading) {
    return (
      <div className="flex min-h-40 items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!access.canAuthor) {
    return (
      <div className={embedded ? "py-2" : "px-5 py-8 md:px-10"}>
        {!embedded && <PageHeader title="Checklist templates" />}
        <Card className={cn(SURFACE_CARD, "mx-auto max-w-2xl p-8 text-center")}>
          <Lock className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-extrabold text-foreground">
            Checklist authoring is restricted
          </p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {!access.isPaid
              ? "Creating and editing checklist templates is available on Pro and Team plans."
              : "Only account Owners, Admins, and Managers can create or edit checklist templates."}
          </p>
        </Card>
      </div>
    );
  }

  return <ChecklistTemplatesBuilder embedded={embedded} showActions={showActions} />;
}

function ChecklistTemplatesBuilder({
  embedded = false,
  showActions = true,
  createOpenProp,
  onCreateOpenChange,
}: {
  embedded?: boolean;
  showActions?: boolean;
  /** Controlled by the hub when it owns the hero button, local otherwise. */
  createOpenProp?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
} = {}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [pane, setPane] = useState<"list" | "editor">("list");
  const [createOpenState, setCreateOpenState] = useState(false);
  /** Controlled by the hub when it owns the hero button, local otherwise. */
  const createOpen = createOpenProp ?? createOpenState;
  const setCreateOpen = onCreateOpenChange ?? setCreateOpenState;
  const [startersOpen, setStartersOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [focusItemId, setFocusItemId] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  /** Which blueprints reference each checklist template, keyed by ref_id. */
  const [blueprintRefs, setBlueprintRefs] = useState<Map<string, Set<string>>>(new Map());
  const [blueprintNames, setBlueprintNames] = useState<Map<string, string>>(new Map());

  /*
   * The company's trade, from the account setup wizard. It orders the rail and
   * the Starters dialog, so this tab answers the same question the Documents
   * tab does rather than being the one place the answer stopped mattering.
   */
  const { profile: company } = useCompanySetup();
  const rank = useMemo(
    () => makeCategoryRank(company.industry, company.trades),
    [company.industry, company.trades],
  );
  const ownTrade = tradeCategoryFor(company.industry);

  /**
   * One save model for everything on this screen. Name and description used to
   * sit behind an Edit → Save → Cancel round trip while the items below them
   * autosaved on blur; two contradictory contracts in one panel is why saving
   * felt unreliable. Now every field debounces into the same queue and reports
   * through the same status line.
   */
  const save = useAutosave(
    (table, id, patch) =>
      supabase
        .from(table as any)
        .update(patch)
        .eq("id", id)
        .then((r: any) => {
          if (r.error) throw r.error;
        }),
    { onError: (e: any) => toast.error(e?.message ?? "Couldn't save that change") },
  );

  const load = async () => {
    setLoading(true);
    const { data: tpls } = await supabase
      .from(TABLES.templates as any)
      .select("id, name, description, archived, created_at, updated_at, category")
      .order("created_at", { ascending: true });
    const list = ((tpls as any[]) ?? []) as Template[];
    setTemplates(list);
    if (list.length) {
      const ids = list.map((t) => t.id);
      const { data: its } = await supabase
        .from(TABLES.items as any)
        .select(TEMPLATE_ITEM_COLUMNS)
        .in("template_id", ids)
        .order("position", { ascending: true });
      setItems(((its as any[]) ?? []) as TemplateItem[]);
      /*
       * "Used in N blueprints" needs to know which blueprints reference each
       * checklist, and the editor's meta line wants those blueprints' names -
       * one read for both, so the card grid and the editor never disagree.
       */
      const { data: refRows } = await supabase
        .from("project_template_items" as any)
        .select("project_template_id, ref_id")
        .eq("kind", "checklist");
      const byRef = new Map<string, Set<string>>();
      for (const r of (refRows as any[]) ?? []) {
        const set = byRef.get(r.ref_id) ?? new Set<string>();
        set.add(r.project_template_id);
        byRef.set(r.ref_id, set);
      }
      setBlueprintRefs(byRef);
      const { data: bpRows } = await supabase.from("project_templates" as any).select("id, name");
      setBlueprintNames(new Map(((bpRows as any[]) ?? []).map((b) => [b.id, b.name])));
      setSelectedId((cur) =>
        cur && list.some((t) => t.id === cur)
          ? cur
          : (list.find((t) => !t.archived)?.id ?? list[0]?.id ?? null),
      );
    } else {
      setItems([]);
      setBlueprintRefs(new Map());
      setBlueprintNames(new Map());
      setSelectedId(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const visibleTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates
      .filter((t) => showArchived || !t.archived)
      .filter(
        (t) =>
          !q || t.name.toLowerCase().includes(q) || (t.description ?? "").toLowerCase().includes(q),
      );
  }, [templates, showArchived, search]);

  /*
   * The rail, split by trade rather than one flat alphabetical run.
   *
   * Same reasoning and the same ordering function as the Documents tab: a
   * company that told us their trade sees it first, and General - which is
   * where every checklist made before trades existed sits - stays at the top
   * because it holds their own work.
   *
   * Rendered as headings inside the rail only when there is more than one
   * group, since a single "Electrical" heading over the whole list is a row of
   * chrome that says nothing.
   */
  const railSections = useMemo<Array<[string, Template[]]>>(() => {
    const byTrade = new Map<string, Template[]>();
    for (const t of visibleTemplates) {
      const key = t.category || GENERAL_CATEGORY;
      const list = byTrade.get(key);
      if (list) list.push(t);
      else byTrade.set(key, [t]);
    }
    return [...byTrade.entries()].sort(
      (a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]),
    );
  }, [visibleTemplates, rank]);

  /**
   * The starter library, their trade first. Stable order within a trade.
   *
   * An uncategorised starter sorts last rather than through `rank`, which puts
   * General at the very top - correct in the rail, where General holds the
   * team's own checklists, and exactly backwards here, where it would push a
   * trade-less starter above the one written for their trade.
   */
  const starterOrder = useMemo(
    () =>
      [...STARTER_TEMPLATES].sort(
        (a, b) =>
          (a.category ? rank(a.category) : Number.MAX_SAFE_INTEGER) -
            (b.category ? rank(b.category) : Number.MAX_SAFE_INTEGER) ||
          a.name.localeCompare(b.name),
      ),
    [rank],
  );

  const selected = templates.find((t) => t.id === selectedId) ?? null;
  const selectedItems = useMemo(
    () => items.filter((i) => i.template_id === selectedId).sort((a, b) => a.position - b.position),
    [items, selectedId],
  );
  const requiredCount = selectedItems.filter((i) => i.required).length;
  const typeCount = new Set(selectedItems.map((i) => i.item_type)).size;

  /** The blueprints referencing `templateId`, for the card chips and the editor meta line. */
  const refsOf = (templateId: string) => blueprintRefs.get(templateId) ?? new Set<string>();
  const usedInNames = useMemo(
    () =>
      selected
        ? ([...refsOf(selected.id)]
            .map((bpId) => blueprintNames.get(bpId))
            .filter((n): n is string => !!n) as string[])
        : ([] as string[]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, blueprintRefs, blueprintNames],
  );

  /* ---------------------------------------------------------- templates */

  const selectTemplate = async (id: string) => {
    await save.flush();
    setSelectedId(id);
    setPane("editor");
  };

  const closeToList = () => {
    void save.flush();
    setPane("list");
  };

  /** After an AI change, leaving asks whether to save it. */
  const backToList = () => {
    if (aiIsBusy(ai)) return;
    const was = opened.current;
    const changed =
      !!selected &&
      !!was &&
      checklistSignature(selected.name, selectedItems) !== checklistSignature(was.name, was.items);
    if (ai.proposal || (ai.keptAny && changed)) setAskOnExit(true);
    else closeToList();
  };

  /* The mockup's explicit Save, over an autosave base: flush whatever is
   * debounced and report through the same status line as every other save. */
  const saveChecklist = async () => {
    if (aiIsBusy(ai)) return;
    if (ai.proposal) {
      setAskOnExit(true);
      return;
    }
    await save.flush();
    toast.success("Checklist saved");
  };

  const createTemplate = async (
    name: string,
    description: string | null,
    category?: string | null,
  ) => {
    if (!user) return null;
    const { data, error } = await supabase
      .from(TABLES.templates as any)
      .insert({
        created_by: user.id,
        name: name.trim(),
        description: description?.trim() || null,
        category: category ?? null,
      })
      .select("id")
      .single();
    if (error || !data) {
      toast.error(error?.message ?? "Failed to create template");
      return null;
    }
    return (data as any).id as string;
  };

  const submitCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    const id = await createTemplate(newName, newDesc);
    setCreating(false);
    if (!id) return;
    setNewName("");
    setNewDesc("");
    setCreateOpen(false);
    setSelectedId(id);
    setPane("editor");
    await load();
    /*
     * Deliberately lands on the empty state rather than inserting a blank row.
     *
     * It used to `addItem("checkbox", id, 0)` here - one database round trip
     * for a nameless row, focused before the author had decided anything, which
     * silently framed "build a template" as twenty more of the same. The empty
     * state now offers "Paste a list" as its primary action and "Add one item"
     * beside it, so the choice is the author's and the bulk path is the one
     * that reads first.
     *
     * Not auto-opening the paste dialog from here on purpose: it would mean
     * unmounting this dialog and mounting another in the same beat, and Radix
     * only releases the body scroll lock once the first has finished animating
     * out. A button the user presses is worth more than a modal that appears.
     */
  };

  const createFromStarter = async (s: (typeof STARTER_TEMPLATES)[number]) => {
    setCreating(true);
    try {
      // The starter's trade comes with it, so a copied checklist lands under
      // the right heading instead of in General for the author to refile.
      const id = await createTemplate(s.name, s.description, s.category ?? null);
      if (!id) return;
      const { error } = await supabase.from(TABLES.items as any).insert(
        s.items.map((it, idx) => ({
          template_id: id,
          position: idx,
          label: it.label,
          required: !!it.required,
          item_type: it.item_type,
          description: it.description ?? null,
          unit: normalizeUnit(it.unit),
          photo_required: !!it.photo_required,
        })),
      );
      if (error) toast.error(error.message);
      else toast.success(`Created “${s.name}”`);
      setSelectedId(id);
      setPane("editor");
      setStartersOpen(false);
      await load();
    } finally {
      setCreating(false);
    }
  };

  const duplicateTemplate = async (t: Template) => {
    const id = await createTemplate(`${t.name} (copy)`, t.description, t.category ?? null);
    if (!id) return;
    const its = items.filter((i) => i.template_id === t.id).sort((a, b) => a.position - b.position);
    if (its.length) {
      const { error } = await supabase.from(TABLES.items as any).insert(
        its.map((it, idx) => ({
          template_id: id,
          position: idx,
          label: it.label,
          required: it.required,
          item_type: it.item_type,
          description: it.description,
          unit: it.unit,
          photo_required: it.photo_required,
        })),
      );
      if (error) toast.error(error.message);
    }
    toast.success("Template duplicated");
    setSelectedId(id);
    await load();
  };

  const toggleArchived = async (t: Template) => {
    setTemplates((xs) => xs.map((x) => (x.id === t.id ? { ...x, archived: !x.archived } : x)));
    const ok = await save.runImmediate(() =>
      supabase
        .from(TABLES.templates as any)
        .update({ archived: !t.archived })
        .eq("id", t.id),
    );
    if (!ok)
      setTemplates((xs) => xs.map((x) => (x.id === t.id ? { ...x, archived: t.archived } : x)));
    else toast.success(t.archived ? "Template restored" : "Template archived");
  };

  const deleteTemplate = async (t: Template) => {
    if (
      !(await confirm({
        title: "Delete template",
        description: `“${t.name}” and all of its items will be removed. Checklists already added to a project keep their copy.`,
        confirmText: "Delete template",
        variant: "destructive",
      }))
    )
      return;
    const { error } = await supabase
      .from(TABLES.templates as any)
      .delete()
      .eq("id", t.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (selectedId === t.id) {
      setSelectedId(null);
      setPane("list");
    }
    void load();
  };

  const updateTemplate = (id: string, patch: Partial<Template>) => {
    setTemplates((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    save.queueSave(TABLES.templates, id, patch as Record<string, unknown>);
  };

  /* -------------------------------------------------------------- items */

  /**
   * The next free position, from max+1 rather than the array's length.
   *
   * Length is only correct while positions are a gapless 0..n-1 run, and
   * `deleteItem` doesn't renumber the survivors - so deleting a middle item and
   * adding another handed the new row a number one of its siblings already
   * held, and two items then sorted arbitrarily against each other.
   */
  const nextPosition = (templateId: string) =>
    items
      .filter((i) => i.template_id === templateId)
      .reduce((max, i) => Math.max(max, i.position), -1) + 1;

  /**
   * Push a set of rows down one slot to open a gap, locally first and then on
   * the server. Both insert-below paths - `duplicateItem` and `addItem`'s
   * `after` option - go through here, so "make room at N+1" has exactly one
   * implementation rather than two that can drift.
   *
   * The gaps `deleteItem` leaves behind can't cause a collision: a displaced
   * row at p > source lands at p+1 >= source+2, and every row that isn't
   * displaced keeps a number at or below source. Slot source+1 is free by
   * construction, gapless run or not.
   *
   * Every result is checked and the writes report through the shared status
   * line, the way `handleDragEnd` already does it. `duplicateItem` used to fire
   * them bare - and since the query builder resolves to `{ error }` instead of
   * rejecting, a failed shift left the screen showing an order the database
   * didn't have, with no toast, until the next load put two rows on one number.
   */
  const shiftDown = async (displaced: TemplateItem[]) => {
    if (!displaced.length) return;
    const ids = new Set(displaced.map((d) => d.id));
    setItems((xs) => xs.map((x) => (ids.has(x.id) ? { ...x, position: x.position + 1 } : x)));
    const ok = await save.runImmediate(async () => {
      const results = await Promise.all(
        displaced.map((d) =>
          supabase
            .from(TABLES.items as any)
            .update({ position: d.position + 1 })
            .eq("id", d.id),
        ),
      );
      const bad = results.find((r: any) => r?.error);
      if (bad) throw (bad as any).error;
    });
    // Refetch rather than roll back: these are independent requests, so a
    // failure can be partial - some rows moved, some didn't - and no local undo
    // is right for both. `runImmediate` has already surfaced the error.
    if (!ok) {
      // Flush before refetching. `load()` replaces `items` from the database
      // but leaves the autosave queue holding its pending patch, which then
      // lands afterwards with no re-render - so a label the user was mid-way
      // through typing would disappear from the screen and still be saved.
      // `selectTemplate` flushes ahead of a swap for the same reason.
      await save.flush();
      await load();
    }
  };

  /**
   * One insert at a time. `addItem` computes the new position from the render
   * closure, so two invocations inside a single round trip - Enter key
   * auto-repeat, or an impatient double-press - both read the same `items` and
   * both land on `after.position + 1`, reintroducing exactly the duplicate
   * positions the rest of this file works to prevent.
   */
  const addingRef = useRef(false);

  const addItem = async (
    type: ItemType = "checkbox",
    { templateId, after }: { templateId?: string; after?: TemplateItem } = {},
  ) => {
    const tplId = templateId ?? after?.template_id ?? selectedId;
    if (!tplId || addingRef.current) return;
    addingRef.current = true;
    try {
      /*
       * Appends by default; `after` drops the new row directly below a specific
       * one, which is the only thing Enter on a mid-list row can honestly mean.
       * This used to append unconditionally, so Enter on item 3 of 20 built item
       * 21 and then dragged the caret down there with it.
       *
       * `displaced` is snapshotted before the await, while `items` still excludes
       * the row being inserted.
       */
      const displaced = after
        ? items.filter((i) => i.template_id === tplId && i.position > after.position)
        : [];
      const position = after ? after.position + 1 : nextPosition(tplId);
      const { data, error } = await supabase
        .from(TABLES.items as any)
        .insert({
          template_id: tplId,
          label: "",
          required: false,
          position,
          item_type: type,
        })
        .select(TEMPLATE_ITEM_COLUMNS)
        .single();
      if (error || !data) {
        toast.error("Couldn't add that item");
        return;
      }
      const item = data as unknown as TemplateItem;
      setItems((xs) => [...xs, item]);
      setFocusItemId(item.id);
      // Not awaited: the order is already right locally, and making the caret
      // wait on one round trip per displaced row would buy nothing.
      void shiftDown(displaced);
    } finally {
      addingRef.current = false;
    }
  };

  /** One insert for the whole pasted list rather than a round trip per line. */
  const addItemsBulk = async (labels: string[], type: ItemType) => {
    if (!selectedId || !labels.length) return;
    const start = nextPosition(selectedId);
    const { data, error } = await supabase
      .from(TABLES.items as any)
      .insert(
        labels.map((label, idx) => ({
          template_id: selectedId,
          position: start + idx,
          label,
          required: false,
          item_type: type,
        })),
      )
      .select(TEMPLATE_ITEM_COLUMNS);
    if (error) {
      toast.error(error.message ?? "Couldn't add those items");
      return;
    }
    setItems((xs) => [...xs, ...(((data as any[]) ?? []) as TemplateItem[])]);
    save.markSaved();
    toast.success(`${labels.length} item${labels.length === 1 ? "" : "s"} added`);
  };

  const updateItem = (id: string, patch: Partial<TemplateItem>) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    save.queueSave(TABLES.items, id, patch as Record<string, unknown>);
  };

  const deleteItem = async (id: string) => {
    const prev = items;
    setItems((xs) => xs.filter((x) => x.id !== id));
    const ok = await save.runImmediate(() =>
      supabase
        .from(TABLES.items as any)
        .delete()
        .eq("id", id),
    );
    if (!ok) setItems(prev);
  };

  const duplicateItem = async (source: TemplateItem) => {
    const displaced = selectedItems.filter((i) => i.position > source.position);
    const { data, error } = await supabase
      .from(TABLES.items as any)
      .insert({
        template_id: source.template_id,
        position: source.position + 1,
        label: source.label,
        required: source.required,
        item_type: source.item_type,
        description: source.description,
        unit: source.unit,
        photo_required: source.photo_required,
      })
      .select(TEMPLATE_ITEM_COLUMNS)
      .single();
    if (error || !data) {
      toast.error("Couldn't duplicate that item");
      return;
    }
    setItems((xs) => [...xs, data as unknown as TemplateItem]);
    await shiftDown(displaced);
  };

  /* ----------------------------------------------------------------- AI */

  /**
   * Make the open checklist read exactly like `next`, in the database and here.
   *
   * New rows go in before old ones come out, so a failure part way leaves
   * something extra to delete rather than something lost. Used for keeping an
   * AI change and for putting the old list back, where a removed row returns
   * as a new one.
   */
  const replaceItems = async (name: string, next: TemplateItem[]): Promise<boolean> => {
    if (!selected) return false;
    const templateId = selected.id;
    await save.flush();
    const current = new Map(selectedItems.map((i) => [i.id, i]));
    const target = next.map((item, position) => ({ ...item, template_id: templateId, position }));
    const added = target.filter((i) => !current.has(i.id));
    const moved = target.filter((i) => {
      const was = current.get(i.id);
      return was && ITEM_FIELDS.some((f) => was[f] !== i[f]);
    });
    const kept = new Set(target.map((i) => i.id));
    const removed = [...current.keys()].filter((id) => !kept.has(id));
    const fields = (i: TemplateItem) => Object.fromEntries(ITEM_FIELDS.map((f) => [f, i[f]]));
    let inserted: TemplateItem[] = [];

    const ok = await save.runImmediate(async () => {
      if (added.length) {
        const { data, error } = await supabase
          .from(TABLES.items as any)
          .insert(added.map((i) => ({ template_id: templateId, ...fields(i) })))
          .select(TEMPLATE_ITEM_COLUMNS);
        if (error) throw error;
        inserted = ((data as any[]) ?? []) as TemplateItem[];
      }
      const results = await Promise.all(
        moved.map((i) =>
          supabase
            .from(TABLES.items as any)
            .update(fields(i))
            .eq("id", i.id),
        ),
      );
      const bad = results.find((r: any) => r?.error);
      if (bad) throw (bad as any).error;
      if (removed.length) {
        const { error } = await supabase
          .from(TABLES.items as any)
          .delete()
          .in("id", removed);
        if (error) throw error;
      }
    });
    if (!ok) {
      await load();
      return false;
    }
    setItems((xs) => [
      ...xs.filter((x) => x.template_id !== templateId),
      ...target.filter((i) => current.has(i.id)),
      ...inserted,
    ]);
    if (name.trim() && name !== selected.name) updateTemplate(templateId, { name });
    return true;
  };

  const [aiOpen, setAiOpen] = useState(false);
  const ai = useChecklistAi<TemplateItem>({
    name: selected?.name ?? "",
    items: selectedItems,
    trade: selected?.category ?? ownTrade,
    blank: (item) => ({ id: "", template_id: "", position: 0, description: null, ...item }),
    apply: replaceItems,
    resetKey: pane === "editor" ? (selectedId ?? undefined) : undefined,
  });
  const listRef = useRef<HTMLDivElement>(null);
  useScrollToChange(ai.proposal, listRef);

  /** The name and items the open checklist had when it opened, to go back to. */
  const opened = useRef<{ id: string; name: string; items: TemplateItem[] } | null>(null);
  useEffect(() => {
    if (pane !== "editor") opened.current = null;
    // Not before its items are here: a list that looks empty while it loads is
    // not one to go back to.
    else if (!loading && selected && opened.current?.id !== selected.id) {
      opened.current = { id: selected.id, name: selected.name, items: selectedItems };
    }
  }, [pane, loading, selected, selectedItems]);

  const [askOnExit, setAskOnExit] = useState(false);
  const saveAiAndClose = async () => {
    setAskOnExit(false);
    if (ai.proposal && !(await ai.keep())) return;
    toast.success("Checklist saved");
    closeToList();
  };
  const discardAndClose = async () => {
    setAskOnExit(false);
    const was = opened.current;
    if (was && !(await replaceItems(was.name, was.items))) return;
    closeToList();
  };
  const aiEmpty = !selectedItems.some((i) => i.label.trim());
  /** The request is about the list as it was sent, so hold it still. */
  const aiLocked = ai.busy || !!ai.proposal;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = selectedItems.findIndex((i) => i.id === active.id);
    const newIndex = selectedItems.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(selectedItems, oldIndex, newIndex);
    setItems((xs) => {
      const others = xs.filter((x) => x.template_id !== selectedId);
      return [...others, ...reordered.map((r, idx) => ({ ...r, position: idx }))];
    });
    const ok = await save.runImmediate(async () => {
      const results = await Promise.all(
        reordered.map((r, idx) =>
          supabase
            .from(TABLES.items as any)
            .update({ position: idx })
            .eq("id", r.id),
        ),
      );
      const bad = results.find((r: any) => r?.error);
      if (bad) throw (bad as any).error;
    });
    // `runImmediate` returns a boolean precisely so callers can reconcile.
    // Discarding it left the list showing the dropped order after a failed
    // write, and every later load snapped it back with no explanation.
    if (!ok) {
      await save.flush();
      await load();
    }
  };

  /* --------------------------------------------------------------- view */

  const headerActions = showActions ? (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => setStartersOpen(true)}>
        <Sparkles className="mr-1.5 h-4 w-4" />
        Starters
      </Button>
      <Button size="sm" onClick={() => setCreateOpen(true)}>
        <Plus className="mr-1.5 h-4 w-4" />
        New checklist
      </Button>
    </div>
  ) : null;

  const embeddedPage = showActions ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="text-[12.5px] font-semibold text-primary hover:underline cursor-pointer"
          onClick={() => setStartersOpen(true)}
        >
          or start from a pre-built checklist
        </span>
      </div>
    </div>
  ) : undefined;

  return (
    <div className={embedded ? "" : "w-full px-4 pb-24 pt-4 sm:px-10 md:pt-6"}>
      {pane === "editor" && selected ? null : embedded ? (
        embeddedPage
      ) : (
        <PageHeader
          backTo="/settings"
          backLabel="Settings"
          eyebrow="Workspace tools"
          title="Checklist templates"
          description="Reusable inspection and service checklists - checkboxes, ratings, measurements, and pass/fail results."
          actions={headerActions}
        />
      )}

      {loading ? (
        <Card className={cn(SURFACE_CARD, "mt-6 flex items-center justify-center p-12")}>
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </Card>
      ) : templates.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No templates yet"
          description="Start from a pre-built inspection or build your own. Either way you can rename, reorder, and retype every item after."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setStartersOpen(true)}>
                <Sparkles className="mr-1.5 h-4 w-4" />
                Start from a template
              </Button>
              <Button variant="outline" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Blank template
              </Button>
            </div>
          }
          className="mt-6"
        />
      ) : selected && pane === "editor" ? (
        /* ============ EDITOR: the mockup's full-page checklist editor ============ */
        <div className="mt-6 w-full pb-10">
          <div className="flex items-center gap-1.5 text-[12.5px] text-faint">
            <button
              type="button"
              onClick={backToList}
              className="cursor-pointer font-semibold text-primary transition-colors hover:underline"
            >
              Checklists
            </button>
            <span>/</span>
            <span className="truncate">{selected.name}</span>
          </div>

          <div className="mt-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0 max-w-[560px] flex-1">
              <QuietInput
                value={selected.name}
                onChange={(e) => updateTemplate(selected.id, { name: e.target.value })}
                placeholder="Checklist name"
                aria-label="Checklist name"
                disabled={aiLocked}
                className="text-2xl font-bold leading-tight tracking-[-0.01em] text-foreground"
              />
              <QuietTextarea
                value={selected.description ?? ""}
                onChange={(e) =>
                  updateTemplate(selected.id, { description: e.target.value || null })
                }
                placeholder="When should the crew fill this out?"
                aria-label="Description"
                className="mt-0.5 text-[13.5px] leading-snug text-muted-foreground"
              />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {!aiOpen && (
                <ChecklistAiButton ai={ai} empty={aiEmpty} onClick={() => setAiOpen(true)} />
              )}
              <Button variant="outline" size="sm" onClick={backToList}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void saveChecklist()}>
                Save checklist
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Template actions"
                    disabled={aiLocked}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onClick={() => setPreviewOpen(true)}>
                    <Eye className="mr-2 h-4 w-4" />
                    Preview
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void duplicateTemplate(selected)}>
                    <Copy className="mr-2 h-4 w-4" />
                    Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void toggleArchived(selected)}>
                    {selected.archived ? (
                      <>
                        <ArchiveRestore className="mr-2 h-4 w-4" />
                        Restore
                      </>
                    ) : (
                      <>
                        <Archive className="mr-2 h-4 w-4" />
                        Archive
                      </>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => void deleteTemplate(selected)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete template
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="mt-2 text-[12.5px] leading-snug text-faint">
            {usedInNames.length > 0
              ? "Used in " +
                usedInNames.length +
                " project template" +
                (usedInNames.length === 1 ? "" : "s") +
                " · " +
                usedInNames.slice(0, 3).join(", ") +
                (usedInNames.length > 3 ? ", …" : "")
              : "Not used in any project templates yet"}{" "}
            · Edited {timeAgo(selected.updated_at)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <StatChip icon={ListChecks}>
              {selectedItems.length} item{selectedItems.length === 1 ? "" : "s"}
            </StatChip>
            {requiredCount > 0 && (
              <StatChip>
                <span className="text-amber-600 dark:text-amber-400">{requiredCount} required</span>
              </StatChip>
            )}
            {typeCount > 1 && <StatChip>{typeCount} answer types</StatChip>}
            <TradeSelect
              value={selected.category ?? null}
              onChange={(v) => {
                setTemplates((prev) =>
                  prev.map((t) => (t.id === selected.id ? { ...t, category: v } : t)),
                );
                void supabase
                  .from(TABLES.templates as any)
                  .update({ category: v })
                  .eq("id", selected.id)
                  .then((r: any) => {
                    if (r.error) {
                      toast.error(r.error.message);
                      void load();
                    }
                  });
              }}
            />
            <span className="ml-auto">
              <SaveStatus state={save.state} />
            </span>
          </div>

          {selected.archived && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-[11.5px] font-semibold text-muted-foreground">
              <Archive className="h-3.5 w-3.5" />
              Archived - it won't show up when adding a checklist to a project.
            </div>
          )}

          <div ref={listRef} className="mt-8 flex flex-col gap-5 lg:flex-row lg:items-start">
            {aiOpen && ai.status?.available && (
              <div className="w-full shrink-0 lg:sticky lg:top-4 lg:order-2 lg:w-auto">
                <ChecklistAiPanel
                  ai={ai}
                  empty={aiEmpty}
                  kept="Kept and saved."
                  onClose={() => setAiOpen(false)}
                />
              </div>
            )}
            {ai.proposal ? (
              <div className="min-w-0 flex-1">
                <ChecklistAiReview proposal={ai.proposal} />
              </div>
            ) : (
              <fieldset
                disabled={ai.busy}
                className={cn("min-w-0 flex-1", ai.busy && "opacity-60")}
              >
                <div>
                  <div className={REFERENCE_EYEBROW}>Items</div>
                  <div className="mt-2.5 overflow-hidden rounded-[12px] border border-border bg-card">
                    {selectedItems.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <p className="text-sm font-semibold text-foreground">No items yet</p>
                        <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
                          Most checklists already exist somewhere - a spec, an email, a punch list.
                          Paste it in and every line becomes an item.
                        </p>
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                          <Button size="sm" onClick={() => setBulkOpen(true)}>
                            <ListPlus className="mr-1.5 h-4 w-4" />
                            Paste a list
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void addItem()}>
                            <Plus className="mr-1.5 h-4 w-4" />
                            Add one item
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        modifiers={[restrictToVerticalAxis]}
                        onDragEnd={handleDragEnd}
                      >
                        <SortableContext
                          items={selectedItems.map((i) => i.id)}
                          strategy={verticalListSortingStrategy}
                        >
                          <ul className="divide-y divide-border">
                            {selectedItems.map((it, idx) => (
                              <ItemRow
                                key={it.id}
                                index={idx}
                                item={it}
                                autoFocus={focusItemId === it.id}
                                onFocused={() => setFocusItemId(null)}
                                onChange={(patch) => updateItem(it.id, patch)}
                                onDelete={() => void deleteItem(it.id)}
                                onDuplicate={() => void duplicateItem(it)}
                                onAddAfter={() => void addItem(it.item_type, { after: it })}
                              />
                            ))}
                          </ul>
                        </SortableContext>
                      </DndContext>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void addItem()}
                      className="flex h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      Add item…
                    </button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-10"
                      onClick={() => setBulkOpen(true)}
                    >
                      <ListPlus className="mr-1.5 h-4 w-4" />
                      Paste a list
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 shrink-0 text-muted-foreground"
                          aria-label="Add an item with a specific answer type"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                          Add with answer type
                        </DropdownMenuLabel>
                        {TYPE_ORDER.map((t) => {
                          const m = TYPE_META[t];
                          const I = m.icon;
                          return (
                            <DropdownMenuItem key={t} onClick={() => void addItem(t)}>
                              <I className="mr-2 h-4 w-4" />
                              <span className="flex-1">
                                {m.label}
                                <span className="block text-[11px] text-muted-foreground">
                                  {m.hint}
                                </span>
                              </span>
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </fieldset>
            )}
          </div>
        </div>
      ) : (
        /* ============ LIST: the mockup's card grid ============ */
        <div className="mt-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 sm:max-w-[300px]">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search checklists…"
                aria-label="Search checklists"
                className="h-full w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/70"
              />
            </div>
            <Button
              variant="ghost"
              size="sm"
              className={cn("h-9 text-xs font-semibold", showArchived && "text-foreground")}
              onClick={() => setShowArchived((s) => !s)}
            >
              <Archive className="mr-1.5 h-3.5 w-3.5" />
              Show archived
            </Button>
          </div>

          {visibleTemplates.length === 0 ? (
            <Card className={cn(SURFACE_CARD, "p-12 text-center")}>
              <ClipboardList className="mx-auto h-6 w-6 text-muted-foreground/60" />
              <p className="mt-3 text-sm font-semibold text-foreground">
                No checklists match “{search}”.
              </p>
            </Card>
          ) : (
            railSections.map(([heading, list]) => {
              const TradeIcon = categoryIcon(heading);
              return (
                <section key={heading} className="space-y-3">
                  {railSections.length > 1 && (
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                        <TradeIcon className="h-4 w-4" />
                      </span>
                      <h3 className="text-sm font-bold tracking-tight text-foreground">
                        {heading}
                      </h3>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                        {list.length}
                      </span>
                      {heading === ownTrade && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.6px] text-primary">
                          Yours
                        </span>
                      )}
                      <span className="h-px flex-1 bg-border/60" />
                    </div>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {list.map((t) => {
                      const count = items.filter((i) => i.template_id === t.id).length;
                      const used = refsOf(t.id).size;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void selectTemplate(t.id)}
                          className={cn(
                            REFERENCE_CARD_INTERACTIVE,
                            "flex cursor-pointer flex-col items-start gap-3 p-5 text-left",
                            t.archived && "opacity-70",
                          )}
                        >
                          <span className="flex items-center gap-2.5">
                            <ClipboardList className="h-5 w-5 shrink-0 text-primary" />
                            <span className="text-[14.5px] font-semibold leading-snug">
                              {t.name}
                            </span>
                          </span>
                          <span className="flex flex-wrap gap-1.5">
                            <span className={REFERENCE_CHIP}>
                              {count} item{count === 1 ? "" : "s"}
                            </span>
                            <span className={REFERENCE_CHIP}>
                              Used in {used} project template{used === 1 ? "" : "s"}
                            </span>
                          </span>
                          <span className={REFERENCE_CARD_META}>
                            Edited {timeAgo(t.updated_at)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex min-h-[150px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[13px] border border-dashed border-border text-faint transition-colors hover:border-primary/50 hover:text-muted-foreground"
          >
            <Plus className="h-[22px] w-[22px]" />
            <span className="text-[13px] font-medium">Build a new checklist</span>
          </button>
        </div>
      )}

      {/* ---------------------------------------------------------- dialogs */}

      <AiExitDialog
        open={askOnExit}
        onOpenChange={setAskOnExit}
        onDiscard={() => void discardAndClose()}
        onSave={() => void saveAiAndClose()}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New checklist template</DialogTitle>
            <DialogDescription>
              Name it after the job it covers. You can paste your whole list in next.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="tpl-name">Name</Label>
              <Input
                id="tpl-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newName.trim()) {
                    e.preventDefault();
                    void submitCreate();
                  }
                }}
                placeholder="e.g. Pre-pour inspection"
                autoFocus
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="tpl-desc">Description (optional)</Label>
              <Textarea
                id="tpl-desc"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                rows={2}
                placeholder="When should the crew fill this out?"
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submitCreate()} disabled={!newName.trim() || creating}>
              {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Create template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={startersOpen} onOpenChange={setStartersOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Start from a proven checklist</DialogTitle>
            <DialogDescription>
              Each one comes fully populated. Rename, reorder, or delete anything after.
            </DialogDescription>
          </DialogHeader>
          {/*
            Sorted, not grouped. Ten cards is short enough to scan in one pass,
            so headings would cost more space than they save - but which card is
            FIRST still matters, and after the setup wizard that is the one for
            their trade. Same ordering function as the rail and the Documents
            tab, so all three agree.
          */}
          <div className="grid max-h-[60vh] gap-3 overflow-y-auto sm:grid-cols-2">
            {starterOrder.map((s) => {
              const TradeIcon = categoryIcon(s.category ?? GENERAL_CATEGORY);
              return (
                <Card key={s.name} className={cn(SURFACE_CARD, "flex flex-col p-4")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-display text-lg font-bold tracking-[-0.01em]">
                      {s.name}
                    </div>
                    {s.category === ownTrade && (
                      <span className="mt-1 shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.6px] text-primary">
                        Your trade
                      </span>
                    )}
                  </div>
                  {s.category && (
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground">
                      <TradeIcon className="h-3 w-3" />
                      {s.category}
                    </div>
                  )}
                  <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
                    {s.description}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1">
                    {[...new Set(s.items.map((i) => i.item_type))].map((t) => {
                      const m = TYPE_META[t];
                      const I = m.icon;
                      return (
                        <span
                          key={t}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                            m.tint,
                          )}
                        >
                          <I className="h-3 w-3" />
                          {m.short}
                        </span>
                      );
                    })}
                  </div>
                  <div className="mt-3 text-[11px] font-semibold text-muted-foreground">
                    {s.items.length} items · {s.items.filter((i) => i.required).length} required
                  </div>
                  <Button
                    size="sm"
                    className="mt-3 w-full"
                    onClick={() => void createFromStarter(s)}
                    disabled={creating}
                  >
                    Use this template
                  </Button>
                </Card>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      <BulkAddItemsDialog<ItemType>
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onAdd={addItemsBulk}
        types={TYPE_ORDER.map((t) => ({
          value: t,
          label: TYPE_META[t].short,
          icon: TYPE_META[t].icon,
        }))}
        defaultType="checkbox"
        description={`One per line - they'll be appended to “${selected?.name ?? "this template"}”. Bullets and numbering are stripped automatically.`}
      />

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Field preview</DialogTitle>
            <DialogDescription>
              How “{selected?.name}” looks to the crew on a project.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-1.5 overflow-y-auto rounded-2xl border border-border bg-muted/25 p-3">
            {selectedItems.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                Add an item to see the preview.
              </p>
            ) : (
              selectedItems.map((it) => <PreviewRow key={it.id} item={it} />)
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ====================================================================== */

function ItemRow({
  index,
  item,
  autoFocus,
  onFocused,
  onChange,
  onDelete,
  onDuplicate,
  onAddAfter,
}: {
  index: number;
  item: TemplateItem;
  autoFocus: boolean;
  onFocused: () => void;
  onChange: (patch: Partial<TemplateItem>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onAddAfter: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const removed = useRef(false);
  const promptFor = usePrompt();
  // Helper text is opt-in per item - an always-present empty textarea under
  // every row was most of what made this list feel like a form to survive.
  const [showHelp, setShowHelp] = useState(!!item.description);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);

  const meta = TYPE_META[item.item_type] ?? TYPE_META.checkbox;
  const Icon = meta.icon;

  const remove = () => {
    if (removed.current) return;
    removed.current = true;
    onDelete();
  };

  /**
   * Discard a never-named row, but only once focus actually leaves it -
   * otherwise reaching for the type chip on a row you just added would delete
   * it out from under you.
   */
  const discardIfUnnamed = (e: React.FocusEvent<HTMLInputElement>) => {
    if (item.label.trim()) return;
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.closest("li")?.contains(next)) return;
    remove();
  };

  return (
    <li
      data-ai-row
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group px-1.5 py-2.5 transition-colors hover:bg-muted/40 sm:px-2",
        // `relative`, because z-index is inert on a static box: this read
        // `z-30` and did nothing at all, so the row being dragged was painted
        // in plain DOM order and the rows below it clipped its lift shadow.
        // The value has to stay under the sticky BuilderTitleBar (z-10) and
        // AppHeader (z-20) - at z-30 it would have floated over both.
        isDragging && "relative z-[5] opacity-90 shadow-[0px_14px_28px_-18px_rgba(16,25,41,0.55)]",
      )}
    >
      <div className="flex items-center gap-1.5">
        <DragHandle {...attributes} {...listeners} />
        <span className="w-5 shrink-0 text-right text-[11px] font-bold tabular-nums text-muted-foreground/60">
          {index + 1}
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={`${meta.label} - click to change`}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-wide transition-opacity hover:opacity-80",
                meta.tint,
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{meta.short}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Answer type
            </DropdownMenuLabel>
            {TYPE_ORDER.map((t) => {
              const m = TYPE_META[t];
              const I = m.icon;
              return (
                <DropdownMenuItem key={t} onClick={() => onChange({ item_type: t })}>
                  <I className="mr-2 h-4 w-4" />
                  <span className="flex-1">
                    {m.label}
                    <span className="block text-[11px] text-muted-foreground">{m.hint}</span>
                  </span>
                  {item.item_type === t && (
                    <CheckSquare className="ml-2 h-3.5 w-3.5 text-primary" />
                  )}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <QuietInput
          ref={inputRef}
          value={item.label}
          onChange={(e) => onChange({ label: e.target.value })}
          onBlur={discardIfUnnamed}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (item.label.trim()) onAddAfter();
              else e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.currentTarget.blur();
            } else if (e.key === "Backspace" && !item.label) {
              e.preventDefault();
              remove();
            }
          }}
          placeholder="What does the crew check?"
          aria-label="Item label"
        />

        {/* Badge the exception, not the rule: most items are optional, so an
            always-on OPTIONAL pill was a uniform badge on twenty rows carrying
            no information. Marking one required moved into the ⋯ menu below
            rather than behind a hover-reveal - `group-hover` compiles inside
            `@media (hover: hover)`, so on a tablet the control would have been
            permanently invisible, and it is the only way to set this flag. */}
        {item.required && <RequiredToggle required onToggle={(v) => onChange({ required: v })} />}

        {item.photo_required && (
          <button
            type="button"
            onClick={() => onChange({ photo_required: false })}
            title="Photo required - click to make it optional"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-500/40 bg-orange-500/12 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-orange-700 dark:text-orange-300"
          >
            <Camera className="h-3 w-3" />
            <span className="hidden sm:inline">Photo</span>
          </button>
        )}

        {item.item_type === "numeric" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Measurement unit"
                className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted/60"
              >
                <Ruler className="h-3 w-3" />
                {item.unit ?? "Unit"}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-72 w-44 overflow-y-auto">
              <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Measured in
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onChange({ unit: null })}>No unit</DropdownMenuItem>
              {MEASUREMENT_UNITS.map((u) => (
                <DropdownMenuItem key={u} onClick={() => onChange({ unit: u })}>
                  <span className="flex-1">{u}</span>
                  {item.unit === u && <CheckSquare className="ml-2 h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  void promptFor({
                    title: "Measurement unit",
                    description: "Shown next to the number, for example ft, sq ft or psi.",
                    label: "Unit",
                    defaultValue: item.unit ?? "",
                    confirmText: "Save unit",
                  }).then((raw) => {
                    if (raw !== null) onChange({ unit: normalizeUnit(raw) });
                  })
                }
              >
                Other…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-60"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Item actions"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => onChange({ required: !item.required })}>
              <AlertCircle className="mr-2 h-4 w-4" />
              {item.required ? "Make optional" : "Mark required"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onChange({ photo_required: !item.photo_required })}>
              <Camera className="mr-2 h-4 w-4" />
              {item.photo_required ? "Photo optional" : "Require a photo"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setShowHelp((s) => !s)}>
              <MessageSquareText className="mr-2 h-4 w-4" />
              {showHelp || item.description ? "Hide helper text" : "Add helper text"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate}>
              <Copy className="mr-2 h-4 w-4" />
              Duplicate item
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={remove}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete item
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Indent lines up with the type chip - the chip's width varies by label. */}
      {(showHelp || item.description) && (
        <div className="pl-[52px] pr-9">
          <QuietTextarea
            value={item.description ?? ""}
            onChange={(e) => onChange({ description: e.target.value || null })}
            placeholder="Helper text shown under this item in the field…"
            aria-label="Helper text"
            className="text-xs text-muted-foreground"
          />
        </div>
      )}
    </li>
  );
}

/** Read-only rendering of one item as the crew answers it. */
function PreviewRow({ item }: { item: TemplateItem }) {
  const label = item.label || "Untitled item";
  const header = (
    <div className="flex items-center gap-2">
      <span className="flex-1 text-sm font-medium">{label}</span>
      {item.required && (
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-amber-600 dark:text-amber-400">
          Required
        </span>
      )}
      {item.photo_required && (
        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-orange-600 dark:text-orange-400">
          <Camera className="h-3 w-3" />
          Photo
        </span>
      )}
    </div>
  );

  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      {item.item_type === "checkbox" ? (
        <div className="flex items-center gap-3">
          <Checkbox checked={false} disabled aria-hidden />
          {header}
        </div>
      ) : (
        header
      )}
      {item.description && (
        <p className="mt-1 text-[11px] text-muted-foreground">{item.description}</p>
      )}

      {item.item_type === "rating" && (
        <div className="mt-2 flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className="h-5 w-5 text-muted-foreground/40" />
          ))}
        </div>
      )}
      {(item.item_type === "pass_fail" || item.item_type === "yes_no") && (
        <div className="mt-2 flex gap-1.5">
          {(item.item_type === "pass_fail" ? ["Pass", "Fail"] : ["Yes", "No"]).map((v) => (
            <span
              key={v}
              className="rounded-lg border border-border px-3 py-1 text-xs font-semibold text-muted-foreground"
            >
              {v}
            </span>
          ))}
        </div>
      )}
      {item.item_type === "severity" && (
        <div className="mt-2 flex flex-wrap gap-1">
          {SEVERITY_LEVELS.map((l) => (
            <span
              key={l.value}
              className={cn(
                "flex min-w-[52px] flex-col items-center rounded-lg border px-1.5 py-0.5",
                SEVERITY_TINTS[l.value],
              )}
            >
              <span className="text-xs font-bold leading-none">{l.value}</span>
              <span className="text-[9px] font-semibold uppercase">{l.label}</span>
            </span>
          ))}
        </div>
      )}
      {item.item_type === "condition" && (
        <div className="mt-2 flex gap-1.5">
          {CONDITION_OPTIONS.map((v) => (
            <span
              key={v}
              className={cn(
                "rounded-lg border px-3 py-1 text-xs font-semibold",
                CONDITION_TINTS[v],
              )}
            >
              {v}
            </span>
          ))}
        </div>
      )}
      {item.item_type === "numeric" && (
        <div className="mt-2 flex items-center gap-2">
          <div className="w-32 rounded-lg border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground">
            0.00
          </div>
          {item.unit && (
            <span className="text-xs font-medium text-muted-foreground">{item.unit}</span>
          )}
        </div>
      )}
      {item.item_type === "text" && (
        <div className="mt-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          Type an answer…
        </div>
      )}
    </div>
  );
}
