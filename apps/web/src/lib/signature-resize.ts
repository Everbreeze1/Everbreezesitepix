import type { Editor } from "@tiptap/core";

/** Small enough for initials, and still big enough to tap. */
export const MIN_SIGNATURE_BOX = { width: 80, height: 32 };
export const MAX_SIGNATURE_HEIGHT = 300;

/**
 * The size to keep for a box dragged to `width` by `height` pixels, in a column
 * `room` wide. Dragged right across, it stays as wide as its column wherever
 * the document is shown, so a table cell on a phone is filled too.
 */
export function signatureBoxSize(width: number, height: number, room: number) {
  const h = Math.round(Math.min(MAX_SIGNATURE_HEIGHT, Math.max(MIN_SIGNATURE_BOX.height, height)));
  const w = Math.round(Math.max(MIN_SIGNATURE_BOX.width, width));
  return { width: w >= room - 4 ? "100%" : String(w), height: String(h) };
}

/** The corner to drag. One drag is one change, so one Undo puts it back. */
export function signatureResizeHandle(
  box: HTMLElement,
  editor: Editor,
  getPos: () => number | undefined,
): HTMLSpanElement {
  const handle = document.createElement("span");
  handle.className = "signature-resize";
  handle.title = "Drag to resize";
  handle.contentEditable = "false";

  // Without these the press also picks the box up, or opens it to be signed.
  for (const type of ["mousedown", "dragstart"]) {
    handle.addEventListener(type, (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }
  handle.addEventListener("click", (e) => e.stopPropagation());

  handle.addEventListener("pointerdown", (down) => {
    if (down.button !== 0 || !editor.isEditable) return;
    down.preventDefault();
    down.stopPropagation();
    handle.setPointerCapture(down.pointerId);
    const from = { width: box.offsetWidth, height: box.offsetHeight };
    const before = { width: box.style.width, height: box.style.height };
    const room = box.parentElement?.clientWidth || from.width;
    let size: ReturnType<typeof signatureBoxSize> | null = null;

    const move = (e: PointerEvent) => {
      const dx = e.clientX - down.clientX;
      const dy = e.clientY - down.clientY;
      if (!size && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      size = signatureBoxSize(from.width + dx, from.height + dy, room);
      box.style.width = size.width === "100%" ? "100%" : `${size.width}px`;
      box.style.height = `${size.height}px`;
    };
    const end = (e: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (!size) return;
      // Let go outside the corner, and some browsers click the box under it.
      const swallow = (click: Event) => click.stopPropagation();
      window.addEventListener("click", swallow, { capture: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);

      const pos = getPos();
      if (e.type === "pointercancel" || pos === undefined || !editor.isEditable) {
        Object.assign(box.style, before);
        return;
      }
      editor.view.dispatch(
        editor.state.tr
          .setNodeAttribute(pos, "width", size.width)
          .setNodeAttribute(pos, "height", size.height),
      );
      // So Ctrl+Z reaches the document. Not on touch, where it opens the keyboard.
      if (e.pointerType === "mouse") editor.view.focus();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  });
  return handle;
}
