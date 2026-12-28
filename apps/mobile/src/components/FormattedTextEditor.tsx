import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import {
  hasMark,
  inheritedMarks,
  insertAfter,
  isTextBlock,
  linkAt,
  linkMark,
  moveDocBlock,
  normaliseHref,
  normaliseRuns,
  PAGE_BREAK_HTML,
  pressEnter,
  rawBlock,
  rawLabel,
  rawPreview,
  removeDocBlock,
  replaceBlock,
  replaceRange,
  runsText,
  setKind,
  setLink,
  setRuns,
  splitTypedLines,
  applyTextEdit,
  textBlock,
  toggleMark,
  type DocBlock,
  type Mark,
  type Run,
  type TextBlock,
  type TextKind,
} from "@/api/rich-doc";
import { DocTableCard } from "@/components/DocTableCard";
import { useFormattingDock } from "@/components/FormattingDock";
import { parseDocTable } from "@/lib/doc-table";
import { radius, spacing, typography, useTheme } from "@/theme";
import {
  Bold,
  ChevronDown,
  ChevronUp,
  EllipsisVertical,
  Italic,
  Link,
  List,
  ListOrdered,
  Lock,
  SeparatorHorizontal,
  Trash2,
  Unlink,
} from "@/ui/icons";
import { Button, ButtonRow, Field, Icon, Sheet, Text, type LucideIcon } from "@/ui";

/**
 * Formatted text, edited the way a phone edits text.
 *
 * The document is the web's own HTML (see `rich-doc.ts`), shown as a column of
 * blocks. Each paragraph, heading or list item is one ordinary text field that
 * draws its bold, italic and links in place, so typing, the caret, selection
 * handles, autocorrect and dictation are all the OS's own.
 *
 * One bar sits on top of the keyboard while a block is being edited (see
 * `FormattingDock`), and never in among the words: Aa opens the text sizes,
 * then lists, bold and italic, and the rest is behind the dots. Enter starts
 * the next block and Enter on an empty list item leaves the list, as they do on
 * the web; Backspace at the start of a block joins it to the one above. Tapping
 * the space under the last block carries on writing.
 *
 * A table is drawn as a table whose boxes can be tapped and filled in (see
 * `DocTableCard`). Anything else the phone cannot edit - a photo, a checklist -
 * is a locked card that keeps its HTML untouched. It can be moved or removed
 * (with a confirmation), never half-edited.
 */

/** Space above and below each line, so a list reads as one list. */
const LINE_PAD = 3;

type Selection = { start: number; end: number };

type Pending = { id: string; at: number; marks: Mark[] };

type LinkDraft = {
  id: string;
  start: number;
  end: number;
  href: string;
  /** No text selected and no link under the caret: ask for the words too. */
  needsText: boolean;
  existing: boolean;
};

export type FormattedTextEditorHandle = {
  /** Put the caret in the first piece of text: Return in a document's title. */
  focusStart: () => void;
};

/** Which row is open above the bar. */
type Panel = "style" | "more" | null;

