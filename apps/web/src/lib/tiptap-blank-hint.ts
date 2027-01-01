import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** `[Customer name]`: a blank somebody types into once the document is made. */
const BLANK_RE = /\[[^[\]\n]{1,60}\]/g;

function blanksIn(doc: ProseMirrorNode): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    for (const m of node.text.matchAll(BLANK_RE)) {
      const from = pos + m.index;
      found.push(Decoration.inline(from, from + m[0].length, { class: "doc-blank" }));
    }
  });
  return DecorationSet.create(doc, found);
}

/**
 * Draws `[bracket]` blanks lighter than the words around them, so a template
 * reads as its headings first and its blanks second. Only how it is drawn: the
 * stored text is untouched.
 */
export const BlankHint = Extension.create({
  name: "blankHint",
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("blankHint");
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_config, state) => blanksIn(state.doc),
          apply: (tr, old) => (tr.docChanged ? blanksIn(tr.doc) : old),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
