import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateSummary, type ResolvedSummaryPhoto } from "@/api/summaries";
import {
  offsetLabel,
  orderedNotes,
  photoNoteError,
  plainBody,
  type WalkthroughSummary,
} from "@/api/summary-view";
import { summarySections } from "@/api/walkthrough-list-view";
import { radius, spacing, useTheme } from "@/theme";
import { Pencil, Play } from "@/ui/icons";
import { Button, Card, Field, Icon, PhotoThumb, SectionHeader, Sheet, Text } from "@/ui";

/**
 * The body of an AI Summary: the write-up in its headed sections, then every
 * photo with the note the AI wrote for it. The AI already heard what was said
 * near each shot and wrote it into that note, so the raw words are not shown
 * again under it. Each note is a caption the person can correct: tap it.
 *
 * Shared by the walkthrough screen, where it sits under the video, and by the
 * write-up's own screen. One renderer, so the two cannot drift into showing
 * the same report two ways.
 */
export function SummaryReport({
  summary,
  photos,
  onSeek,
}: {
  summary: WalkthroughSummary;
  photos: ResolvedSummaryPhoto[];
  /** When the recording is on screen, a photo's time jumps the player there. */
  onSeek?: (offsetSeconds: number) => void;
}) {
  const theme = useTheme();
  const sections = useMemo(() => summarySections(summary.markdown), [summary.markdown]);
  const notes = useMemo(() => orderedNotes(summary.photoNotes ?? []), [summary.photoNotes]);
  const photoById = useMemo(() => new Map(photos.map((p) => [p.photoId, p])), [photos]);

  const queryClient = useQueryClient();
  /* The caption being edited: null while the sheet is closed. */
  const [draft, setDraft] = useState<{ photoId: string; note: string } | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const saveNote = useMutation({
    mutationFn: (photoNote: { photoId: string; note: string }) =>
      updateSummary({ summaryId: summary.id, photoNote }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["summary", summary.id] });
      setDraft(null);
    },
    onError: (error: unknown) =>
      setDraftError(error instanceof Error ? error.message : "That did not save."),
  });

  function commitNote() {
    if (!draft) return;
    const bad = photoNoteError(draft.note);
    setDraftError(bad);
    if (!bad) saveNote.mutate({ photoId: draft.photoId, note: draft.note.trim() });
  }

  return (
    <View style={{ gap: spacing.md }}>
      {sections.length > 0 ? (
        <Card style={{ gap: spacing.lg }}>
          {sections.map((section, index) => (
            <View
              key={`${section.heading ?? "intro"}-${index}`}
              style={{
                gap: spacing.xs,
                paddingTop: index === 0 ? 0 : spacing.lg,
                borderTopWidth: index === 0 ? 0 : 1,
                borderTopColor: theme.colors.border,
              }}
            >
              {section.heading ? (
                <Text variant="overline" tone="primary">
                  {section.heading.toUpperCase()}
                </Text>
              ) : null}
              {section.body ? <Text variant="body">{plainBody(section.body)}</Text> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {notes.length > 0 ? (
        <>
          <SectionHeader title="Photos" count={notes.length} />
          <View style={{ gap: spacing.md }}>
            {notes.map((note) => {
              const photo = photoById.get(note.photoId);
              // The photo's own caption stands in for an empty note, as on the web.
              const caption = note.note.trim() || photo?.note || "";
              const time = offsetLabel(note, Boolean(summary.walkthroughId));
              return (
                <Card key={note.photoId} padded={false}>
                  <PhotoThumb
                    uri={photo?.imageUrl}
                    width="100%"
                    height={200}
                    contentFit="cover"
                    rounded={0}
                    showLabel
                  />
                  <View style={{ padding: spacing.lg, gap: spacing.sm }}>
                    {time ? (
                      onSeek ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Play the video from ${time}`}
                          onPress={() => onSeek(note.offsetSeconds)}
                          style={({ pressed }) => ({
                            alignSelf: "flex-start",
                            flexDirection: "row",
                            alignItems: "center",
                            gap: spacing.xs,
                            paddingHorizontal: spacing.sm,
                            paddingVertical: 2,
                            borderRadius: radius.pill,
                            backgroundColor: theme.colors.accent,
                            opacity: pressed ? 0.7 : 1,
                          })}
                        >
                          <Icon icon={Play} size="xs" tone="primary" />
                          <Text variant="caption" tone="primary">
                            {`${time} into the walk`}
                          </Text>
                        </Pressable>
                      ) : (
                        <Text variant="caption" tone="muted">
                          {time} into the walk
                        </Text>
                      )
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        caption ? `Edit caption: ${caption}` : "Add a caption to this photo"
                      }
                      hitSlop={spacing.sm}
                      onPress={() => {
                        setDraftError(null);
                        setDraft({ photoId: note.photoId, note: caption });
                      }}
                      style={({ pressed }) => ({ gap: spacing.sm, opacity: pressed ? 0.7 : 1 })}
                    >
                      {caption ? <Text variant="body">{caption}</Text> : null}
                      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                        <Icon icon={Pencil} size="xs" tone="primary" />
                        <Text variant="caption" tone="primary">
                          {caption ? "Edit caption" : "Add a caption"}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                </Card>
              );
            })}
          </View>
        </>
      ) : null}

      <Sheet
        visible={draft !== null}
        onClose={() => {
          if (!saveNote.isPending) setDraft(null);
        }}
        title="Edit caption"
        avoidKeyboard
        footer={
          <Button
            label={saveNote.isPending ? "Saving" : "Save"}
            fullWidth
            loading={saveNote.isPending}
            disabled={saveNote.isPending}
            onPress={commitNote}
          />
        }
      >
        <Field
          value={draft?.note ?? ""}
          onChangeText={(note) => {
            setDraft((current) => (current ? { ...current, note } : current));
            if (draftError) setDraftError(null);
          }}
          multiline
          rows={4}
          placeholder="What this photo shows"
          error={draftError ?? undefined}
        />
      </Sheet>
    </View>
  );
}
