import { useMemo, useState } from "react";
import { Linking, Pressable, Text as RNText, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { INTERNAL_NOTICE } from "@/api/daily-log-view";
import { getPhotosByIds } from "@/api/photo-viewer";
import { signPhotoUrls, type PhotoListItem } from "@/api/photos";
import {
  isTextBlock,
  rawFigures,
  rawImages,
  rawLabel,
  runsText,
  visibleText,
  type DocBlock,
  type RawFigure,
  type Run,
} from "@/api/rich-doc";
import { DocTableCard } from "@/components/DocTableCard";
import { PhotoViewer } from "@/components/photo-viewer";
import { parseDocTable } from "@/lib/doc-table";
import { radius, spacing, useTheme } from "@/theme";
import { Lock } from "@/ui/icons";
import { Badge, Button, PhotoThumb, Text } from "@/ui";

/**
 * A page as something to read: headings, notes and the real photos.
 *
 * `FormattedTextEditor` is for changing a page, and shows what it cannot edit
 * as a locked card. Opening a daily log landed there, so the photos the log is
 * about read "Kept exactly as it is. Change it on the web." (Aj, 2026-12-25).
 * Generated reports read the same way (Aj, 2026-12-31). Tapping a photo opens the same viewer as the project grid, and swiping goes
 * through the page's own photos in order.
 */
export function DocReader({ blocks, projectId }: { blocks: DocBlock[]; projectId: string }) {
  const theme = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);

  const photoIds = useMemo(() => {
    const ids = blocks.flatMap((block) =>
      isTextBlock(block) ? [] : rawImages(block.html).map((image) => image.photoId),
    );
    return [...new Set(ids.filter((id): id is string => Boolean(id)))];
  }, [blocks]);

  const photosQuery = useQuery({
    queryKey: ["doc-photos", photoIds],
    queryFn: async () => {
      const photos = await getPhotosByIds(photoIds);
      return { photos, urls: await signPhotoUrls(photos) };
    },
    enabled: photoIds.length > 0,
    // The signed links last an hour.
    staleTime: 45 * 60 * 1000,
  });
  const photos = photosQuery.data?.photos ?? [];
  const urls = photosQuery.data?.urls ?? {};

  let number = 0;

  return (
    <View style={{ gap: spacing.sm }}>
      {blocks.map((block) => {
        if (!isTextBlock(block) || block.kind !== "number") number = 0;

        if (isTextBlock(block)) {
          if (!runsText(block.runs).trim()) return null;
          if (block.kind === "heading") {
            return (
              <Text
                key={block.id}
                variant={block.level <= 1 ? "title" : "heading"}
                accessibilityRole="header"
                style={{ marginTop: spacing.lg }}
              >
                <Runs runs={block.runs} />
              </Text>
            );
          }
          if (block.kind === "paragraph") {
            return (
              <Text key={block.id} variant="body">
                <Runs runs={block.runs} />
              </Text>
            );
          }
          const marker = block.kind === "number" ? `${(number += 1)}.` : "\u2022";
          return (
            <View key={block.id} style={{ flexDirection: "row", gap: spacing.sm }}>
              <Text variant="body" tone="muted" style={{ minWidth: 14 }}>
                {marker}
              </Text>
              <Text variant="body" style={{ flex: 1 }}>
                <Runs runs={block.runs} />
              </Text>
            </View>
          );
        }

        const { lead, figures } = rawFigures(block.html);
        if (figures.length > 0) {
          return (
            <View key={block.id} style={{ gap: spacing.sm }}>
              {lead ? <Text variant="body">{lead}</Text> : null}
              <PhotoFigures
                figures={figures}
                photos={photos}
                urls={urls}
                loading={photosQuery.isLoading}
                onOpen={setOpenId}
              />
            </View>
          );
        }

        if (parseDocTable(block.html)) {
          return (
            <DocTableCard
              key={block.id}
              html={block.html}
              editable={false}
              onChangeHtml={() => {}}
            />
          );
        }

        const label = rawLabel(block.html);
        if (label === "Page break") {
          return (
            <View
              key={block.id}
              style={{
                height: 1,
                marginVertical: spacing.md,
                backgroundColor: theme.colors.border,
              }}
            />
          );
        }
        const words = visibleText(block.html);
        if (!words) return null;
        if (words.includes(INTERNAL_NOTICE)) {
          return (
            <Badge
              key={block.id}
              label={INTERNAL_NOTICE}
              tone="warning"
              icon={Lock}
              variant="soft"
            />
          );
        }
        return (
          <Text key={block.id} variant="body">
            {words}
          </Text>
        );
      })}

      <PhotoViewer
        photos={photos}
        urls={urls}
        photoId={openId}
        onClose={() => setOpenId(null)}
        projectId={projectId}
        inProject
      />
    </View>
  );
}

/** Drawn at once: a whole-job report can hold 400, too many pictures for a phone. */
const FIGURES_STEP = 30;

/** Photos with the words written under each. One fills the width; several sit two across. */
function PhotoFigures({
  figures,
  photos,
  urls,
  loading,
  onOpen,
}: {
  figures: RawFigure[];
  photos: PhotoListItem[];
  urls: Record<string, string>;
  loading: boolean;
  onOpen: (id: string | null) => void;
}) {
  const theme = useTheme();
  const [shown, setShown] = useState(FIGURES_STEP);
  const single = figures.length === 1;
  const left = figures.length - shown;

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {figures.slice(0, shown).map((figure, index) => {
          const id = figure.photoId;
          const known = id ? photos.some((photo) => photo.id === id) : false;
          const aspectRatio = single ? 4 / 3 : 1;
          return (
            <View
              key={`${id ?? "image"}-${index}`}
              style={{ width: single ? "100%" : "48%", gap: spacing.xs }}
            >
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel={`Photo ${index + 1} of ${figures.length}`}
                disabled={!known}
                onPress={() => onOpen(id)}
              >
                {loading && id ? (
                  // Not the full-size original while the small copy is on its way.
                  <View
                    style={{
                      width: "100%",
                      aspectRatio,
                      borderRadius: radius.lg,
                      backgroundColor: theme.colors.secondary,
                    }}
                  />
                ) : (
                  <PhotoThumb
                    uri={(id ? urls[id] : null) || figure.src}
                    aspectRatio={aspectRatio}
                    rounded={radius.lg}
                    showLabel
                  />
                )}
              </Pressable>
              {figure.caption ? (
                <Text variant="caption" tone="muted">
                  {figure.caption}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {left > 0 ? (
        <Button
          label={`Show ${Math.min(left, FIGURES_STEP)} more of ${figures.length} photos`}
          variant="secondary"
          size="sm"
          onPress={() => setShown((n) => n + FIGURES_STEP)}
        />
      ) : null}
    </View>
  );
}

function Runs({ runs }: { runs: Run[] }) {
  const theme = useTheme();
  return (
    <>
      {runs.map((run, index) => {
        const has = (type: string) => run.marks.some((mark) => mark.type === type);
        const link = run.marks.find((mark) => mark.type === "link");
        const href = link?.type === "link" ? link.href : null;
        return (
          // The plain element: it takes the size of the heading or line around it.
          <RNText
            key={index}
            onPress={href ? () => void Linking.openURL(href).catch(() => {}) : undefined}
            style={{
              ...(has("bold") ? { fontWeight: "700" as const } : {}),
              ...(has("italic") ? { fontStyle: "italic" as const } : {}),
              ...(href
                ? { color: theme.colors.primary, textDecorationLine: "underline" as const }
                : {}),
            }}
          >
            {run.text}
          </RNText>
        );
      })}
    </>
  );
}
