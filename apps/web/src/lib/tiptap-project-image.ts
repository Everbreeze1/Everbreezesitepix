import Image from "@tiptap/extension-image";
import { mergeAttributes, type Editor } from "@tiptap/core";
import { isSignatureSlot, isSigned } from "@everlumen/shared";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { signatureResizeHandle } from "./signature-resize";

/**
 * A bare HTML width/height attribute value ("48%", "280") is a valid
 * *attribute*, but as a CSS length "280" is invalid and gets silently
 * dropped - it needs an explicit unit ("280px").
 */
function cssLength(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return /^[\d.]+$/.test(s) ? `${s}px` : s;
}

/**
 * Image node that additionally persists `data-photo-id` so the backend can
 * re-resolve a fresh signed URL on every read - the `src` we set at insert
 * time is a signed URL that expires in an hour and must never be trusted
 * as the persisted value.
 *
 * `inline` lets several images share a paragraph, which is how template photo
 * strips lay out side by side. `allowBase64` is required for the inline SVG
 * "click to add" photo slots that templates ship with - Tiptap otherwise
 * drops any `src` starting with `data:` while parsing.
 */
export const ProjectImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-photo-id": {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-photo-id"),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs["data-photo-id"] ? { "data-photo-id": attrs["data-photo-id"] } : {},
      },
    };
  },

  /**
   * Serialise the declared box as an inline style as well as width/height
   * attributes.
   *
   * Every surface that renders stored HTML directly - the shared page, the
   * template previews - sits under Tailwind's preflight, and its
   * `img { height: auto }` outranks an HTML `height` attribute (presentational
   * hints lose to any author rule). So the fixed box a template authored was
   * silently dropped and the photo rendered at its natural aspect instead:
   * measured on the shared page, a slot declaring 280px came out 127px. The
   * editor escaped it only because the NodeView below writes the size inline.
   *
   * An inline style outranks preflight, so the box now survives everywhere.
   * The crop itself still comes from `.tiptap img[width][height]`, which every
   * one of those surfaces already carries - this only restores the size.
   */
  renderHTML({ HTMLAttributes }) {
    const w = cssLength(HTMLAttributes.width);
    const h = cssLength(HTMLAttributes.height);
    const box = w && h ? { style: `width:${w};height:${h}` } : {};
    return ["img", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, box)];
  },

  // A plain `renderHTML` <img> can't host a hover overlay (browsers don't
  // paint generated content on replaced elements), so every image is wrapped
  // in a span. Only a real inserted photo - anything with data-photo-id -
  // gets the "Change photo" overlay inside that wrapper; an empty template
  // slot has its own click-to-add art and takes the wrapper without one.
  addNodeView() {
    if (typeof document === "undefined") return null;

    return ({
      node,
      editor,
      getPos,
    }: {
      node: ProseMirrorNode;
      editor: Editor;
      getPos: () => number | undefined;
    }) => {
      const wrapper = document.createElement("span");
      wrapper.className = "tiptap-photo";

      // ProseMirror sets `draggable` on the NodeView's own dom (the wrapper)
      // for reordering - leave the inner <img> non-draggable so it doesn't
      // additionally trigger the browser's native "drag image out" behavior.
      const img = document.createElement("img");
      img.draggable = false;
      wrapper.appendChild(img);

      let overlay: HTMLSpanElement | null = null;
      let handle: HTMLSpanElement | null = null;

      const sync = (n: ProseMirrorNode) => {
        if (n.attrs.src) img.setAttribute("src", n.attrs.src as string);
        else img.removeAttribute("src");
        if (n.attrs.alt) img.setAttribute("alt", n.attrs.alt as string);
        else img.removeAttribute("alt");

        // A percentage width (e.g. a 2-up photo row template ships "48%" so
        // the pair fills the paragraph's width) can only resolve against a
        // containing block with a definite width. The wrapper span this
        // NodeView adds is `display: inline-block` with no width of its own,
        // so leaving the percentage on the <img> makes it resolve against
        // nothing - the browser falls back to the photo's native pixel size,
        // which is how a real upload was blowing up to its own huge intrinsic
        // size while a neighboring empty slot (a small SVG) stayed put and
        // wrapped to the next line. Put the real box size on the wrapper
        // instead, and have the <img> just fill it.
        const w = cssLength(n.attrs.width);
        const h = cssLength(n.attrs.height);
        if (n.attrs.width != null) img.setAttribute("width", String(n.attrs.width));
        else img.removeAttribute("width");
        if (n.attrs.height != null) img.setAttribute("height", String(n.attrs.height));
        else img.removeAttribute("height");
        wrapper.style.width = w ?? "";
        wrapper.style.height = h ?? "";
        if (w && h) {
          img.style.width = "100%";
          img.style.height = "100%";
          img.style.objectFit = isSignature(n.attrs) ? "contain" : "cover";
        } else {
          img.style.width = "";
          img.style.height = "";
          img.style.objectFit = "";
        }

        // A box to sign is sized by dragging its corner. Photos are not.
        const signature = isSignature(n.attrs);
        wrapper.style.position = signature ? "relative" : "";
        wrapper.style.maxWidth = signature ? "100%" : "";
        if (signature && !handle) {
          handle = signatureResizeHandle(wrapper, editor, getPos);
          wrapper.appendChild(handle);
        } else if (!signature && handle) {
          handle.remove();
          handle = null;
        }

        const photoId = n.attrs["data-photo-id"];
        if (photoId) img.setAttribute("data-photo-id", String(photoId));
        else img.removeAttribute("data-photo-id");

        if (photoId && !overlay) {
          overlay = document.createElement("span");
          overlay.className = "tiptap-photo-overlay";
          overlay.textContent = "Change photo";
          wrapper.appendChild(overlay);
        } else if (!photoId && overlay) {
          wrapper.removeChild(overlay);
          overlay = null;
        }
      };

      sync(node);

      return {
        dom: wrapper,
        // The corner's own presses are not clicks on the document.
        stopEvent: (event: Event) => !!handle && event.target === handle,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== node.type) return false;
          sync(updatedNode);
          return true;
        },
      };
    };
  },
}).configure({ inline: true, allowBase64: true });

/** True for a template photo slot that has not been filled with a real photo. */
export function isPhotoSlot(attrs: Record<string, unknown>): boolean {
  return (
    !attrs["data-photo-id"] &&
    String(attrs.src ?? "").startsWith("data:image/svg+xml") &&
    !isSignatureSlot(attrs)
  );
}

/** A spot to sign, signed or not. Never filled from the photo picker. */
export function isSignature(attrs: Record<string, unknown>): boolean {
  return isSignatureSlot(attrs) || isSigned({ ...attrs, photoId: attrs["data-photo-id"] });
}
