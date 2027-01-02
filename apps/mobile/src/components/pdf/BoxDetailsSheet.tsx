import { View } from "react-native";
import { CHECKED_TEXT, isDrawnBox, PDF_BOX_NAMES, type PdfBox } from "@everlumen/shared";
import { SwitchRow } from "@/components/portfolio/SwitchRow";
import { spacing } from "@/theme";
import { Trash2 } from "@/ui/icons";
import { Button, Chip, Field, Sheet, Text } from "@/ui";

/** Today, as a document would print it: "Dec 13, 2026". */
const today = () =>
  new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** One box on a PDF: who it is for, what it is called, and filling it in now. */
export function BoxDetailsSheet({
  visible,
  box,
  people,
  onChange,
  onRemove,
  onClose,
}: {
  visible: boolean;
  box: PdfBox | null;
  people: string[];
  onChange: (patch: Partial<PdfBox>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const drawn = box ? isDrawnBox(box.kind) : false;
  const close = () => {
    if (box && !box.label.trim()) onChange({ label: PDF_BOX_NAMES[box.kind] });
    onClose();
  };
  return (
    <Sheet
      visible={visible && box !== null}
      onClose={close}
      title={box ? PDF_BOX_NAMES[box.kind] : undefined}
      avoidKeyboard
      footer={<Button label="Done" fullWidth onPress={close} />}
    >
      {box ? (
        <>
          <Text variant="caption" tone="muted">
            Filled in by
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            {people.map((person) => (
              <Chip
                key={person}
                label={person}
                selected={person.toLowerCase() === box.who.toLowerCase()}
                onPress={() => onChange({ who: person })}
              />
            ))}
          </View>
          {drawn ? null : (
            <>
              <Field
                label="Name"
                value={box.label}
                onChangeText={(label) => onChange({ label: label.slice(0, 80) })}
              />
              <SwitchRow
                label="Must be filled in"
                value={box.required}
                onChange={(required) => onChange({ required })}
              />
            </>
          )}
          {box.kind === "check" ? (
            <SwitchRow
              label="Tick it now"
              value={Boolean(box.value)}
              onChange={(on) => onChange({ value: on ? CHECKED_TEXT : "" })}
            />
          ) : drawn ? null : (
            <>
              <Field
                label="Fill it in now (optional)"
                value={box.value}
                onChangeText={(value) => onChange({ value })}
                placeholder={`Left for ${box.who}`}
              />
              {box.kind === "date" && !box.value ? (
                <Button
                  label="Today"
                  variant="secondary"
                  size="sm"
                  onPress={() => onChange({ value: today() })}
                />
              ) : null}
            </>
          )}
          <Button
            label="Remove box"
            icon={Trash2}
            variant="destructive"
            fullWidth
            onPress={onRemove}
          />
        </>
      ) : null}
    </Sheet>
  );
}
