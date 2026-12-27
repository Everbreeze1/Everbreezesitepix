import { Share, View } from "react-native";
import { spacing } from "@/theme";
import { Button, Sheet, Text } from "@/ui";

/**
 * The words read off a scanned page, all of them, to check, copy or send.
 *
 * Selectable, so one line (a serial number, a total) can be copied on its own;
 * the phone's share sheet copies or sends the whole page. Adding it to the
 * note is the person's choice rather than automatic, because a note is shown
 * under the photo and goes into reports and customer links.
 */
export function ScanTextSheet({
  visible,
  text,
  onAddToNote,
  onClose,
}: {
  visible: boolean;
  text: string;
  onAddToNote: (text: string) => void;
  onClose: () => void;
}) {
  async function share() {
    try {
      await Share.share({ message: text });
    } catch {
      // Dismissing the share sheet is not a failure.
    }
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Text on this page"
      subtitle="Press and hold to select part of it"
      footer={
        <View style={{ flexDirection: "row", gap: spacing.md, justifyContent: "flex-end" }}>
          <Button label="Copy or send" variant="outline" onPress={() => void share()} />
          <Button label="Add to note" onPress={() => onAddToNote(text)} />
        </View>
      }
    >
      <Text selectable>{text}</Text>
    </Sheet>
  );
}
