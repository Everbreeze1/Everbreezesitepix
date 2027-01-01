import { useMemo, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { projectDisplayName } from "@everlumen/shared";
import { formatAddress, listProjects } from "@/api/projects";
import type { PhotoPhase } from "@/api/photos";
import { radius, spacing, useTheme } from "@/theme";
import {
  Camera,
  Download,
  EllipsisVertical,
  FileArchive,
  FileText,
  FilePlus,
  FolderInput,
  MapPin,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "@/ui/icons";
import {
  Button,
  Chip,
  Field,
  Icon,
  IconButton,
  ListGroup,
  ListRow,
  RowDivider,
  Sheet,
  SkeletonList,
  Text,
  type LucideIcon,
} from "@/ui";
import { useMyPermissions } from "@/lib/use-access";
import { usePhotoHandOver, type HandOverSelection } from "./PhotoHandOver";

/**
 * The bar that appears when photos are selected.
 *
 * Docked to the bottom rather than floating over the grid, because on a phone
 * the grid is the whole screen and a floating bar covers the photos being
 * chosen. Docking costs two rows of height and keeps every thumbnail visible.
 *
 * The patch actions (phase, tags, move, trash) go through the offline outbox.
 * The hand-over actions the web bar also offers (save, a zip, share links, a
 * report, a document) live in `PhotoHandOver` and show when the screen passes the
 * selected photos in `handOver`. Print is the one web action left out: nobody
 * prints from a job site, and the phone has no print module.
 */

/** iOS will not present a modal while another is still animating out. */
const MODAL_GAP_MS = 350;

export type PhotoBulkAction =
  | { kind: "phase"; phase: PhotoPhase }
  | { kind: "tags"; tags: string[] }
  | { kind: "move"; projectId: string }
  /*
   * The odd one out, and deliberately last in the bar.
   *
   * Every other action here is a patch that goes through the offline outbox and
   * lands whenever there is signal. This one is an online RPC that spends an
   * LLM call and produces a NEW artefact - a write-up of the photographs
   * selected - so it cannot be queued and it is not undone by selecting
   * differently afterwards.
   */
  | { kind: "summarise" }
  | { kind: "trash" };

export function PhotoBulkBar({
  count,
  onCancel,
  onAction,
  /** Hidden when the selection is already the whole of one project. */
  currentProjectId,
  busy: patchBusy = false,
  handOver,
  atScreenEdge = false,
}: {
  count: number;
  onCancel: () => void;
  onAction: (action: PhotoBulkAction) => void;
  currentProjectId?: string;
  busy?: boolean;
  /** The selected photos themselves, for Save, Zip, Share, Report and Document. */
  handOver?: HandOverSelection;
  /** No tab bar below, so keep the buttons clear of the phone's own home bar. */
  atScreenEdge?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<"more" | "phase" | "tags" | "move" | null>(null);
  const handOverFlow = usePhotoHandOver(handOver);
  const busy = patchBusy || handOverFlow.busy;
  const { can, canTrash } = useMyPermissions();
  // One refused photo refuses the whole write, so the button needs all of them.
  const mayTrash = (handOver?.photos ?? []).every((photo) => canTrash(photo.uploaded_by));

  /** Closes More first: iOS will not open a second sheet while one is leaving. */
  const afterMore = (next: () => void) => {
    setSheet(null);
    setTimeout(next, MODAL_GAP_MS);
  };

  // Asked first, now that Trash sits beside Share rather than off the edge.
  const confirmTrash = () => {
    Alert.alert(
      count === 1 ? "Move this photo to Trash?" : `Move ${count} photos to Trash?`,
      "You can restore from Trash for 60 days.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Move to Trash",
          style: "destructive",
          onPress: () => onAction({ kind: "trash" }),
        },
      ],
    );
  };

  return (
    <>
      <View
        style={[
          {
            gap: spacing.sm,
            paddingHorizontal: spacing.md,
            paddingTop: spacing.md,
            paddingBottom: Math.max(spacing.md, atScreenEdge ? insets.bottom : 0),
            backgroundColor: theme.colors.card,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
          },
          theme.elevation.sheet,
        ]}
      >
        {/*
          The count and Create report on a row of their own. Report used to be
          sixth in the scrolling row below, off the edge of a phone, so after
          picking photos there looked to be no way to make one (Aj, 2026-12-25).
        */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <IconButton
            icon={X}
            accessibilityLabel="Clear selection"
            surface={false}
            tone="muted"
            onPress={onCancel}
          />
          <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {`${count} selected`}
          </Text>
          {handOver ? (
            <Button
              label="Create report"
              icon={FilePlus}
              accessibilityHint="Adds the photos to a new or existing report"
              disabled={busy}
              onPress={() => handOverFlow.start("report")}
            />
          ) : null}
        </View>

        {/*
          The actions people reach for, as equal tiles that always fit the
          screen. They used to be small buttons in a row that scrolled sideways,
          which hid Trash off the edge of a phone (Aj, 2027-01-01). Whatever does
          not fit here belongs in More, never in a scrolling row.
        */}
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          {handOver ? (
            <>
              <ActionTile
                label="Save"
                icon={Download}
                accessibilityHint="Saves the photos to this phone"
                disabled={busy}
                onPress={() => handOverFlow.start("save")}
              />
              <ActionTile
                label="Zip"
                accessibilityLabel="Download zip"
                icon={FileArchive}
                accessibilityHint="Puts the originals in one zip file to save or send"
                disabled={busy}
                onPress={() => handOverFlow.start("zip")}
              />
              {can("share_links") ? (
                <ActionTile
                  label="Share"
                  icon={Share2}
                  accessibilityHint="Sends a link to each photo"
                  disabled={busy}
                  onPress={() => handOverFlow.start("share")}
                />
              ) : null}
            </>
          ) : null}
          {mayTrash ? (
            <ActionTile
              label="Trash"
              icon={Trash2}
              destructive
              disabled={busy}
              onPress={confirmTrash}
            />
          ) : null}
          <ActionTile
            label="More"
            icon={EllipsisVertical}
            accessibilityHint="Before or after, tags, move, document and write up"
            disabled={busy}
            onPress={() => setSheet("more")}
          />
        </View>
      </View>

      {handOverFlow.ui}

      <Sheet
        visible={sheet === "more"}
        onClose={() => setSheet(null)}
        title={`${count} ${count === 1 ? "photo" : "photos"} selected`}
      >
        <ListGroup>
          <ListRow
            icon={Camera}
            title="Before or after"
            subtitle="Mark when the photos were taken"
            onPress={() => afterMore(() => setSheet("phase"))}
          />
          <RowDivider />
          <ListRow
            icon={Tag}
            title="Add tags"
            subtitle="Label the photos for searching later"
            onPress={() => afterMore(() => setSheet("tags"))}
          />
          <RowDivider />
          <ListRow
            icon={FolderInput}
            title="Move to another project"
            onPress={() => afterMore(() => setSheet("move"))}
          />
          {handOver ? (
            <>
              <RowDivider />
              <ListRow
                icon={FileText}
                title="Make a document"
                subtitle="A report, summary or document from these photos"
                onPress={() => afterMore(() => handOverFlow.start("document"))}
              />
            </>
          ) : null}
          <RowDivider />
          <ListRow
            icon={Sparkles}
            title="Write up"
            subtitle="AI writes a summary from these photos"
            onPress={() => afterMore(() => onAction({ kind: "summarise" }))}
          />
        </ListGroup>
      </Sheet>

      <PhaseSheet
        visible={sheet === "phase"}
        count={count}
        onClose={() => setSheet(null)}
        onPick={(phase) => {
          setSheet(null);
          onAction({ kind: "phase", phase });
        }}
      />

      <TagSheet
        visible={sheet === "tags"}
        count={count}
        onClose={() => setSheet(null)}
        onApply={(tags) => {
          setSheet(null);
          onAction({ kind: "tags", tags });
        }}
      />

      <MoveSheet
        visible={sheet === "move"}
        count={count}
        currentProjectId={currentProjectId}
        onClose={() => setSheet(null)}
        onPick={(projectId) => {
          setSheet(null);
          onAction({ kind: "move", projectId });
        }}
      />
    </>
  );
}

/** Icon over label, sharing the row's width evenly with its neighbours. */
function ActionTile({
  label,
  icon,
  onPress,
  disabled,
  destructive = false,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  const tone = destructive ? "destructive" : "default";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: 68,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.xs,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: pressed ? theme.colors.accent : theme.colors.secondary,
        opacity: disabled ? 0.45 : 1,
      })}
    >
      <Icon icon={icon} size="lg" tone={tone} />
      <Text
        variant="caption"
        tone={tone}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const PHASES: { id: PhotoPhase; label: string; hint: string }[] = [
  { id: "before", label: "Before", hint: "Condition on arrival" },
  { id: "after", label: "After", hint: "Work completed" },
  { id: "untagged", label: "No phase", hint: "Clears the phase" },
];

function PhaseSheet({
  visible,
  count,
  onClose,
  onPick,
}: {
  visible: boolean;
  count: number;
  onClose: () => void;
  onPick: (phase: PhotoPhase) => void;
}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Set phase"
      subtitle={`${count} ${count === 1 ? "photo" : "photos"}`}
    >
      <ListGroup>
        {PHASES.map((option, i) => (
          <View key={option.id}>
            {i === 0 ? null : <RowDivider inset={false} />}
            <ListRow
              title={option.label}
              subtitle={option.hint}
              onPress={() => onPick(option.id)}
            />
          </View>
        ))}
      </ListGroup>
    </Sheet>
  );
}

