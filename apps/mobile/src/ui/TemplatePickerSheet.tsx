import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { reportTemplateList, type ReportTemplateChoice } from "@everlumen/shared";
import {
  createPageFromTemplate,
  listDocumentTemplates,
  previewDocumentTemplate,
  type DocumentPageSummary,
  type DocumentTemplate,
} from "@/api/pages";
import {
  createBlocker,
  fieldSummary,
  groupTemplates,
  templateEditability,
  unresolvedFields,
} from "@/api/template-picker-view";
import {
  listSavedReportTemplates,
  reportStarters,
  type BuiltReportStart,
} from "@/api/report-builder";
import { spacing } from "@/theme";
import { LayoutTemplate, TriangleAlert } from "@/ui/icons";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card, SectionHeader } from "./Card";
import { Field } from "./Field";
import { Icon } from "./Icon";
import { ListGroup, ListRow, RowDivider } from "./ListRow";
import { Sheet } from "./Sheet";
import { EmptyState, ErrorState, SkeletonList } from "./State";
import { Text } from "./Text";

type Group = {
  title: string;
  rows: { key: string; name: string; description: string | null; onPress: () => void }[];
};

/**
 * Start a document from one of the company's templates.
 *
 * Two steps, because the second cannot honestly be skipped. Picking a template
 * is a list; what happens next depends on the template, and the person has to
 * be told before a document exists rather than after:
 *
 *   - which merge tokens this job already answers, and which they must type
 *   - whether the result will be editable on the phone at all
 *
 * That second point is why this feature was once argued against. A document
 * built from a seeded template is rich HTML and the phone editor refuses to
 * rebuild it, so the page is read-only here. But read-only still means
 * appendable, shareable and exportable as a PDF, which is the whole of what a
 * handover certificate is for on site. The problem was never the limitation, it
 * was finding out afterwards.
 */
