import { useEffect, useRef, useState, type ComponentType, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  CalendarDays,
  ChevronDown,
  PenLine,
  Signature,
  SquareCheck,
  TextCursorInput,
  Trash2,
  Type,
} from "lucide-react";
import {
  DEFAULT_SIGNERS,
  documentFieldHtml,
  documentSigners,
  MAX_SIGNER_NAME,
  type DocumentFieldKind,
} from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CHECK_FIELD_NAME, FILL_FIELD_NAME } from "@/lib/tiptap-fill-field";
import { isSignature } from "@/lib/tiptap-project-image";
import { cn } from "@/lib/utils";

const KINDS: {
  kind: DocumentFieldKind;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { kind: "check", label: "Check box", icon: SquareCheck },
  { kind: "date", label: "Date", icon: CalendarDays },
  { kind: "text", label: "Text box", icon: Type },
  { kind: "initials", label: "Initials", icon: PenLine },
  { kind: "signature", label: "Signature", icon: Signature },
];

/** The people to offer: the usual two, then anyone the document already names. */
function peopleFor(editor: Editor): string[] {
  const named = documentSigners(editor.getHTML());
  const usual = new Set(DEFAULT_SIGNERS.map((n) => n.toLowerCase()));
  return [...DEFAULT_SIGNERS, ...named.filter((n) => !usual.has(n.toLowerCase()))];
}

function WhoPicker({
  people,
  value,
  onChange,
}: {
  people: string[];
  value: string;
  onChange: (who: string) => void;
}) {
  const [other, setOther] = useState("");
  const add = () => {
    const name = other.trim();
    if (!name) return;
    onChange(name);
    setOther("");
  };
  const shown = people.includes(value) ? people : [...people, value];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Who fills it in">
        {shown.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === value}
            onClick={() => onChange(name)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
              name === value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-muted",
            )}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Input
          value={other}
          maxLength={MAX_SIGNER_NAME}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          placeholder="Someone else, such as Property manager"
          aria-label="Someone else"
          className="h-8 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          disabled={!other.trim()}
          onClick={add}
        >
          Use
        </Button>
      </div>
    </div>
  );
}

/**
 * Step past a field or picture that is selected, so adding something goes after
 * it. Inserting over a selection replaces it, and a click is enough to select.
 */
export function stepPastSelectedNode(editor: Editor) {
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection) editor.commands.setTextSelection(sel.to);
}

/** "Form field" in the toolbar: pick who fills it in, then what it is. */
export function FormFieldMenu({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(DEFAULT_SIGNERS[0]);

  const insert = (kind: DocumentFieldKind) => {
    setOpen(false);
    stepPastSelectedNode(editor);
    // A gap before it if it would touch a word, and somewhere to type after it.
    const { $from } = editor.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, " ");
    const gap = /\S$/.test(before) ? "&nbsp;" : "";
    editor
      .chain()
      .focus()
      .insertContent(`${gap}${documentFieldHtml(kind, who)}&nbsp;`)
      .run();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs font-bold text-primary hover:bg-primary/10 hover:text-primary"
        >
          <TextCursorInput className="h-4 w-4" /> Form field
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 space-y-3 p-3"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="space-y-2">
          <div className="text-xs font-semibold text-foreground">Who fills it in?</div>
          {open && <WhoPicker people={peopleFor(editor)} value={who} onChange={setWho} />}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {KINDS.map(({ kind, label, icon: Icon }) => (
            <Button
              key={kind}
              type="button"
              variant="outline"
              size="sm"
              className="justify-start"
              onClick={() => insert(kind)}
            >
              <Icon className="mr-1.5 h-4 w-4 text-primary" /> {label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface Picked {
  pos: number;
  kind: DocumentFieldKind;
  who: string;
  label: string;
  top: number;
  left: number;
}

const OWNER_RE = /\s*\b(signature|initials)$/i;

/** The field the selection is on or in, if it is one marked for somebody. */
function pickedField(editor: Editor): Omit<Picked, "top" | "left"> | null {
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection) {
    const { attrs, type } = sel.node;
    if (type.name === CHECK_FIELD_NAME) {
      return { pos: sel.from, kind: "check", who: attrs.who ?? "", label: attrs.label ?? "" };
    }
    if (type.name === "image" && isSignature(attrs)) {
      const alt = String(attrs.alt ?? "");
      return {
        pos: sel.from,
        kind: /initials$/i.test(alt) ? "initials" : "signature",
        who: alt.replace(OWNER_RE, ""),
        label: "",
      };
    }
    return null;
  }
  const { $from } = sel;
  if ($from.parent.type.name !== FILL_FIELD_NAME || !$from.parent.attrs.kind) return null;
  const { kind, who, label } = $from.parent.attrs;
  return { pos: $from.before(), kind, who: who ?? "", label: label ?? "" };
}

/** In the template designer: click a field to change whose it is or its name. */
export function FormFieldCard({
  editor,
  containerRef,
}: {
  editor: Editor;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const [field, setField] = useState<Picked | null>(null);
  const card = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const read = () => {
      const found = pickedField(editor);
      const box = containerRef.current;
      const dom = found && editor.view.nodeDOM(found.pos);
      if (!found || !box || !(dom instanceof HTMLElement)) return setField(null);
      const r = dom.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      setField({
        ...found,
        top: r.bottom - b.top + 6,
        left: Math.max(0, Math.min(r.left - b.left, b.width - 300)),
      });
    };
    // Clicking away from the page closes it. Using the card itself does not.
    const blur = ({ event }: { event: FocusEvent }) => {
      const to = event.relatedTarget;
      if (to instanceof Node && !card.current?.contains(to)) setField(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setField(null);
    };
    editor.on("transaction", read);
    editor.on("blur", blur);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      editor.off("transaction", read);
      editor.off("blur", blur);
    };
  }, [editor, containerRef]);

  if (!field) return null;
  const picture = field.kind === "signature" || field.kind === "initials";
  const set = (name: string, value: string) =>
    editor.view.dispatch(editor.state.tr.setNodeAttribute(field.pos, name, value));

  return (
    <div
      ref={card}
      data-form-field-card=""
      className="doc-chrome absolute z-30 w-[300px] space-y-3 rounded-lg border border-blue-200 bg-white p-3 text-left font-sans shadow-lg"
      style={{ top: field.top, left: field.left }}
    >
      <div className="text-sm font-semibold text-blue-900">
        {KINDS.find((k) => k.kind === field.kind)?.label}
      </div>
      {!picture && (
        <label className="block space-y-1 text-xs text-slate-600">
          What it is for
          <Input
            value={field.label}
            maxLength={60}
            className="h-8 text-xs"
            onChange={(e) => set("label", e.target.value)}
          />
        </label>
      )}
      <div className="space-y-1.5">
        <div className="text-xs text-slate-600">Who fills it in</div>
        <WhoPicker
          people={peopleFor(editor)}
          value={field.who}
          onChange={(who) => (picture ? set("alt", `${who} ${field.kind}`) : set("who", who))}
        />
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs text-slate-600"
        onClick={() => {
          const node = editor.state.doc.nodeAt(field.pos);
          if (!node) return;
          editor.view.dispatch(editor.state.tr.delete(field.pos, field.pos + node.nodeSize));
          editor.view.focus();
        }}
      >
        <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
      </Button>
    </div>
  );
}
