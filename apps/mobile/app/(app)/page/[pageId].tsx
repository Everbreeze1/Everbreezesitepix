import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readableErrorMessage } from "@everlumen/shared";
import { TextInput, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { exportPagePdf, getPage, savePage, setPageShare } from "@/api/pages";
import { isShareLive, openShareSheet, publicUrl } from "@/api/sharing";
import { serialiseBlocks } from "@/api/doc-blocks";
import { docHtml, opensToRead, parseDoc, type DocBlock } from "@/api/rich-doc";
import { withMenu } from "@/components/AppMenu";
import { DocReader } from "@/components/DocReader";
import { PdfDocument } from "@/components/pdf/PdfDocument";
import {
  SendForSignatureSheet,
  SigningStatus,
  usePageSigning,
} from "@/components/SendForSignature";
import {
  FormattedTextEditor,
  type FormattedTextEditorHandle,
} from "@/components/FormattedTextEditor";
import { FormattingDock } from "@/components/FormattingDock";
import { keepNewReport } from "@/lib/new-reports";
import { useSaveOrDiscard } from "@/lib/use-save-or-discard";
import { spacing, typography, useTheme } from "@/theme";
import { FileText, Library, Link2, PenLine, TriangleAlert } from "@/ui/icons";
import {
  Badge,
  Button,
  ButtonRow,
  ErrorState,
  Screen,
  SectionHeader,
  SkeletonList,
  SnippetSheet,
  Text,
} from "@/ui";

/**
 * One project page.
 *
 * The body is edited in place with `FormattedTextEditor`, in the web's own
 * storage format: the HTML its TipTap editor writes. Headings, lists, bold,
 * italic and links are edited here; tables, photos, checklists and anything
 * else the phone cannot draw are locked blocks that are written back exactly as
 * they were (see `rich-doc.ts`). So a page made from a rich template is
 * editable on the phone, and saving it cannot lose the parts that are not.
 *
 * It opens as a page to write on: the title, then the words, with the one
 * formatting bar on top of the keyboard. It saves by itself a moment after the
 * typing stops. The Save button in the header does the same at once and says
 * "Saved", so there is something to press before moving on (Aj, 2026-12-31).
 *
 * Saving always sends `expectedUpdatedAt`, and takes the new one from the
 * answer for the next save. Without it two people editing one page means the
 * second save silently overwrites the first.
 */
/** How long the typing has to stop for before the page saves itself. */
const AUTOSAVE_MS = 1500;

const IS_CONFLICT = /conflict|modified|stale|updated|changed by someone/i;
const CONFLICT =
  "Somebody else changed this page while you had it open. Load their version, then make your change again.";

export default function PageScreen() {
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  const query = useQuery({
    queryKey: ["project-page", pageId],
    queryFn: () => getPage(pageId!),
    enabled: Boolean(pageId),
  });
  const page = query.data ?? null;

  if (query.isLoading) {
    return (
      <>
        <Stack.Screen options={{ title: "Document" }} />
        <SkeletonList rows={6} />
      </>
    );
  }

  // Only with nothing to show. A refresh that fails in the background must not
  // take away a page somebody is in the middle of writing.
  if (!page) {
    return (
      <>
        <Stack.Screen options={{ title: "Document" }} />
        <ErrorState
          title="Could not load this page"
          message={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </>
    );
  }

  // Somebody's own PDF has boxes to place rather than words to write.
  if (page.pdf) return <PdfDocument key={page.id} page={{ ...page, pdf: page.pdf }} />;
  return <WrittenPage />;
}

function WrittenPage() {
  const theme = useTheme();
  const editor = useRef<FormattedTextEditorHandle>(null);
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<DocBlock[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  /** Pulled down to reload. Not `isRefetching`, which is also true after every save. */
  const [reloading, setReloading] = useState(false);
  /** A daily log or a report opens to be read; Edit switches it to the editor. */
  const [editing, setEditing] = useState(false);
  /** Save was pressed, and nothing has been typed since. */
  const [askedToSave, setAskedToSave] = useState(false);
  /** The HTML last loaded or saved: a save is only sent when the body differs. */
  const savedHtml = useRef("");
  /** The title last loaded or saved. */
  const savedTitle = useRef("");
  /** The `updated_at` the next save must match. */
  const version = useRef<string | null>(null);
  /** How it was when opened, or last saved by hand: where Discard goes back to. */
  const opened = useRef({ title: "", phoneHtml: "", html: "" });
  /** The save on its way, so putting the page back can wait for it. */
  const inFlight = useRef<Promise<unknown>>(Promise.resolve());
  /** A save was asked for while one was in flight: run it once that lands. */
  const again = useRef(false);

  const queryKey = useMemo(() => ["project-page", pageId], [pageId]);

  const query = useQuery({
    queryKey,
    queryFn: () => getPage(pageId!),
    enabled: Boolean(pageId),
  });
  const page = query.data ?? null;

  /*
   * Seed once. Re-seeding on a background refetch would throw away whatever is
   * half-typed, which on a phone happens every time the app returns to the
   * foreground.
   */
  useEffect(() => {
    if (loaded || !page) return;
    const parsed = parseDoc(page.content_html);
    setTitle(page.title);
    setBlocks(parsed);
    // Compared in the phone's own serialisation, so opening a page and leaving
    // it untouched never writes it back.
    savedHtml.current = docHtml(parsed);
    savedTitle.current = page.title;
    // Pulling to refresh brings back our own saves: that is not a new start.
    if (page.updated_at !== version.current)
      opened.current = {
        title: page.title,
        phoneHtml: savedHtml.current,
        html: page.content_html ?? "",
      };
    version.current = page.updated_at;
    setLoaded(true);
  }, [page, loaded]);

  const write = (args: { title?: string; contentHtml?: string }) => {
    const sent = savePage({
      pageId: pageId!,
      // A rejection means somebody else has changed the page since, which is
      // information rather than an error.
      expectedUpdatedAt: version.current ?? page!.updated_at,
      ...args,
    }).then((result) => {
      if (result.updatedAt) version.current = result.updatedAt;
      if (args.contentHtml !== undefined) savedHtml.current = args.contentHtml;
      if (args.title !== undefined) savedTitle.current = args.title;
    });
    inFlight.current = sent.catch(() => {});
    return sent;
  };

  const save = useMutation({
    mutationFn: write,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
      setFailure(null);
      if (again.current) {
        again.current = false;
        // After this render, so it reads the latest text and the new version.
        setTimeout(() => commitRef.current(), 0);
      }
    },
    onError: (error: unknown) => {
      setAskedToSave(false);
      const message = error instanceof Error ? error.message : "That did not save.";
      setFailure(IS_CONFLICT.test(message) ? CONFLICT : message);
    },
  });

  const discarded = useRef(false);
  const { signing, locked, maySend } = usePageSigning(pageId);
  const [sendOpen, setSendOpen] = useState(false);

  /**
   * Write back whatever differs from what was last saved, title and body in one
   * call. One at a time: two saves in flight would each carry the same version
   * token, and the second would be refused as somebody else's change.
   */
  const unsaved = useCallback(() => {
    const args: { title?: string; contentHtml?: string } = {};
    const html = docHtml(blocks);
    if (html !== savedHtml.current) args.contentHtml = html;
    const trimmed = title.trim();
    if (trimmed && trimmed !== savedTitle.current) args.title = trimmed;
    return args.title === undefined && args.contentHtml === undefined ? null : args;
  }, [blocks, title]);
  const commit = useCallback(() => {
    if (!loaded || discarded.current || locked) return;
    if (save.isPending) {
      again.current = true;
      return;
    }
    const args = unsaved();
    if (args) save.mutate(args);
  }, [loaded, locked, save, unsaved]);

  // Leaving the screen saves, so a change made only with the toolbar (which
  // never blurs a field) is not lost to the back button.
  const commitRef = useRef<() => void>(() => {});
  commitRef.current = commit;
  useFocusEffect(
    useCallback(
      () => () => {
        commitRef.current();
      },
      [],
    ),
  );

  const now = loaded ? { title: title.trim() || savedTitle.current, html: docHtml(blocks) } : null;
  useSaveOrDiscard({
    kind: "page",
    id: pageId,
    changed:
      !locked &&
      now !== null &&
      (now.title !== opened.current.title || now.html !== opened.current.phoneHtml),
    revert: async () => {
      discarded.current = true;
      try {
        await inFlight.current;
        const was = opened.current;
        // Nothing typed had been written yet: the stored page is still as it was.
        if (savedHtml.current === was.phoneHtml && savedTitle.current === was.title) return;
        await savePage({
          pageId: pageId!,
          expectedUpdatedAt: version.current ?? page!.updated_at,
          title: was.title,
          contentHtml: was.html,
        });
      } catch (error) {
        // Somebody else's version is the one stored, and it stays.
        if (error instanceof Error && IS_CONFLICT.test(error.message)) return;
        discarded.current = false;
        throw error;
      }
    },
    onDiscarded: () => {
      discarded.current = true;
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  /** Saved by hand: what is there now is what Discard goes back to. */
  const keepNow = () => {
    if (pageId) keepNewReport(pageId);
    const html = docHtml(blocks);
    opened.current = { title: title.trim() || savedTitle.current, phoneHtml: html, html };
  };

  const dirty =
    loaded &&
    (docHtml(blocks) !== savedHtml.current ||
      (title.trim() !== "" && title.trim() !== savedTitle.current));

  // The button goes back to "Save" as soon as there is something new to save.
  useEffect(() => setAskedToSave(false), [blocks, title]);

  /** Only ever "Saved" once the write has landed, never while it is on its way. */
  const savedByHand = askedToSave && !dirty && !save.isPending;

  // Saves on its own once the typing pauses. A failed save waits for the next
  // change, or for Try again, rather than repeating itself.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => commitRef.current(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [blocks, title, dirty]);

  /**
   * Load the page again and start from it. The new copy is waited for: seeding
   * straight away would put back the one already on the phone.
   */
  const reload = async () => {
    setReloading(true);
    try {
      const result = await query.refetch();
      if (result.isSuccess) {
        setFailure(null);
        setLoaded(false);
      }
    } finally {
      setReloading(false);
    }
  };

  // Sent, signed, declined or cancelled: what is stored has changed with it.
  const status = signing?.status ?? null;
  const shownStatus = useRef(status);
  useEffect(() => {
    if (shownStatus.current === status) return;
    shownStatus.current = status;
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  /** What goes out is the stored copy, so everything typed has to be in it first. */
  const openSend = async () => {
    await inFlight.current;
    try {
      const args = unsaved();
      if (args) await write(args);
      setFailure(null);
      setSendOpen(true);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "That did not save.");
    }
  };

  const lockedParts = useMemo(() => blocks.some((b) => b.kind === "raw"), [blocks]);

  /** A snippet goes in at the end as its HTML; anything uneditable stays locked. */
  const insertSnippetHtml = useCallback((html: string) => {
    setBlocks((cur) => [...cur, ...parseDoc(html)]);
  }, []);

  /**
   * Turn this document's public link on or off.
   *
   * The token is minted once and kept, so switching sharing back on restores the
   * SAME URL rather than invalidating one already sent to a client. That is why
   * this toggles rather than mints, and why turning it off says the link stops
   * working rather than that it has been deleted.
   */
  const exportPdf = useMutation({
    mutationFn: async () => {
      const page = query.data;
      if (!page) throw new Error("The document is still loading");
      return exportPagePdf({ pageId: page.id, projectId: page.project_id });
    },
    onSuccess: async (result) => {
      // The export files itself into this project's Documents, so the tree has
      // to be refetched or the new file is not there until the person leaves
      // the project and comes back.
      const project = query.data?.project_id;
      if (project) await queryClient.invalidateQueries({ queryKey: ["document-tree", project] });
      await WebBrowser.openBrowserAsync(result.url);
    },
  });

  const share = useMutation({
    mutationFn: (enable: boolean) => setPageShare(pageId!, enable),
    onSuccess: async (token, enable) => {
      void queryClient.invalidateQueries({ queryKey });
      setFailure(null);
      if (!enable) return;
      keepNow();
      const url = publicUrl("pages", token);
      if (!url) {
        setFailure("Sharing is not set up for this workspace, so there is no link to send.");
        return;
      }
      await openShareSheet(url, title || "Document");
    },
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Could not change the link."),
  });

  // The screen below only shows this with a document loaded.
  if (!page) return null;

  const isLog = page.source_template === "daily_log";
  /*
   * A daily log writes itself, and a generated report is mostly its photos, so
   * both are opened to be read far more often than to be changed. Any other
   * page still opens in the editor.
   */
  const readsFirst = opensToRead(page.source_template, page.content_html);
  const exportAndShare = (
    <ExportAndShare
      page={page}
      title={title || "Document"}
      exporting={exportPdf.isPending}
      exportError={exportPdf.error}
      sharing={share.isPending}
      onExport={() => exportPdf.mutate()}
      onShare={(enable) => share.mutate(enable)}
    />
  );

  if (locked || (readsFirst && !editing)) {
    return (
      <>
        <Stack.Screen
          options={{
            title: isLog ? "Daily log" : readsFirst ? "Report" : "Document",
            headerRight: withMenu(() =>
              locked ? null : (
                <Button label="Edit" variant="ghost" size="sm" onPress={() => setEditing(true)} />
              ),
            ),
          }}
        />
        <Screen
          scroll
          padded={false}
          refreshing={reloading}
          onRefresh={() => void reload()}
          bottomInset={spacing.xxl}
        >
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Text variant="title">{title || page.title}</Text>
            {failure ? (
              <Badge label={failure} tone="danger" variant="soft" icon={TriangleAlert} />
            ) : null}
            <SigningStatus pageId={page.id} signing={signing} maySend={maySend} />
            <DocReader blocks={blocks} projectId={page.project_id} />
          </View>
          {isLog ? null : exportAndShare}
        </Screen>
      </>
    );
  }

  return (
    <>
      {/*
        "Document", not the record's own name: it is already in the title
        below, the nav bar truncates it to a prefix that identifies nothing, and
        reading the live field state renamed the screen on every keystroke.
      */}
      <Stack.Screen
        options={{
          title: isLog ? "Edit log" : readsFirst ? "Edit report" : "Document",
          ...(readsFirst
            ? {
                headerRight: () => (
                  <Button
                    label="Save"
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      keepNow();
                      commit();
                      setEditing(false);
                    }}
                  />
                ),
              }
            : {
                headerRight: withMenu(() => (
                  <Button
                    label={savedByHand ? "Saved" : askedToSave ? "Saving" : "Save"}
                    variant="ghost"
                    size="sm"
                    disabled={askedToSave && !savedByHand}
                    onPress={() => {
                      setAskedToSave(true);
                      keepNow();
                      commit();
                    }}
                  />
                )),
              }),
        }}
      />

      <FormattingDock>
        <Screen
          scroll
          padded={false}
          refreshing={reloading}
          onRefresh={() => void reload()}
          bottomInset={spacing.xxl}
        >
          <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm }}>
            <TextInput
              accessibilityLabel="Title"
              value={title}
              onChangeText={setTitle}
              onBlur={commit}
              placeholder="Title"
              placeholderTextColor={theme.colors.mutedForeground}
              returnKeyType="next"
              // Return moves down into the page without the keyboard closing.
              submitBehavior="submit"
              onSubmitEditing={() => editor.current?.focusStart()}
              style={[
                typography.title,
                // A fixed line height clips a single-line field on iOS.
                {
                  lineHeight: undefined,
                  color: theme.colors.foreground,
                  paddingVertical: spacing.xs,
                },
              ]}
            />
            <SigningStatus pageId={page.id} signing={signing} maySend={maySend} />
            {failure ? (
              <>
                {/* In full: a badge is one line, and the end is the part that says what to do. */}
                <Text variant="caption" tone="destructive">
                  {failure}
                </Text>
                <ButtonRow>
                  {failure === CONFLICT ? (
                    <Button
                      label="Load their version"
                      variant="secondary"
                      size="sm"
                      disabled={reloading}
                      onPress={() => void reload()}
                    />
                  ) : (
                    <Button
                      label="Try again"
                      variant="secondary"
                      size="sm"
                      disabled={save.isPending || !dirty}
                      onPress={commit}
                    />
                  )}
                </ButtonRow>
              </>
            ) : (
              <Text variant="caption" tone="muted">
                {save.isPending || dirty ? "Saving" : "Saved"}
              </Text>
            )}
            {lockedParts ? (
              // Said once, above the document, as well as on each locked card.
              <Text variant="caption" tone="muted">
                Tap a box in a table to fill it in, by typing or with the mic. Photos, checklists
                and other parts made on the web are kept exactly as they are.
              </Text>
            ) : null}

            <FormattedTextEditor
              ref={editor}
              blocks={blocks}
              onChange={setBlocks}
              onCommit={commit}
              placeholder="Start writing"
              writingSpace={240}
            />

            <ButtonRow>
              {maySend && !isLog ? (
                <Button
                  label="Send for signature"
                  icon={PenLine}
                  variant="secondary"
                  size="sm"
                  onPress={() => void openSend()}
                />
              ) : null}
              <Button
                label="Snippets"
                icon={Library}
                variant="secondary"
                size="sm"
                onPress={() => setSnippetsOpen(true)}
              />
            </ButtonRow>
          </View>

          {exportAndShare}
        </Screen>
      </FormattingDock>

      <SendForSignatureSheet
        visible={sendOpen}
        onClose={() => setSendOpen(false)}
        pageId={page.id}
        html={docHtml(blocks)}
        nowhereToSign="This document has nowhere to sign yet. Start from a template with a signature, or add one from Form field on the website."
        onSent={keepNow}
      />
      <SnippetSheet
        visible={snippetsOpen}
        onClose={() => setSnippetsOpen(false)}
        insertsFormatted
        onInsertBlocks={(inserted) => insertSnippetHtml(serialiseBlocks(inserted))}
        onInsertHtml={insertSnippetHtml}
        // The whole body, in the web's format, so a standing note written here
        // can be saved for next time.
        saveableHtml={docHtml(blocks) || undefined}
      />
    </>
  );
}

/**
 * Export and share, under the editor and under a report opened to be read.
 */
function ExportAndShare({
  page,
  title,
  exporting,
  exportError,
  sharing,
  onExport,
  onShare,
}: {
  page: { share_token: string | null; revoked_at: string | null };
  title: string;
  exporting: boolean;
  exportError: unknown;
  sharing: boolean;
  onExport: () => void;
  onShare: (enable: boolean) => void;
}) {
  return (
    <>
      {/*
          Export and sharing are about the document as it stands. A live link is
          stated plainly: the page is on the open internet with no login in front
          of it.
        */}
      <SectionHeader title="Export" />
      <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
        <Button
          label={exporting ? "Building the PDF" : "Export as PDF"}
          icon={FileText}
          variant="secondary"
          fullWidth
          disabled={exporting}
          onPress={() => onExport()}
        />
        <Text variant="caption" tone="muted">
          {/*
              Includes the locked parts the phone cannot edit, which is the
              point: the document a technician hands somebody on site is the
              whole of it.
            */}
          Saved into this job's Documents, then opened. A phone has no downloads folder, so filing
          it is what makes it findable later.
        </Text>
        {exportError ? (
          <Text variant="caption" tone="destructive">
            {exportError instanceof Error
              ? readableErrorMessage(exportError, "Could not export this page as a PDF.")
              : "Could not export this document."}
          </Text>
        ) : null}
      </View>

      <SectionHeader title="Share" />
      <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
        {isShareLive(page.share_token, page.revoked_at) ? (
          <>
            <Badge label="Link is live" tone="warning" icon={Link2} variant="soft" />
            <Text variant="caption" tone="muted">
              Anyone holding the link can read this document without signing in.
            </Text>
            <ButtonRow>
              <Button
                label="Send the link"
                icon={Link2}
                variant="secondary"
                size="sm"
                onPress={() => {
                  const url = publicUrl("pages", page.share_token);
                  if (url) void openShareSheet(url, title);
                }}
              />
              <Button
                label="Stop sharing"
                variant="secondary"
                size="sm"
                disabled={sharing}
                onPress={() => onShare(false)}
              />
            </ButtonRow>
          </>
        ) : (
          <>
            <Text variant="caption" tone="muted">
              {/*
                  Said before the tap. The same token comes back if sharing is
                  turned on again later, which is why stopping is safe but is
                  not the same as never having shared.
                */}
              Creating a link puts this document on the open internet for anyone holding it.
            </Text>
            <Button
              label={sharing ? "Creating" : "Share a link"}
              icon={Link2}
              variant="secondary"
              fullWidth
              disabled={sharing}
              onPress={() => onShare(true)}
            />
          </>
        )}
      </View>
    </>
  );
}
