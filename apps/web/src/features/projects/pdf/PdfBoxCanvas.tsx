import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { fitPdfBox, isDrawnBox, pdfTextSize, PDF_BOX_NAMES, type PdfBox } from "@everlumen/shared";
import { cn } from "@/lib/utils";
import type { PdfPages } from "@/lib/project-pages.functions";

/** A box with a number of its own, so it stays itself while others come and go. */
export type PlacedBox = PdfBox & { id: number };

/** One colour for each person, in the order they are listed. */
const PERSON_COLORS = ["#cb7229", "#1d66c7", "#15803d", "#7e22ce", "#be123c", "#0e7490"];
export const personColor = (people: string[], who: string) =>
  PERSON_COLORS[
    Math.max(
      0,
      people.findIndex((p) => p.toLowerCase() === who.toLowerCase()),
    ) % PERSON_COLORS.length
  ];

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The pages, and the boxes on them to move, resize and pick. */
export function PdfBoxCanvas({
  pages,
  boxes,
  people,
  selected,
  placing,
  onSelect,
  onPlace,
  onChange,
  onRemove,
}: {
  pages: PdfPages["pages"];
  boxes: PlacedBox[];
  people: string[];
  selected: number | null;
  /** A tool is picked: the next press on a page puts a box there. */
  placing: boolean;
  onSelect: (id: number | null) => void;
  onPlace: (page: number, at: { x: number; y: number }) => void;
  onChange: (id: number, patch: Partial<PdfBox>) => void;
  onRemove: (id: number) => void;
}) {
  const drag = useRef<{
    box: PlacedBox;
    resize: boolean;
    from: { x: number; y: number };
    page: DOMRect;
  } | null>(null);

  function start(e: PointerEvent<HTMLElement>, box: PlacedBox, resize: boolean) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const sheet = e.currentTarget.closest("[data-page]");
    if (!sheet) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      box,
      resize,
      from: { x: e.clientX, y: e.clientY },
      page: sheet.getBoundingClientRect(),
    };
    onSelect(box.id);
  }

  function move(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.from.x) / d.page.width;
    const dy = (e.clientY - d.from.y) / d.page.height;
    // A press that wobbles is still a press.
    if (Math.abs(dx) * d.page.width < 2 && Math.abs(dy) * d.page.height < 2) return;
    const { x, y, w, h, page, id } = d.box;
    const next = d.resize
      ? { x, y, w: Math.min(w + dx, 1 - x), h: Math.min(h + dy, 1 - y) }
      : { x: x + dx, y: y + dy, w, h };
    onChange(id, fitPdfBox(next, pages[page]));
  }

  const end = () => {
    drag.current = null;
  };

  function keys(e: KeyboardEvent<HTMLElement>, box: PlacedBox) {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onRemove(box.id);
      return;
    }
    const way = ARROWS[e.key];
    if (!way) return;
    e.preventDefault();
    const size = pages[box.page];
    const dx = (way[0] * 2) / size.width;
    const dy = (way[1] * 2) / size.height;
    const { x, y, w, h } = box;
    onChange(
      box.id,
      fitPdfBox(e.shiftKey ? { x, y, w: w + dx, h: h + dy } : { x: x + dx, y: y + dy, w, h }, size),
    );
  }

  return (
    <div className="pdf-sheet">
      {pages.map((page, n) => (
        <div
          key={n}
          data-page={n}
          className={cn("pdf-page", placing && "cursor-crosshair")}
          style={{ aspectRatio: `${page.width} / ${page.height}` }}
          onClick={(e) => {
            if (e.target !== e.currentTarget && !(e.target instanceof HTMLImageElement)) return;
            if (!placing) return onSelect(null);
            const r = e.currentTarget.getBoundingClientRect();
            onPlace(n, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
          }}
        >
          <img
            className="pdf-page-image"
            src={page.url}
            alt={`Page ${n + 1} of ${pages.length}`}
            draggable={false}
          />
          {boxes
            .filter((b) => b.page === n)
            .map((b) => {
              const color = personColor(people, b.who);
              const text = b.value || b.label;
              const name = `${b.who} ${isDrawnBox(b.kind) ? PDF_BOX_NAMES[b.kind].toLowerCase() : b.label}`;
              const tick = b.kind === "check";
              const size = pdfTextSize(b.w * page.width, b.h * page.height, text);
              return (
                <div
                  key={b.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${name}. Arrow keys move it, Shift and arrow keys resize it, Delete removes it.`}
                  aria-pressed={selected === b.id}
                  title={name}
                  className="pdf-box cursor-move touch-none select-none"
                  style={{
                    left: `${b.x * 100}%`,
                    top: `${b.y * 100}%`,
                    width: `${b.w * 100}%`,
                    height: `${b.h * 100}%`,
                    fontSize: `${(size / page.width) * 100}cqw`,
                    overflow: "visible",
                    background: b.value ? "transparent" : `${color}26`,
                    outline: `${selected === b.id ? 2 : 1}px solid ${color}`,
                    color: b.value ? undefined : color,
                  }}
                  onPointerDown={(e) => start(e, b, false)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={() => onSelect(b.id)}
                  onKeyDown={(e) => keys(e, b)}
                >
                  {isDrawnBox(b.kind) && b.value ? (
                    <img
                      src={b.value}
                      alt=""
                      draggable={false}
                      className="pointer-events-none m-0 h-full w-full object-contain object-left"
                    />
                  ) : tick ? (
                    <span className="pointer-events-none w-full text-center font-bold">
                      {b.value ? "✓" : ""}
                    </span>
                  ) : (
                    <span className="pointer-events-none max-h-full overflow-hidden">{text}</span>
                  )}
                  {selected === b.id && (
                    <span
                      aria-hidden
                      className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize touch-none rounded-full border-2 border-white shadow"
                      style={{ background: color }}
                      onPointerDown={(e) => start(e, b, true)}
                      onPointerMove={move}
                      onPointerUp={end}
                      onPointerCancel={end}
                    />
                  )}
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}
