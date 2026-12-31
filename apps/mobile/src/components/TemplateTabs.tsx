import { View } from "react-native";
import { router } from "expo-router";
import { spacing } from "@/theme";
import { ChipGroup } from "@/ui";

/** The template libraries, in the order of the website's Templates page. */
const TABS = [
  { id: "/blueprints", label: "Project templates" },
  { id: "/checklists", label: "Checklists" },
  { id: "/document-templates", label: "Documents" },
  { id: "/report-templates", label: "Reports" },
] as const;

type TemplateTab = (typeof TABS)[number]["id"];

/**
 * The strip across the top of Templates. Checklists and Documents used to be
 * menu rows of their own, and "Documents" read as the place project files are
 * kept (Aj, 2026-12-31).
 *
 * Each library is still its own screen. Moving between them replaces the
 * screen, so Back leaves Templates instead of retracing every tab.
 */
export function TemplateTabs({ value }: { value: TemplateTab }) {
  return (
    <View style={{ paddingTop: spacing.lg }}>
      <ChipGroup
        label="Template library"
        options={[...TABS]}
        value={value}
        onChange={(next) => {
          if (next !== value) router.replace(next);
        }}
      />
    </View>
  );
}
