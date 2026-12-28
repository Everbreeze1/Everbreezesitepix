import { Pressable } from "react-native";
import { router } from "expo-router";
import { FolderSearch, Search } from "@/ui/icons";
import { Icon } from "@/ui";

/**
 * Opens the project search, from beside the menu in every page's header.
 *
 * Aj, 2026-12-28: "a search function anywhere on the app, so we can search for
 * any project based on their label or tags". The Projects tab has no copy: its
 * own search does the same job, and Jon's rule is one search per page. The
 * Photo Library already has a magnifier that searches photos, so there
 * `besidePageSearch` draws this one as a folder.
 */
export function ProjectSearchButton({ besidePageSearch = false }: { besidePageSearch?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Find a project"
      accessibilityHint="Searches by name, address, label or tag"
      onPress={() => router.push("/search")}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon icon={besidePageSearch ? FolderSearch : Search} size="md" />
    </Pressable>
  );
}