export function FormattedTextEditor({
  ref,
  blocks,
  onChange,
  onCommit,
  pageBreaks = false,
  placeholder = "Write here",
  editable = true,
  writingSpace = 48,
}: {
  ref?: Ref<FormattedTextEditorHandle>;
  blocks: DocBlock[];
  onChange: (next: DocBlock[]) => void;
  /** A block lost focus: the moment to save, as every long field in the app does. */
  onCommit?: () => void;
  /** Offer a page break, which is what an `<hr>` means in a report section. */
  pageBreaks?: boolean;
  placeholder?: string;
  editable?: boolean;
  /** Height of the blank space under the text that carries on writing when tapped. */
  writingSpace?: number;
}) {
  const theme = useTheme();
  const dock = useFormattingDock();
  const barId = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  const [pending, setPending] = useState<Pending | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  const selections = useRef(new Map<string, Selection>());
  const inputs = useRef(new Map<string, TextInput>());
  /*
   * A native text field keeps a line break it was given even when the text it
   * is handed back has not changed. A pasted or dictated line break splits the
   * block, so the field it landed in is rebuilt, or it would stay a line too
   * tall and split again at the next letter.
   */
  const [rebuilt, setRebuilt] = useState<Record<string, number>>({});
  /** Where to put the caret once the blocks have rendered. */
  const [caretAt, setCaretAt] = useState<{ id: string; at: number } | null>(null);

  /*
   * An empty document still offers somewhere to type. The seed is not part of
   * the document until something is typed into it, and an empty paragraph
   * saves as "", so opening and leaving an empty section writes nothing.
   */
  const seed = useRef<TextBlock>(textBlock("paragraph"));
  const shown = useMemo(() => (blocks.length ? blocks : [seed.current]), [blocks]);

  useEffect(() => {
    if (!caretAt) return;
    setCaretAt(null);
    const input = inputs.current.get(caretAt.id);
    if (!input) return;
    selections.current.set(caretAt.id, { start: caretAt.at, end: caretAt.at });
    input.focus();
    input.setSelection(caretAt.at, caretAt.at);
  }, [caretAt]);

  const numbers = useMemo(() => listNumbers(shown), [shown]);

  /*
   * A table box filled in from its sheet never blurs a text field, so nothing
   * else would save it. Saved once the new blocks have rendered, so the save
   * reads them and not the ones before.
   */
  const [commitSoon, setCommitSoon] = useState(false);
  useEffect(() => {
    if (!commitSoon) return;
    setCommitSoon(false);
    onCommit?.();
  }, [commitSoon, onCommit]);
  const active = shown.find((b) => b.id === activeId) ?? null;

  const selectionOf = useCallback(
    (id: string): Selection => selections.current.get(id) ?? { start: 0, end: 0 },
    [],
  );

  const handleText = useCallback(
    (block: TextBlock, next: string) => {
      const sel = selectionOf(block.id);
      const usePending =
        pending && pending.id === block.id && sel.start === sel.end && pending.at === sel.start
          ? pending.marks
          : null;
      const { runs, change } = applyTextEdit(block.runs, next, { hint: sel, pending: usePending });
      const parts = splitTypedLines(block, runs, change);
      onChange(replaceBlock(shown, block.id, parts));
      const caret = change.start + change.inserted.length;
      selections.current.set(block.id, { start: caret, end: caret });
      if (usePending) setPending(null);
      if (parts.length > 1) {
        const last = parts[parts.length - 1];
        const at = change.inserted.length - change.inserted.lastIndexOf("\n") - 1;
        setRebuilt((now) => ({ ...now, [block.id]: (now[block.id] ?? 0) + 1 }));
        setActiveId(last.id);
        setCaretAt({ id: last.id, at });
      }
    },
    [onChange, pending, selectionOf, shown],
  );

  const handleEnter = useCallback(
    (block: TextBlock) => {
      const result = pressEnter(shown, block.id, selectionOf(block.id));
      onChange(result.blocks);
      setPending(null);
      if (result.focusId === block.id) return;
      setActiveId(result.focusId);
      setCaretAt({ id: result.focusId, at: 0 });
    },
    [onChange, selectionOf, shown],
  );

  /** Backspace at the very start: lift a list item, or join the block to the one above. */
  const handleBackspaceAtStart = useCallback(
    (block: TextBlock) => {
      if (block.kind === "bullet" || block.kind === "number") {
        onChange(setKind(shown, block.id, "paragraph"));
        return;
      }
      const at = shown.findIndex((b) => b.id === block.id);
      const prev = at > 0 ? shown[at - 1] : null;
      if (!prev || !isTextBlock(prev)) return;
      const joinAt = runsText(prev.runs).length;
      const merged: TextBlock = { ...prev, runs: normaliseRuns([...prev.runs, ...block.runs]) };
      onChange(removeDocBlock(replaceBlock(shown, prev.id, [merged]), block.id));
      setActiveId(prev.id);
      setCaretAt({ id: prev.id, at: joinAt });
    },
    [onChange, shown],
  );

  const activeText = active && isTextBlock(active) ? active : null;

  /** Marks at the caret or over the selection, for the toolbar's pressed state. */
  const isOn = (type: "bold" | "italic"): boolean => {
    if (!activeText) return false;
    if (selection.start === selection.end) {
      const marks =
        pending && pending.id === activeText.id && pending.at === selection.start
          ? pending.marks
          : inheritedMarks(activeText.runs, selection.start);
      return marks.some((m) => m.type === type);
    }
    return hasMark(activeText.runs, selection.start, selection.end, type);
  };

  const toggle = (type: "bold" | "italic") => {
    if (!activeText) return;
    const sel = selectionOf(activeText.id);
    if (sel.start === sel.end) {
      // Nothing selected: the choice applies to what is typed next, here.
      const current =
        pending && pending.id === activeText.id && pending.at === sel.start
          ? pending.marks
          : inheritedMarks(activeText.runs, sel.start);
      const on = current.some((m) => m.type === type);
      setPending({
        id: activeText.id,
        at: sel.start,
        marks: on ? current.filter((m) => m.type !== type) : [...current, { type }],
      });
      return;
    }
    onChange(
      setRuns(shown, activeText.id, toggleMark(activeText.runs, sel.start, sel.end, { type })),
    );
  };

  const openLink = () => {
    if (!activeText) return;
    const sel = selectionOf(activeText.id);
    const existing = linkAt(activeText.runs, sel.start, sel.end);
    setLinkDraft({
      id: activeText.id,
      start: existing ? existing.start : sel.start,
      end: existing ? existing.end : sel.end,
      href: existing?.href ?? "",
      needsText: !existing && sel.start === sel.end,
      existing: Boolean(existing),
    });
  };

  const applyLink = (href: string | null, words: string) => {
    if (!linkDraft) return;
    const block = shown.find((b) => b.id === linkDraft.id);
    if (!block || !isTextBlock(block)) return;
    let runs: Run[];
    if (href && linkDraft.needsText) {
      const base = inheritedMarks(block.runs, linkDraft.start).filter((m) => m.type !== "link");
      runs = replaceRange(block.runs, linkDraft.start, linkDraft.start, words || href, [
        ...base,
        linkMark(href),
      ]);
    } else {
      runs = setLink(block.runs, linkDraft.start, linkDraft.end, href);
    }
    onChange(setRuns(shown, block.id, runs));
    setLinkDraft(null);
  };

  const setActiveKind = (kind: TextKind, level?: number) => {
    if (!activeText) return;
    onChange(setKind(shown, activeText.id, kind, level));
    setPanel(null);
  };

  /** Bullets and numbers are switches: a second tap goes back to plain text. */
  const toggleList = (kind: "bullet" | "number") =>
    setActiveKind(activeText?.kind === kind ? "paragraph" : kind);

  const removeActive = () => {
    if (!active) return;
    const drop = () => {
      onChange(removeDocBlock(shown, active.id));
      setActiveId(null);
    };
    const empty = isTextBlock(active) && runsText(active.runs).trim() === "";
    if (empty) {
      drop();
      return;
    }
    Alert.alert(
      isTextBlock(active)
        ? "Remove this text?"
        : `Remove this ${rawLabel(active.html).toLowerCase()}?`,
      isTextBlock(active)
        ? "The words in this block are removed from the document when it is saved."
        : "It was made on the web and cannot be rebuilt on the phone once it is gone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: drop },
      ],
    );
  };

  /** Carry on at the end: in the last text, or a new line after a table or photo. */
  const writeAtEnd = () => {
    const last = shown[shown.length - 1];
    if (last && isTextBlock(last)) {
      setCaretAt({ id: last.id, at: runsText(last.runs).length });
      return;
    }
    addText();
  };

  useImperativeHandle(ref, () => ({
    focusStart: () => {
      const first = shown.find(isTextBlock);
      if (first) setCaretAt({ id: first.id, at: 0 });
      else addText();
    },
  }));

  const addText = () => {
    const last = shown[shown.length - 1] ?? null;
    const block = textBlock("paragraph");
    onChange(insertAfter(shown, last?.id ?? null, block));
    setFocusId(block.id);
    setActiveId(block.id);
  };

  const addPageBreak = () => {
    const after = activeId ?? shown[shown.length - 1]?.id ?? null;
    const brk = rawBlock(PAGE_BREAK_HTML);
    const next = textBlock("paragraph");
    onChange(insertAfter(insertAfter(shown, after, brk), brk.id, next));
    setFocusId(next.id);
    setActiveId(next.id);
  };

  const toolbar = (block: DocBlock) => {
    const index = shown.findIndex((b) => b.id === block.id);
    const text = isTextBlock(block) ? block : null;
    const kindIs = (kind: TextKind, level?: number) =>
      text !== null && text.kind === kind && (level === undefined || text.level === level);
    const arrange = (
      <>
        <Choice
          label="Move up"
          icon={ChevronUp}
          disabled={index <= 0}
          onPress={() => onChange(moveDocBlock(shown, block.id, -1))}
        />
        <Choice
          label="Move down"
          icon={ChevronDown}
          disabled={index >= shown.length - 1}
          onPress={() => onChange(moveDocBlock(shown, block.id, 1))}
        />
        <Choice label="Remove" icon={Trash2} tone="destructive" onPress={removeActive} />
      </>
    );
    const done = (
      <Button
        label="Done"
        variant="ghost"
        size="sm"
        onPress={() => {
          setActiveId(null);
          Keyboard.dismiss();
        }}
      />
    );
    if (!text) {
      return (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <ChoiceRow>{arrange}</ChoiceRow>
          {done}
        </View>
      );
    }
    return (
      <View>
        {panel === "style" ? (
          <ChoiceRow>
            <Choice
              label="Text"
              on={kindIs("paragraph")}
              onPress={() => setActiveKind("paragraph")}
            />
            <Choice
              label="Title"
              on={kindIs("heading", 1)}
              onPress={() => setActiveKind("heading", 1)}
            />
            <Choice
              label="Heading"
              on={kindIs("heading", 2)}
              onPress={() => setActiveKind("heading", 2)}
            />
            <Choice
              label="Small heading"
              on={kindIs("heading", 3)}
              onPress={() => setActiveKind("heading", 3)}
            />
          </ChoiceRow>
        ) : panel === "more" ? (
          <ChoiceRow>
            <Choice
              label="Link"
              icon={Link}
              on={Boolean(linkAt(text.runs, selection.start, selection.end))}
              onPress={openLink}
            />
            {pageBreaks ? (
              <Choice label="Page break" icon={SeparatorHorizontal} onPress={addPageBreak} />
            ) : null}
            {arrange}
          </ChoiceRow>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
          <Tool
            words="Aa"
            label="Text size"
            on={panel === "style" || text.kind === "heading"}
            onPress={() => setPanel(panel === "style" ? null : "style")}
          />
          <Tool
            icon={List}
            label="Bulleted list"
            on={kindIs("bullet")}
            onPress={() => toggleList("bullet")}
          />
          <Tool
            icon={ListOrdered}
            label="Numbered list"
            on={kindIs("number")}
            onPress={() => toggleList("number")}
          />
          <Tool icon={Bold} label="Bold" on={isOn("bold")} onPress={() => toggle("bold")} />
          <Tool icon={Italic} label="Italic" on={isOn("italic")} onPress={() => toggle("italic")} />
          <Tool
            icon={EllipsisVertical}
            label="More choices"
            on={panel === "more"}
            onPress={() => setPanel(panel === "more" ? null : "more")}
          />
          <View style={{ flex: 1 }} />
          {done}
        </View>
      </View>
    );
  };

  /*
   * Handed to the dock after every render, because the pressed states and what
   * each button acts on both move with the caret. The dock's context value never
   * changes, so this cannot render the editor again.
   */
  const bar = editable && active ? toolbar(active) : null;
  const setBar = dock?.setBar;
  useEffect(() => {
    setBar?.(barId, bar);
  });
  useEffect(() => () => setBar?.(barId, null), [barId, setBar]);
  const inlineBar = dock ? null : bar;

  /** Keep the line being typed above the keyboard. */
  const revealBlock = (block: TextBlock) => {
    const input = inputs.current.get(block.id);
    if (!dock || !input?.isFocused()) return;
    const length = runsText(block.runs).length;
    dock.reveal(input, length ? selectionOf(block.id).start / length : 1);
  };

  return (
    <View>
      {shown.map((block, index) => {
        const isActive = editable && block.id === activeId;
        if (!isTextBlock(block) && parseDocTable(block.html)) {
          return (
            <View key={block.id} style={{ gap: spacing.xs, paddingVertical: spacing.sm }}>
              {isActive ? inlineBar : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Table. Tap for move and remove"
                disabled={!editable}
                onPress={() => {
                  Keyboard.dismiss();
                  setActiveId(block.id);
                }}
              >
                <Text variant="overline" tone="muted">
                  TABLE
                </Text>
              </Pressable>
              <DocTableCard
                html={block.html}
                editable={editable}
                onChangeHtml={(html) => {
                  onChange(replaceBlock(shown, block.id, [{ ...block, html }]));
                  setCommitSoon(true);
                }}
              />
            </View>
          );
        }
        if (!isTextBlock(block)) {
          return (
            <View key={block.id} style={{ gap: spacing.xs, paddingVertical: spacing.sm }}>
              {isActive ? inlineBar : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${rawLabel(block.html)}, made on the web, read-only here`}
                disabled={!editable}
                onPress={() => {
                  Keyboard.dismiss();
                  setActiveId(block.id);
                }}
                style={{
                  gap: spacing.xs,
                  padding: spacing.md,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderStyle: "dashed",
                  borderColor: isActive ? theme.colors.ring : theme.colors.border,
                  backgroundColor: theme.colors.secondary,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                  <Icon icon={Lock} size="xs" tone="muted" />
                  <Text variant="overline" tone="muted">
                    {rawLabel(block.html).toUpperCase()}
                  </Text>
                </View>
                {rawPreview(block.html) ? (
                  <Text variant="caption" numberOfLines={3}>
                    {rawPreview(block.html)}
                  </Text>
                ) : null}
                <Text variant="caption" tone="muted">
                  Kept exactly as it is. Change it on the web.
                </Text>
              </Pressable>
            </View>
          );
        }
        const marker =
          block.kind === "bullet"
            ? "\u2022"
            : block.kind === "number"
              ? `${numbers.get(block.id) ?? 1}.`
              : null;
        return (
          <View key={block.id}>
            {isActive ? inlineBar : null}
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm }}>
              {marker ? (
                <Text variant="body" style={{ minWidth: 20, paddingTop: LINE_PAD }}>
                  {marker}
                </Text>
              ) : null}
              <TextInput
                key={rebuilt[block.id] ?? 0}
                ref={(input) => {
                  if (input) inputs.current.set(block.id, input);
                  else inputs.current.delete(block.id);
                }}
                accessibilityLabel={blockLabel(block)}
                multiline
                scrollEnabled={false}
                // Enter is handled here, so no line break ever reaches the field.
                submitBehavior="submit"
                returnKeyType={Platform.OS === "android" ? "next" : "default"}
                onSubmitEditing={() => handleEnter(block)}
                editable={editable}
                autoFocus={block.id === focusId}
                placeholder={index === 0 && shown.length === 1 ? placeholder : undefined}
                placeholderTextColor={theme.colors.mutedForeground}
                onFocus={() => {
                  setActiveId(block.id);
                  setSelection(selectionOf(block.id));
                  if (block.id !== activeId) setPanel(null);
                  // The caret's own position arrives just after the focus does.
                  dock?.reveal(null, 0);
                  setTimeout(() => revealBlock(block), 60);
                }}
                onContentSizeChange={() => revealBlock(block)}
                onBlur={() => {
                  onCommit?.();
                  // Not at once: moving to the next line blurs this one first, and
                  // the bar would blink at every Enter.
                  setTimeout(() => {
                    setActiveId((now) =>
                      now === block.id && !inputs.current.get(block.id)?.isFocused() ? null : now,
                    );
                  }, 120);
                }}
                onChangeText={(next) => handleText(block, next)}
                onSelectionChange={(event) => {
                  const sel = event.nativeEvent.selection;
                  selections.current.set(block.id, sel);
                  if (block.id === activeId) setSelection(sel);
                  // Not while words are being selected: the page would move under the finger.
                  if (sel.start === sel.end) revealBlock(block);
                }}
                onKeyPress={(event) => {
                  if (event.nativeEvent.key !== "Backspace") return;
                  const sel = selectionOf(block.id);
                  if (sel.start === 0 && sel.end === 0) handleBackspaceAtStart(block);
                }}
                style={[
                  blockStyle(block),
                  {
                    flex: 1,
                    color: theme.colors.foreground,
                    paddingTop: block.kind === "heading" && index > 0 ? spacing.md : LINE_PAD,
                    paddingBottom: LINE_PAD,
                    paddingHorizontal: 0,
                    textAlignVertical: "top",
                  },
                ]}
              >
                {block.runs.map((run, i) => (
                  <RNText key={i} style={markStyle(run.marks, theme.colors.primary)}>
                    {run.text}
                  </RNText>
                ))}
              </TextInput>
            </View>
          </View>
        );
      })}

      {editable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Write at the end"
          onPress={writeAtEnd}
          style={{ minHeight: writingSpace, justifyContent: "flex-start" }}
        >
          {isTextBlock(shown[shown.length - 1]) ? null : (
            // Under a table or a photo there is no line to tap, so say so.
            <Text variant="body" tone="muted" style={{ paddingVertical: spacing.sm }}>
              Tap to write here
            </Text>
          )}
        </Pressable>
      ) : null}

      <LinkSheet draft={linkDraft} onClose={() => setLinkDraft(null)} onApply={applyLink} />
    </View>
  );
}

/** The number each numbered-list item shows, honouring `start` on the list. */
function listNumbers(blocks: readonly DocBlock[]): Map<string, number> {
  const out = new Map<string, number>();
  let listId: string | null = null;
  let n = 0;
  for (const block of blocks) {
    if (!isTextBlock(block) || block.kind !== "number") {
      listId = null;
      continue;
    }
    if (block.listId !== listId) {
      listId = block.listId;
      const start = /\sstart\s*=\s*"?(\d+)/i.exec(block.listAttrs);
      n = start ? Number(start[1]) : 1;
    } else {
      n += 1;
    }
    out.set(block.id, n);
  }
  return out;
}

function blockLabel(block: TextBlock): string {
  switch (block.kind) {
    case "heading":
      return `Heading ${block.level}`;
    case "bullet":
      return "Bulleted item";
    case "number":
      return "Numbered item";
    default:
      return "Paragraph";
  }
}

function blockStyle(block: TextBlock): StyleProp<TextStyle> {
  if (block.kind !== "heading") return typography.body;
  if (block.level <= 1) return typography.title;
  if (block.level === 2) return typography.heading;
  return { ...typography.bodyStrong, fontSize: 17 };
}

function markStyle(marks: readonly Mark[], linkColor: string): StyleProp<TextStyle> {
  const style: TextStyle = {};
  const lines: string[] = [];
  for (const mark of marks) {
    if (mark.type === "bold") style.fontWeight = "700";
    if (mark.type === "italic") style.fontStyle = "italic";
    if (mark.type === "code") style.fontFamily = "monospace";
    if (mark.type === "underline") lines.push("underline");
    if (mark.type === "strike") lines.push("line-through");
    if (mark.type === "link") {
      style.color = linkColor;
      lines.push("underline");
    }
  }
  if (lines.length) {
    style.textDecorationLine =
      lines.includes("underline") && lines.includes("line-through")
        ? "underline line-through"
        : (lines[0] as TextStyle["textDecorationLine"]);
  }
  return style;
}

/** A row of named choices. Scrolls sideways when a narrow phone cannot fit it. */
function ChoiceRow({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0, flexShrink: 1 }}
      // Taps on a choice must not dismiss the keyboard or move focus away from
      // the text, or the selection they act on is gone before they run.
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        alignItems: "center",
        gap: spacing.xs,
        paddingHorizontal: spacing.xs,
        paddingVertical: spacing.xs,
      }}
    >
      {children}
    </ScrollView>
  );
}

/** One choice in words, with an icon where it has one. */
function Choice({
  label,
  icon,
  on = false,
  disabled = false,
  tone,
  onPress,
}: {
  label: string;
  icon?: LucideIcon;
  on?: boolean;
  disabled?: boolean;
  tone?: "destructive";
  onPress: () => void;
}) {
  const theme = useTheme();
  const colour = tone ?? (on ? "primary" : "default");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        height: 44,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        backgroundColor: on ? theme.colors.accent : theme.colors.secondary,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      {icon ? <Icon icon={icon} size="sm" tone={colour} /> : null}
      <Text variant="body" tone={colour}>
        {label}
      </Text>
    </Pressable>
  );
}

/** One button on the bar. */
function Tool({
  icon,
  words,
  label,
  on = false,
  onPress,
}: {
  icon?: LucideIcon;
  /** Drawn instead of an icon: the "Aa" every phone uses for text size. */
  words?: string;
  label: string;
  on?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const tone = on ? "primary" : "default";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: radius.sm,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: on ? theme.colors.accent : "transparent",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {icon ? <Icon icon={icon} size="md" tone={tone} /> : null}
      {words ? (
        <Text variant="bodyStrong" tone={tone}>
          {words}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Add, change or remove a link. */
function LinkSheet({
  draft,
  onClose,
  onApply,
}: {
  draft: LinkDraft | null;
  onClose: () => void;
  onApply: (href: string | null, words: string) => void;
}) {
  const [href, setHref] = useState("");
  const [words, setWords] = useState("");
  const [seenFor, setSeenFor] = useState<LinkDraft | null>(null);
  // Re-seed each time it opens, so a cancelled edit does not carry over.
  if (draft !== seenFor) {
    setSeenFor(draft);
    setHref(draft?.href ?? "");
    setWords("");
  }
  const target = normaliseHref(href);
  return (
    <Sheet
      visible={draft !== null}
      onClose={onClose}
      title={draft?.existing ? "Edit link" : "Add a link"}
      subtitle="A web address, an email or a phone number."
      avoidKeyboard
    >
      <View style={{ gap: spacing.lg }}>
        {draft?.needsText ? (
          <Field
            label="Text to show"
            value={words}
            onChangeText={setWords}
            placeholder="Our website"
          />
        ) : null}
        <Field
          label="Link to"
          value={href}
          onChangeText={setHref}
          placeholder="example.com"
          keyboardType="url"
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={() => target && onApply(target, words.trim())}
        />
        <ButtonRow>
          {draft?.existing ? (
            <Button
              label="Remove link"
              icon={Unlink}
              variant="destructive"
              onPress={() => onApply(null, "")}
            />
          ) : null}
          <Button
            label="Save link"
            icon={Link}
            disabled={!target}
            onPress={() => onApply(target, words.trim())}
          />
        </ButtonRow>
      </View>
    </Sheet>
  );
}