export function TemplatePickerSheet({
  visible,
  projectId,
  folderId = null,
  kind = "document",
  withPhotos = false,
  onPickBuilt,
  onClose,
  onCreated,
}: {
  visible: boolean;
  projectId: string;
  /** The folder the document is filed in. */
  folderId?: string | null;
  /** Which templates to list. Each is offered in one place only. */
  kind?: "document" | "report";
  /** Photos are waiting to go in, so only reports with a place for them. */
  withPhotos?: boolean;
  /** A report template made of sections was picked. The caller builds it. */
  onPickBuilt?: (start: BuiltReportStart) => void;
  onClose: () => void;
  onCreated: (page: DocumentPageSummary) => void;
}) {
  const [chosen, setChosen] = useState<DocumentTemplate | null>(null);
  const [title, setTitle] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [seededFor, setSeededFor] = useState<string | null>(null);

  const templates = useQuery({
    queryKey: ["document-templates"],
    queryFn: listDocumentTemplates,
    enabled: visible,
    staleTime: 5 * 60 * 1000,
  });

  const preview = useQuery({
    queryKey: ["template-preview", chosen?.id, projectId],
    queryFn: () => previewDocumentTemplate({ templateId: chosen!.id, projectId }),
    enabled: visible && Boolean(chosen),
  });

  /*
   * The suggested title arrives with the preview and seeds the field once per
   * template. Seeding on every render would fight anybody typing into it.
   */
  const suggested = preview.data?.suggestedTitle ?? "";
  if (suggested && chosen && seededFor !== chosen.id) {
    setSeededFor(chosen.id);
    setTitle(suggested);
  }

  const saved = useQuery({
    queryKey: ["report-templates"],
    queryFn: listSavedReportTemplates,
    enabled: visible && kind === "report",
    staleTime: 5 * 60 * 1000,
  });

  const groups = useMemo<Group[]>(() => {
    const documents = templates.data ?? [];
    if (kind === "document") {
      return groupTemplates(documents.filter((t) => t.filesUnder !== "report")).map((group) => ({
        title: group.category,
        rows: group.templates.map((t) => ({
          key: t.id,
          name: t.name,
          description: t.description,
          onPress: () => setChosen(t),
        })),
      }));
    }
    const list = reportTemplateList({
      documents,
      saved: (saved.data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        subtitle: t.subtitle,
        photosPerPage: t.photosPerPage,
        sections: t.headings.map((title, i) => ({ title, body: t.bodies[i] ?? "" })),
      })),
      starters: reportStarters,
      rank: () => 0,
      withPhotos,
    });
    const startFor = (choice: ReportTemplateChoice): BuiltReportStart | null => {
      const starter = reportStarters.find((s) => `starter-${s.id}` === choice.key);
      if (starter) return { kind: "starter", starter };
      const template = (saved.data ?? []).find((t) => `saved-${t.id}` === choice.key);
      return template ? { kind: "saved", template } : null;
    };
    const out: Group[] = [];
    for (const choice of list) {
      const { start } = choice;
      const document =
        start.kind === "document" ? documents.find((t) => t.id === start.templateId) : undefined;
      if (out[out.length - 1]?.title !== choice.group) out.push({ title: choice.group, rows: [] });
      out[out.length - 1].rows.push({
        key: choice.key,
        name: choice.name,
        description: document?.description ?? null,
        onPress: () => {
          if (document) return setChosen(document);
          const built = startFor(choice);
          if (built) onPickBuilt?.(built);
        },
      });
    }
    return out;
  }, [kind, templates.data, saved.data, withPhotos, onPickBuilt]);
  const fields = useMemo(() => preview.data?.fields ?? [], [preview.data]);
  const toType = useMemo(() => unresolvedFields(fields), [fields]);
  const editability = useMemo(
    () => (preview.data && !preview.data.isPdf ? templateEditability(preview.data.html) : null),
    [preview.data],
  );

  const reset = useCallback(() => {
    setChosen(null);
    setTitle("");
    setValues({});
    setSeededFor(null);
    setFailure(null);
  }, []);

  const close = useCallback(() => {
    reset();
    onClose();
  }, [onClose, reset]);

  const create = useMutation({
    mutationFn: () =>
      createPageFromTemplate({
        projectId,
        templateId: chosen!.id,
        folderId,
        title: title.trim(),
        values,
      }),
    onSuccess: (page) => {
      reset();
      onCreated(page);
    },
    onError: (e: unknown) =>
      setFailure(e instanceof Error ? e.message : "That document could not be created."),
  });

  const blocker = createBlocker(title);

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={
        chosen ? chosen.name : kind === "report" ? "Report templates" : "Start from a template"
      }
    >
      {!chosen ? (
        templates.isLoading ? (
          <SkeletonList rows={5} />
        ) : templates.error ? (
          <ErrorState
            title="Could not load the templates"
            message={templates.error instanceof Error ? templates.error.message : undefined}
            onRetry={() => void templates.refetch()}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={LayoutTemplate}
            title="No templates yet"
            body="Templates are written on the web. Once your team saves one it appears here, ready to use on site."
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {groups.map((group) => (
              <View key={group.title}>
                <SectionHeader title={group.title} count={group.rows.length} />
                <ListGroup>
                  {group.rows.map((row, index) => (
                    <View key={row.key}>
                      {index > 0 ? <RowDivider /> : null}
                      <ListRow
                        icon={LayoutTemplate}
                        title={row.name}
                        subtitle={row.description ?? undefined}
                        onPress={row.onPress}
                      />
                    </View>
                  ))}
                </ListGroup>
              </View>
            ))}
          </View>
        )
      ) : preview.isLoading ? (
        <SkeletonList rows={4} />
      ) : preview.error ? (
        <ErrorState
          title="Could not read that template"
          message={preview.error instanceof Error ? preview.error.message : undefined}
          onRetry={() => void preview.refetch()}
        />
      ) : (
        <View style={{ gap: spacing.md }}>
          <Field label="Name" value={title} onChangeText={setTitle} returnKeyType="done" />

          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
            <Text variant="caption" tone="muted">
              {preview.data?.isPdf
                ? "Your own PDF, with its boxes in place."
                : fieldSummary(fields)}
            </Text>
            {chosen.isExample ? <Badge label="Sample" variant="soft" /> : null}
          </View>

          {/*
            Only the tokens nothing could fill. Showing a resolved one as an
            empty box invites somebody to retype the site address that was
            already correct.
          */}
          {toType.map((field) => (
            <Field
              key={field.token}
              label={field.label}
              value={values[field.token] ?? ""}
              onChangeText={(next) => setValues((v) => ({ ...v, [field.token]: next }))}
            />
          ))}

          {editability && !editability.editable ? (
            <Card>
              <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" }}>
                <Icon icon={TriangleAlert} size="md" tone="safety" />
                <Text variant="body" tone="muted" style={{ flex: 1 }}>
                  {editability.because}
                </Text>
              </View>
            </Card>
          ) : null}

          {failure ? (
            <Text variant="caption" tone="destructive">
              {failure}
            </Text>
          ) : null}

          <Button
            label={
              create.isPending
                ? "Creating"
                : kind === "report"
                  ? "Create the report"
                  : "Create the document"
            }
            /*
             * The only guard against a double tap. `createPageFromTemplate` is
             * registered with plain `authed(...)` and no `{ idempotent: true }`,
             * so the server does not dedupe it: a second press would file a
             * second certificate.
             */
            disabled={create.isPending || Boolean(blocker)}
            fullWidth
            onPress={() => create.mutate()}
          />
          {blocker ? (
            <Text variant="caption" tone="muted">
              {blocker}
            </Text>
          ) : null}

          <Button label="Choose a different template" variant="ghost" onPress={reset} />
        </View>
      )}
    </Sheet>
  );
}