/**
 * Adding tags to a selection.
 *
 * Adds only. There is no "replace all tags" here, because the one-way door is
 * the dangerous one: a bulk replace across forty photos silently discards
 * whatever each of them already carried, and nothing on the phone can undo it.
 * Removing a tag is a per-photo action on the photo itself.
 */
function TagSheet({
  visible,
  count,
  onClose,
  onApply,
}: {
  visible: boolean;
  count: number;
  onClose: () => void;
  onApply: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const tags = useMemo(
    () =>
      draft
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    [draft],
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add tags"
      subtitle={`${count} ${count === 1 ? "photo" : "photos"}`}
      footer={
        <Button
          label={tags.length ? `Add ${tags.length === 1 ? "tag" : `${tags.length} tags`}` : "Add"}
          fullWidth
          disabled={tags.length === 0}
          onPress={() => {
            onApply(tags);
            setDraft("");
          }}
        />
      }
    >
      <Field
        label="Tags"
        value={draft}
        onChangeText={setDraft}
        placeholder="Separate with commas"
        hint="Existing tags on each photo are kept."
        autoCapitalize="none"
      />
      {tags.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {tags.map((tag) => (
            <Chip key={tag} label={tag} selected />
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}

function MoveSheet({
  visible,
  count,
  currentProjectId,
  onClose,
  onPick,
}: {
  visible: boolean;
  count: number;
  currentProjectId?: string;
  onClose: () => void;
  onPick: (projectId: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
    enabled: visible,
  });

  // The project the photos are already in is not a destination.
  const projects = (data ?? []).filter((p) => p.id !== currentProjectId);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Move to project"
      subtitle={`${count} ${count === 1 ? "photo" : "photos"}`}
    >
      {isLoading ? (
        <SkeletonList rows={5} />
      ) : projects.length === 0 ? (
        <Text variant="body" tone="muted">
          There is nowhere else to move these. Create another project first.
        </Text>
      ) : (
        <ListGroup>
          {projects.map((project, i) => (
            <View key={project.id}>
              {i === 0 ? null : <RowDivider />}
              <ListRow
                icon={MapPin}
                title={projectDisplayName(project)}
                subtitle={formatAddress(project) ?? undefined}
                onPress={() => onPick(project.id)}
              />
            </View>
          ))}
        </ListGroup>
      )}
    </Sheet>
  );
}
