import { useState } from "react";
import { Alert, View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { createBuiltReport, type BuiltReport, type BuiltReportStart } from "@/api/report-builder";
import type { CoverOptions, PhotosPerPage } from "@/api/report-builder-view";
import { defaultReportTitle, reportTitleError } from "@/api/report-view";
import { ATTACHED_SECTION_TITLE, type AttachablePhoto } from "@/api/photo-selection-view";
import { spacing } from "@/theme";
import { Button, Field, ListGroup, RowDivider, SectionHeader, Sheet, Text } from "@/ui";
import { PhotosPerPagePicker, ToggleRow } from "./ReportControls";

const BLANK: BuiltReportStart = { kind: "blank" };

const FULL_COVER: CoverOptions = {
  cover_enabled: true,
  cover_show_project_name: true,
  cover_show_address: true,
  cover_show_date: true,
  cover_show_author: true,
};

/**
 * A new hand-written report: title, cover page and photos per page, for the
 * blank start or the template picked a step before. Everything stays editable
 * in the report afterwards.
 */
export function NewBuiltReportSheet({
  visible,
  projectId,
  projectName,
  start = BLANK,
  attachPhotos,
  onClose,
  onCreated,
}: {
  visible: boolean;
  projectId: string;
  projectName: string;
  /** The template picked a step before. Blank without one. */
  start?: BuiltReportStart;
  /** Selected photos to file under a "Photos" section, as the web's bulk bar does. */
  attachPhotos?: readonly AttachablePhoto[];
  onClose: () => void;
  onCreated: (report: BuiltReport) => void;
}) {
  const [title, setTitle] = useState(() =>
    start.kind === "blank"
      ? defaultReportTitle(projectName)
      : [projectName, startOf(start).name].filter(Boolean).join(" - "),
  );
  const [titleError, setTitleError] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState(
    start.kind === "saved" ? (start.template.subtitle ?? "") : "",
  );
  const [perPage, setPerPage] = useState<PhotosPerPage>(
    start.kind === "blank" ? 2 : (startOf(start).photosPerPage ?? 2),
  );
  const [cover, setCover] = useState<CoverOptions>(
    start.kind === "starter"
      ? {
          cover_enabled: start.starter.cover.enabled,
          cover_show_project_name: start.starter.cover.showProjectName,
          cover_show_address: start.starter.cover.showAddress,
          cover_show_date: start.starter.cover.showDate,
          cover_show_author: start.starter.cover.showAuthor,
        }
      : FULL_COVER,
  );
  const [failure, setFailure] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      createBuiltReport({
        projectId,
        title: title.trim(),
        subtitle: subtitle.trim() || null,
        photosPerPage: perPage,
        cover,
        start,
        attachPhotos,
      }),
    onSuccess: ({ report, warning }) => {
      if (warning) Alert.alert("Report created", warning);
      onCreated(report);
    },
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Could not create the report."),
  });

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="New report"
      subtitle="Cover page and sections you fill in"
      maxHeightRatio={0.92}
      footer={
        <View style={{ gap: spacing.sm }}>
          {failure ? (
            <Text variant="caption" tone="destructive">
              {failure}
            </Text>
          ) : null}
          <Button
            label="Create report"
            fullWidth
            loading={create.isPending}
            disabled={create.isPending}
            onPress={() => {
              const bad = reportTitleError(title);
              if (bad) {
                setTitleError(bad);
                return;
              }
              create.mutate();
            }}
          />
        </View>
      }
    >
      <View style={{ gap: spacing.md }}>
        {attachPhotos?.length ? (
          <Text variant="caption" tone="muted">
            {`${attachPhotos.length} selected photo${
              attachPhotos.length === 1 ? "" : "s"
            } will be filed under "${ATTACHED_SECTION_TITLE}". Rename or move them in the report.`}
          </Text>
        ) : null}
        <Field
          label="Title"
          value={title}
          onChangeText={(next) => {
            setTitle(next);
            if (titleError) setTitleError(null);
          }}
          error={titleError ?? undefined}
        />
        <Field
          label="Subtitle (optional)"
          value={subtitle}
          onChangeText={setSubtitle}
          placeholder="Shown under the title on the cover"
        />
        <PhotosPerPagePicker value={perPage} onChange={setPerPage} />

        <SectionHeader title="Cover page" />
        <ListGroup>
          <ToggleRow
            title="Cover page"
            value={cover.cover_enabled}
            onChange={(v) => setCover((c) => ({ ...c, cover_enabled: v }))}
          />
          {cover.cover_enabled ? (
            <>
              <RowDivider />
              <ToggleRow
                title="Project name"
                value={cover.cover_show_project_name}
                onChange={(v) => setCover((c) => ({ ...c, cover_show_project_name: v }))}
              />
              <RowDivider />
              <ToggleRow
                title="Address"
                value={cover.cover_show_address}
                onChange={(v) => setCover((c) => ({ ...c, cover_show_address: v }))}
              />
              <RowDivider />
              <ToggleRow
                title="Date"
                value={cover.cover_show_date}
                onChange={(v) => setCover((c) => ({ ...c, cover_show_date: v }))}
              />
              <RowDivider />
              <ToggleRow
                title="Author name"
                value={cover.cover_show_author}
                onChange={(v) => setCover((c) => ({ ...c, cover_show_author: v }))}
              />
            </>
          ) : null}
        </ListGroup>
      </View>
    </Sheet>
  );
}

/** The template behind a start, whichever kind it is. */
function startOf(start: Exclude<BuiltReportStart, { kind: "blank" }>) {
  return start.kind === "starter" ? start.starter : start.template;
}
