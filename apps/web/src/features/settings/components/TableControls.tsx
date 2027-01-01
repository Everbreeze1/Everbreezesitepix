import { useEffect, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { TableMap } from "@tiptap/pm/tables";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, tableHtml } from "@/lib/template-table";

function Stepper({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="mr-auto">{label}</span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="h-9 w-9"
        aria-label={`Fewer ${label.toLowerCase()}`}
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus className="h-4 w-4" />
      </Button>
      <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="h-9 w-9"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** In the Add panel: how big the table is, before it goes on the page. */
export function TableSizePicker({
  kind,
  onAdd,
}: {
  kind: "table" | "items";
  onAdd: (html: string) => void;
}) {
  const [rows, setRows] = useState(5);
  const [columns, setColumns] = useState(3);
  return (
    <div className="col-span-2 space-y-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
      <Stepper
        label={kind === "items" ? "Items" : "Rows"}
        value={rows}
        max={MAX_TABLE_ROWS}
        onChange={setRows}
      />
      {kind === "table" && (
        <Stepper label="Columns" value={columns} max={MAX_TABLE_COLUMNS} onChange={setColumns} />
      )}
      <Button
        type="button"
        size="sm"
        className="w-full text-sm"
        onClick={() => onAdd(tableHtml(kind, rows, columns))}
      >
        {kind === "items" ? "Add line items" : "Add table"}
      </Button>
    </div>
  );
}

/** The table the cursor is in: where it starts, and how big it is. */
function currentTable(editor: Editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "table") continue;
    const { width, height } = TableMap.get(node);
    return { pos: $from.before(depth), node, rows: height, columns: width };
  }
  return null;
}

/**
 * Remove the row or column the cursor is in and stay beside it. Left alone, the
 * cursor jumps to the table's first cell, so a second press removes another one.
 */
function removeHere(editor: Editor, what: "row" | "column") {
  const table = currentTable(editor);
  if (!table) return;
  const { $from } = editor.state.selection;
  const start = table.pos + 1;
  let cellPos: number | null = null;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (/^table(Cell|Header)$/.test($from.node(depth).type.name)) {
      cellPos = $from.before(depth);
      break;
    }
  }
  const at = cellPos === null ? null : TableMap.get(table.node).findCell(cellPos - start);
  const chain = editor.chain().focus();
  (what === "row" ? chain.deleteRow() : chain.deleteColumn()).run();
  const left = at && editor.state.doc.nodeAt(table.pos);
  if (!at || !left || left.type.name !== "table") return;
  const map = TableMap.get(left);
  const row = Math.min(at.top, map.height - 1);
  const column = Math.min(at.left, map.width - 1);
  editor.commands.setTextSelection(start + map.map[row * map.width + column] + 2);
}

/** A "#" column counts its rows, so keep the count right when they change. */
function renumber(editor: Editor) {
  const table = currentTable(editor);
  if (!table || table.node.child(0).firstChild?.textContent.trim() !== "#") return;
  const { tr, schema } = editor.state;
  const edits: { from: number; to: number; text: string }[] = [];
  let pos = table.pos + 1;
  table.node.forEach((row, _offset, index) => {
    const cell = row.firstChild;
    const line = cell?.firstChild;
    // Only a plain number, or the blank a new row starts with.
    if (index > 0 && cell && line?.isTextblock && /^\d*$/.test(cell.textContent.trim())) {
      const from = pos + 3;
      edits.push({ from, to: from + line.content.size, text: String(index) });
    }
    pos += row.nodeSize;
  });
  for (const e of edits.reverse()) tr.replaceWith(e.from, e.to, schema.text(e.text));
  if (tr.docChanged) editor.view.dispatch(tr);
}

/**
 * Add and remove rows and columns, right under the table being worked on.
 *
 * "i am limited to only two items. that should be adjustable." It always was,
 * from the table button in the toolbar, but nothing at the table said so.
 */
export function TableBar({
  editor,
  containerRef,
}: {
  editor: Editor;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const [bar, setBar] = useState<{
    top: number;
    left: number;
    rows: number;
    columns: number;
  } | null>(null);

  useEffect(() => {
    const box = containerRef.current;
    if (!box) return;
    const read = () => {
      if (editor.isDestroyed) return;
      const table = currentTable(editor);
      const dom = table && editor.view.nodeDOM(table.pos);
      if (!table || !(dom instanceof HTMLElement)) return setBar(null);
      const r = (dom.querySelector("table") ?? dom).getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const next = {
        top: Math.round(r.bottom - b.top + 4),
        left: Math.round(r.left - b.left),
        rows: table.rows,
        columns: table.columns,
      };
      setBar((was) =>
        was && Object.entries(next).every(([k, v]) => was[k as keyof typeof next] === v)
          ? was
          : next,
      );
    };
    editor.on("transaction", read);
    // Page breaks settle a moment after an edit, and move the table with them.
    const resized = new ResizeObserver(read);
    resized.observe(box);
    return () => {
      editor.off("transaction", read);
      resized.disconnect();
    };
  }, [editor, containerRef]);

  if (!bar) return null;
  const button = "h-8 gap-1 px-2 text-xs";
  return (
    <div
      role="toolbar"
      aria-label="Table rows and columns"
      className="doc-chrome absolute z-10 flex items-center gap-0.5 rounded-lg border border-border bg-white p-0.5 font-sans shadow-md"
      style={{ top: bar.top, left: bar.left }}
      // Keep the cursor in its cell: that is the row these act on.
      onMouseDown={(e) => e.preventDefault()}
    >
      <Button
        size="sm"
        variant="ghost"
        className={button}
        onClick={() => {
          editor.chain().focus().addRowAfter().run();
          renumber(editor);
        }}
      >
        <Plus className="h-3.5 w-3.5 text-primary" /> Add row
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className={button}
        disabled={bar.columns >= MAX_TABLE_COLUMNS}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      >
        <Plus className="h-3.5 w-3.5 text-primary" /> Add column
      </Button>
      <span className="mx-1 h-4 w-px bg-border" />
      <Button
        size="sm"
        variant="ghost"
        className={button}
        disabled={bar.rows <= 1}
        onClick={() => {
          removeHere(editor, "row");
          renumber(editor);
        }}
      >
        <Minus className="h-3.5 w-3.5" /> Remove row
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className={button}
        disabled={bar.columns <= 1}
        onClick={() => removeHere(editor, "column")}
      >
        <Minus className="h-3.5 w-3.5" /> Remove column
      </Button>
      <span className="mx-1 h-4 w-px bg-border" />
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label="Delete table"
        title="Delete table"
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
