import { View } from "react-native";
import type { BlueprintItemKind } from "@/api/blueprints-view";
import { radius, useTheme, type ColorScheme } from "@/theme";
import { Camera, ClipboardCheck, FileText, ScrollText, Tag, Workflow } from "@/ui/icons";
import { Icon, type LucideIcon } from "@/ui";

/** The glyph for each kind of thing a project template can hold. */
export const KIND_ICON: Record<BlueprintItemKind, LucideIcon> = {
  checklist: ClipboardCheck,
  workflow: Workflow,
  document: FileText,
  report: ScrollText,
  walkthrough: Camera,
  label_set: Tag,
};

/**
 * One colour per kind, the web's `KIND_OUTCOME` tints: the 600 step on light,
 * the 400 step on dark. `soft` is the same colour at the web's 10%.
 */
const KIND_COLOR: Record<BlueprintItemKind, Record<ColorScheme | "soft", string>> = {
  checklist: { light: "#059669", dark: "#34d399", soft: "rgba(16, 185, 129, 0.12)" },
  workflow: { light: "#7c3aed", dark: "#a78bfa", soft: "rgba(139, 92, 246, 0.12)" },
  document: { light: "#e11d48", dark: "#fb7185", soft: "rgba(244, 63, 94, 0.12)" },
  report: { light: "#0284c7", dark: "#38bdf8", soft: "rgba(14, 165, 233, 0.12)" },
  walkthrough: { light: "#0d9488", dark: "#2dd4bf", soft: "rgba(20, 184, 166, 0.12)" },
  label_set: { light: "#ea580c", dark: "#fb923c", soft: "rgba(249, 115, 22, 0.12)" },
};

/** The coloured square that says which kind a group is. */
export function KindTile({ kind }: { kind: BlueprintItemKind }) {
  const theme = useTheme();
  const color = KIND_COLOR[kind];
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: radius.sm,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color.soft,
      }}
    >
      <Icon icon={KIND_ICON[kind]} size="md" color={color[theme.scheme]} />
    </View>
  );
}
