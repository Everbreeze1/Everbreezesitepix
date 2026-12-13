import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { VoiceInputProvider } from "@/components/VoiceInput";
import {
  cellInputKind,
  cellPrompt,
  nextEditableCell,
  parseDocTable,
  setTableCellText,
  type DocTable,
  type TableCell,
} from "@/lib/doc-table";
import { radius, spacing, useLayout, useTheme } from "@/theme";
import { Button, ButtonRow, Field, Sheet, Text } from "@/ui";

/**
 * A document's table, drawn as a table, with boxes you can tap to fill in.
 *
 * It used to be a locked "change it on the web" card, so none of a Service
 * Call document's highlighted boxes could be filled in on the tablet. Now an
 * empty box shows what it wants ("Customer name", "Phone") in a highlighted
 * cell; tapping it opens a sheet with one field, the right keyboard and a mic,
 * and Next goes straight on to the following box. The value goes back into
 * the table's own HTML (see `lib/doc-table.ts`), so the document reads the
 * same on the web and in the PDF.
 */

type Props = {
  html: string;
  editable: boolean;
  onChangeHtml: (next: string) => void;
};

/** Narrowest a column gets before the table scrolls sideways instead. */
const MIN_COLUMN = 110;

export function DocTableCard({ html, editable, onChangeHtml }: Props) {
  const theme = useTheme();
  const layout = useLayout();
  const table = useMemo(() => parseDocTable(html), [html]);
  const [editing, setEditing] = useState<{ row: number; col: number } | null>(null);
  const [draft, setDraft] = useState("");

  if (!table) return null;
  const columns = Math.max(...table.rows.map((r) => r.length));
  const cell = editing ? (table.rows[editing.row]?.[editing.col] ?? null) : null;
  const prompt = cell ? cellPrompt(table, cell) : "";
  const kind = cellInputKind(prompt);
  const following = cell ? nextEditableCell(table, cell) : null;

  function open(target: TableCell) {
    setDraft(target.text);
    setEditing({ row: target.row, col: target.col });
  }

  /** Write the box, and return the HTML it now has. */
  function save(): string {
    if (!cell || draft.trim() === cell.text.trim()) return html;
    const next = setTableCellText(html, cell.row, cell.col, draft);
    if (next !== html) onChangeHtml(next);
    return next;
  }

  function goNext() {
    const after = save();
    const t: DocTable | null = parseDocTable(after);
    const target = t && cell ? nextEditableCell(t, cell) : null;
    if (target) open(target);
    else setEditing(null);
  }

  const grid = (
    <View
      style={{
        minWidth: columns * MIN_COLUMN,
        flexGrow: 1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: radius.md,
        overflow: "hidden",
      }}
    >
      {table.rows.map((row, r) => (
        <View
          key={r}
          style={{
            flexDirection: "row",
            borderTopWidth: r === 0 ? 0 : 1,
            borderTopColor: theme.colors.border,
          }}
        >
          {row.map((c) => (
            <TableBox
              key={c.col}
              cell={c}
              prompt={cellPrompt(table, c)}
              editable={editable}
              last={c.col === row.length - 1}
              onPress={() => open(c)}
            />
          ))}
        </View>
      ))}
    </View>
  );

  return (
    <View>
      {layout.width - spacing.lg * 2 >= columns * MIN_COLUMN ? (
        grid
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {grid}
        </ScrollView>
      )}

      <VoiceInputProvider>
        <Sheet
          visible={cell !== null}
          onClose={() => {
            save();
            setEditing(null);
          }}
          title={prompt}
          subtitle="Type it, or tap the mic and say it."
        >
          <View style={{ gap: spacing.lg }}>
            <Field
              value={draft}
              onChangeText={setDraft}
              placeholder={prompt}
              voice
              multiline={kind === "long"}
              rows={3}
              keyboardType={
                kind === "number" ? "decimal-pad" : kind === "phone" ? "phone-pad" : "default"
              }
              returnKeyType={following ? "next" : "done"}
              onSubmitEditing={kind === "long" ? undefined : goNext}
            />
            {/* The primary action on the right, for a right-handed thumb. */}
            <ButtonRow>
              {draft ? (
                <Button label="Clear" variant="ghost" size="sm" onPress={() => setDraft("")} />
              ) : null}
              <View style={{ flex: 1 }} />
              <Button
                label="Done"
                variant="secondary"
                size="sm"
                onPress={() => {
                  save();
                  setEditing(null);
                }}
              />
              {following ? <Button label="Next" size="sm" onPress={goNext} /> : null}
            </ButtonRow>
          </View>
        </Sheet>
      </VoiceInputProvider>
    </View>
  );
}

function TableBox({
  cell,
  prompt,
  editable,
  last,
  onPress,
}: {
  cell: TableCell;
  prompt: string;
  editable: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const tappable = editable && cell.editable;
  const empty = !cell.text.trim();
  const box = {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    justifyContent: "center" as const,
    borderRightWidth: last ? 0 : 1,
    borderRightColor: theme.colors.border,
    backgroundColor: cell.header ? theme.colors.muted : theme.colors.card,
  };

  if (!tappable) {
    return (
      <View style={box}>
        <Text variant={cell.header ? "caption" : "body"} tone={cell.header ? "muted" : "default"}>
          {cell.text}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={empty ? `Fill in ${prompt}` : `${prompt}: ${cell.text}. Tap to change`}
      onPress={onPress}
      style={({ pressed }) => [box, pressed ? { backgroundColor: theme.colors.accent } : null]}
    >
      {empty ? (
        // The highlighted box: what it wants, in a dashed outline.
        <View
          style={{
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: theme.colors.primary,
            borderRadius: radius.sm,
            paddingHorizontal: spacing.xs,
            paddingVertical: 2,
          }}
        >
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {cell.label ?? "Tap to fill in"}
          </Text>
        </View>
      ) : (
        <Text variant="body">{cell.text}</Text>
      )}
    </Pressable>
  );
}
