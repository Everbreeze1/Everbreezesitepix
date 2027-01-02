import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, TextInput, View } from "react-native";
import { Stack, useFocusEffect } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  MAX_PDF_BOXES,
  newPdfBox,
  PDF_BOX_NAMES,
  pdfBoxesHtml,
  pdfPeople,
  pdfPersonColor,
  readPdfBoxes,
  type PdfBox,
} from "@everlumen/shared";
import {
  listDocumentTemplates,
  savePage,
  savePageAsTemplate,
  setPageShare,
  type PageDetail,
  type PdfPages,
} from "@/api/pages";
import { sharePdf } from "@/api/pdf-files";
import { isShareLive, openShareSheet, publicUrl } from "@/api/sharing";
import { renderPdf } from "@/api/signing";
import { withMenu } from "@/components/AppMenu";
import {
  SendForSignatureSheet,
  SigningStatus,
  usePageSigning,
} from "@/components/SendForSignature";
import { keepNewReport } from "@/lib/new-reports";
import { useMyPermissions } from "@/lib/use-access";
import { useSaveOrDiscard } from "@/lib/use-save-or-discard";
import { radius, spacing, typography, useLayout, useTheme } from "@/theme";
import {
  Calendar,
  FileText,
  LayoutTemplate,
  Link2,
  PenLine,
  Plus,
  Signature,
  SquareCheckBig,
  Type,
  ZoomIn,
  ZoomOut,
} from "@/ui/icons";
import {
  ActionSheet,
  Button,
  Field,
  Icon,
  IconButton,
  KebabButton,
  Sheet,
  Text,
  type LucideIcon,
} from "@/ui";
import { BoxDetailsSheet } from "./BoxDetailsSheet";
import { PAGE_GAP, PdfPagesView, type PlacedBox } from "./PdfPagesView";

type Kind = PdfBox["kind"];
const TOOLS: { kind: Kind; icon: LucideIcon }[] = [
  { kind: "signature", icon: Signature },
  { kind: "initials", icon: PenLine },
  { kind: "check", icon: SquareCheckBig },
  { kind: "date", icon: Calendar },
  { kind: "text", icon: Type },
];

/** How long the boxes have to be left alone before they save themselves. */
const AUTOSAVE_MS = 1000;
const CONFLICT =
  "Somebody else changed this document while you had it open. Go back and open it again to see their version.";
const isConflict = (error: unknown) =>
  error instanceof Error &&
  /conflict|modified|stale|updated|changed by someone/i.test(error.message);

/** iOS opens nothing over a sheet that is still sliding away. */
const afterSheet = (run: () => void) => () => void setTimeout(run, 350);

let nextId = 1;
const placed = (page: PdfDetail): PlacedBox[] =>
  readPdfBoxes(page.content_html ?? "", page.pdf.pages).map((box) => ({ ...box, id: nextId++ }));

export type PdfDetail = PageDetail & { pdf: PdfPages };
type Content = { title: string; html: string };

/**
 * Somebody's own PDF, with boxes put on top for people to fill in and sign. The
 * PDF is never changed: only its name and its boxes are saved.
 *
 * Tap a tool and its box lands in the middle of what is on screen, already
 * picked, to be dragged into place. Web's PdfPageEditor.
 */
export function PdfDocument({ page }: { page: PdfDetail }) {
  const theme = useTheme();
  const layout = useLayout();
  const queryClient = useQueryClient();
  const { can } = useMyPermissions();
  const { signing, known, locked, maySend } = usePageSigning(page.id);
  const { pages, invoice } = page.pdf;
  // Invoices are kept and shared, not signed.
  const boxable = known && !locked && !invoice;

  const [title, setTitle] = useState(page.title);
  const [boxes, setBoxes] = useState<PlacedBox[]>(() => placed(page));
  const [added, setAdded] = useState<string[]>([]);
  const [who, setWho] = useState("Customer");
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [open, setOpen] = useState<"box" | "send" | "menu" | "person" | "template" | null>(null);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedByHand, setSavedByHand] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const people = useMemo(() => pdfPeople(boxes, added), [boxes, added]);
  const html = useMemo(() => pdfBoxesHtml(boxes), [boxes]);
  const box = boxes.find((b) => b.id === selected) ?? null;

  // ---------------------------------------------------------------- saving

  const name = title.trim();
  const latest = useRef<Content>({ title, html });
  latest.current = { title: name, html };
  /** How it was when opened, or last saved by hand: where Discard goes back to. */
  const opened = useRef<Content>({ title: page.title, html });
  const stored = useRef<Content>({ title: page.title, html });
  const version = useRef(page.updated_at);
  const discarded = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const differs = (from: Content) =>
    latest.current.html !== from.html ||
    (latest.current.title !== "" && latest.current.title !== from.title);

  const write = async (next: Content) => {
    const result = await savePage({
      pageId: page.id,
      expectedUpdatedAt: version.current,
      title: next.title,
      contentHtml: next.html,
    });
    if (result.updatedAt) version.current = result.updatedAt;
    stored.current = next;
    queryClient.setQueryData<PageDetail>(["project-page", page.id], (old) =>
      old
        ? { ...old, title: next.title, content_html: next.html, updated_at: version.current }
        : old,
    );
  };

  /** Write what is on screen, after anything already on its way. True once it is stored. */
  const flush = (): Promise<boolean> => {
    const run = chain.current.then(async () => {
      if (discarded.current) return false;
      if (!differs(stored.current)) return true;
      setSaving(true);
      try {
        await write({
          title: latest.current.title || stored.current.title,
          html: latest.current.html,
        });
        setFailure(null);
        return true;
      } catch (error) {
        setFailure(
          isConflict(error)
            ? CONFLICT
            : error instanceof Error
              ? error.message
              : "That did not save.",
        );
        return false;
      } finally {
        setSaving(false);
      }
    });
    chain.current = run;
    return run;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  useEffect(() => {
    setSavedByHand(false);
    if (locked || !differs(stored.current)) return;
    const timer = setTimeout(() => void flushRef.current(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [name, html, locked]);

  // Leaving before the pause is up still saves.
  useFocusEffect(
    useCallback(
      () => () => {
        if (!lockedRef.current) void flushRef.current();
      },
      [],
    ),
  );

  /*
   * A newer copy than the one here, with nothing unsaved over it: the phone
   * opened on the copy it had kept, or sending filled in and locked the boxes.
   */
  useEffect(() => {
    if (Date.parse(page.updated_at) <= Date.parse(version.current)) return;
    if (!lockedRef.current && differs(stored.current)) return;
    const fresh = placed(page);
    const now = { title: page.title, html: pdfBoxesHtml(fresh) };
    version.current = page.updated_at;
    stored.current = now;
    opened.current = now;
    setTitle(page.title);
    setBoxes(fresh);
    setSelected(null);
  }, [page]);

  // Somebody signed, declined or cancelled: what is stored has changed with it.
  const status = signing?.status ?? null;
  const shownStatus = useRef(status);
  useEffect(() => {
    if (shownStatus.current === status) return;
    shownStatus.current = status;
    setSelected(null);
    void queryClient.invalidateQueries({ queryKey: ["project-page", page.id] });
  }, [status, page.id, queryClient]);

  useSaveOrDiscard({
    kind: "page",
    id: page.id,
    changed: !locked && differs(opened.current),
    revert: async () => {
      discarded.current = true;
      try {
        await chain.current;
        const was = opened.current;
        if (stored.current.html !== was.html || stored.current.title !== was.title) {
          await write(was);
        }
      } catch (error) {
        // Somebody else's version is the one stored, and it stays.
        if (isConflict(error)) return;
        discarded.current = false;
        throw error;
      }
    },
    onDiscarded: () => {
      discarded.current = true;
      void queryClient.invalidateQueries({ queryKey: ["project-page", page.id] });
    },
  });

  /** Kept on purpose: what is there now is what Discard goes back to. */
  const keepNow = () => {
    keepNewReport(page.id);
    opened.current = {
      title: latest.current.title || stored.current.title,
      html: latest.current.html,
    };
  };

  const save = async () => {
    if (!(await flush())) return;
    keepNow();
    setSavedByHand(true);
  };

  // ---------------------------------------------------------------- boxes

  const wide = layout.rail;
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const fit = Math.max(0, Math.min(stage.width - spacing.lg * 2, 900));
  const pageWidth = zoomed ? fit * 2 : fit;
  const scroll = useRef({ x: 0, y: 0 });
  /** Where the first page starts in what scrolls: the signing card sits above it. */
  const pagesTop = useRef(0);

  const put = (kind: Kind) => {
    if (boxes.length >= MAX_PDF_BOXES) {
      setFailure(`A PDF can hold ${MAX_PDF_BOXES} boxes.`);
      return;
    }
    // The middle of what is on screen, on whichever page is there.
    let y = scroll.current.y + stage.height / 2 - pagesTop.current;
    let n = 0;
    const tall = (i: number) => (pageWidth * pages[i].height) / pages[i].width;
    while (n < pages.length - 1 && y > tall(n) + PAGE_GAP / 2) y -= tall(n++) + PAGE_GAP;
    const at = {
      x: zoomed ? (scroll.current.x + stage.width / 2 - spacing.lg) / pageWidth : 0.5,
      y: y / tall(n),
    };
    let next = newPdfBox(kind, who, n, at, pages[n]);
    // Two taps make two boxes, not one box hiding another.
    const taken = (b: PdfBox) =>
      boxes.some(
        (o) =>
          o.page === n && o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y + b.h && b.y < o.y + o.h,
      );
    for (let tries = 0; taken(next) && tries < 20; tries++) {
      at.y = at.y + next.h * 1.2 < 1 ? at.y + next.h * 1.2 : next.h;
      next = newPdfBox(kind, who, n, at, pages[n]);
    }
    const id = nextId++;
    setBoxes((all) => [...all, { ...next, id }]);
    setSelected(id);
  };

  const change = (id: number, patch: Partial<PdfBox>) =>
    setBoxes((all) => all.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const remove = (id: number) => {
    setBoxes((all) => all.filter((b) => b.id !== id));
    setSelected(null);
    setOpen(null);
  };

  const addPerson = () => {
    const person = typed.trim().slice(0, 40);
    if (!person) return;
    const known = people.find((p) => p.toLowerCase() === person.toLowerCase());
    if (!known) setAdded((all) => [...all, person]);
    setWho(known ?? person);
    setOpen(null);
  };

  // ---------------------------------------------------------------- actions

  const act = useMutation({
    mutationFn: async (work: () => Promise<string | null>) => {
      setNotice(null);
      if (!locked && !(await flush())) return null;
      return work();
    },
    onSuccess: setNotice,
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "That did not work."),
  });

  const live = isShareLive(page.share_token, page.revoked_at);
  const share = () =>
    act.mutate(async () => {
      const token = live ? page.share_token : await setPageShare(page.id, true);
      const url = publicUrl("pages", token);
      if (!url) throw new Error("Sharing is not set up for this workspace.");
      keepNow();
      void queryClient.invalidateQueries({ queryKey: ["project-page", page.id] });
      await openShareSheet(url, name || "Document");
      return null;
    });

  const saveTemplate = (replace: boolean) =>
    act.mutate(async () => {
      const wanted = typed.trim();
      setOpen(null);
      await savePageAsTemplate(page.id, wanted, replace);
      void queryClient.invalidateQueries({ queryKey: ["document-templates"] });
      return `Saved "${wanted}" to your company templates.`;
    });

  const askTemplate = useMutation({
    mutationFn: async () => {
      const wanted = typed.trim().toLowerCase();
      return (await listDocumentTemplates()).find(
        (t) => !t.isExample && t.name.trim().toLowerCase() === wanted,
      );
    },
    onSuccess: (same) => {
      if (!same) return saveTemplate(false);
      Alert.alert(
        `Replace "${same.name}"?`,
        "You already have a company template with this name. Documents already made from it don't change.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Replace it", onPress: () => saveTemplate(true) },
        ],
      );
    },
    onError: () => saveTemplate(false),
  });

  const sendable = boxable && maySend;
  const line =
    failure ?? notice ?? (locked ? null : saving || differs(stored.current) ? "Saving" : "Saved");

  const tray = boxable ? (
    <View
      style={{
        padding: spacing.md,
        gap: spacing.md,
        backgroundColor: theme.colors.card,
        borderColor: theme.colors.border,
        ...(wide
          ? { width: 240, paddingRight: spacing.md + layout.safeSide }
          : { borderTopWidth: 1, paddingBottom: spacing.lg }),
      }}
    >
      {box ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <Text variant="caption" numberOfLines={2} style={{ flex: 1 }}>
            {`${box.who}: ${box.label.toLowerCase()}. Drag it into place.`}
          </Text>
          <Button
            label="Edit box"
            variant="outline"
            size="sm"
            style={{ alignSelf: "center" }}
            onPress={() => setOpen("box")}
          />
        </View>
      ) : (
        <Text variant="caption" tone="muted">
          Pick who fills it in, then tap a box to put it on the page.
        </Text>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {people.map((person) => (
          <PersonChip
            key={person}
            name={person}
            color={pdfPersonColor(people, person)}
            selected={person === who}
            onPress={() => setWho(person)}
          />
        ))}
        <PersonChip
          name="Person"
          icon={Plus}
          color={theme.colors.mutedForeground}
          onPress={() => {
            setTyped("");
            setOpen("person");
          }}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: wide ? "wrap" : "nowrap", gap: spacing.sm }}>
        {TOOLS.map(({ kind, icon }) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={`Add a ${PDF_BOX_NAMES[kind].toLowerCase()} box for ${who}`}
            onPress={() => put(kind)}
            style={({ pressed }) => ({
              ...(wide ? { width: "46%" } : { flex: 1 }),
              minHeight: 68,
              alignItems: "center",
              justifyContent: "center",
              gap: spacing.xs,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: pressed ? theme.colors.secondary : theme.colors.background,
            })}
          >
            <Icon icon={icon} size="md" color={pdfPersonColor(people, who)} />
            <Text variant="caption" align="center" numberOfLines={2}>
              {PDF_BOX_NAMES[kind]}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Stack.Screen
        options={{
          title: "Document",
          headerRight: withMenu(() =>
            locked ? null : (
              <Button
                label={savedByHand ? "Saved" : "Save"}
                variant="ghost"
                size="sm"
                onPress={() => void save()}
              />
            ),
          ),
        }}
      />

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          paddingHorizontal: spacing.lg + layout.safeSide,
          paddingBottom: spacing.sm,
        }}
      >
        <View style={{ flex: 1 }}>
          <TextInput
            accessibilityLabel="Document name"
            value={title}
            editable={!locked}
            maxLength={200}
            onChangeText={setTitle}
            onBlur={() => !title.trim() && setTitle(stored.current.title)}
            returnKeyType="done"
            // Wraps, so a long name can be read in full. Return still means done.
            multiline
            scrollEnabled={false}
            submitBehavior="blurAndSubmit"
            style={[
              typography.heading,
              { lineHeight: undefined, color: theme.colors.foreground, paddingVertical: 2 },
            ]}
          />
          {line ? (
            <Text variant="caption" tone={failure ? "destructive" : "muted"}>
              {line}
            </Text>
          ) : null}
        </View>
        {sendable ? (
          <Button
            label="Send"
            size="sm"
            style={{ alignSelf: "center" }}
            onPress={() => {
              void flush().then((ok) => ok && setOpen("send"));
            }}
          />
        ) : invoice && can("share_links") ? (
          <Button
            label="Share"
            size="sm"
            style={{ alignSelf: "center" }}
            disabled={act.isPending}
            onPress={share}
          />
        ) : null}
        <KebabButton onPress={() => setOpen("menu")} surface={false} />
      </View>

      <View style={{ flex: 1, flexDirection: wide ? "row" : "column" }}>
        <View style={{ flex: 1 }} onLayout={(e) => setStage(e.nativeEvent.layout)}>
          <ScrollView
            scrollEnabled={!dragging}
            scrollEventThrottle={32}
            onScroll={(e) => {
              scroll.current.y = e.nativeEvent.contentOffset.y;
            }}
            contentContainerStyle={{ paddingVertical: spacing.md }}
            keyboardShouldPersistTaps="handled"
          >
            {signing ? (
              <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}>
                <SigningStatus pageId={page.id} signing={signing} maySend={maySend} />
              </View>
            ) : null}
            <View
              onLayout={(e) => {
                pagesTop.current = e.nativeEvent.layout.y;
              }}
            >
              <ScrollView
                horizontal
                scrollEnabled={zoomed && !dragging}
                scrollEventThrottle={32}
                onScroll={(e) => {
                  scroll.current.x = e.nativeEvent.contentOffset.x;
                }}
                contentContainerStyle={{
                  paddingHorizontal: spacing.lg,
                  minWidth: stage.width,
                  justifyContent: "center",
                }}
              >
                {fit > 0 ? (
                  <PdfPagesView
                    pages={pages}
                    boxes={boxes}
                    people={people}
                    width={pageWidth}
                    selected={selected}
                    onSelect={boxable ? setSelected : undefined}
                    onChange={change}
                    onDragging={setDragging}
                  />
                ) : null}
              </ScrollView>
            </View>
          </ScrollView>
          <View style={{ position: "absolute", right: spacing.md, bottom: spacing.md }}>
            <IconButton
              icon={zoomed ? ZoomOut : ZoomIn}
              accessibilityLabel={zoomed ? "Show the whole page" : "Show the page bigger"}
              onPress={() => {
                scroll.current.x = 0;
                setZoomed((z) => !z);
              }}
            />
          </View>
        </View>
        {tray && wide ? (
          <ScrollView
            style={{
              flexGrow: 0,
              backgroundColor: theme.colors.card,
              borderLeftWidth: 1,
              borderColor: theme.colors.border,
            }}
          >
            {tray}
          </ScrollView>
        ) : (
          tray
        )}
      </View>

      <BoxDetailsSheet
        visible={open === "box"}
        box={box}
        people={people}
        onChange={(patch) => box && change(box.id, patch)}
        onRemove={() => box && remove(box.id)}
        onClose={() => setOpen(null)}
      />
      <SendForSignatureSheet
        visible={open === "send"}
        onClose={() => setOpen(null)}
        pageId={page.id}
        html={html}
        nowhereToSign="There is nowhere to sign yet. Tap Signature to put a box on the page, then send it."
        onSent={() => {
          keepNow();
          void queryClient.invalidateQueries({ queryKey: ["project-page", page.id] });
        }}
      />
      <ActionSheet
        visible={open === "menu"}
        onClose={() => setOpen(null)}
        title={name || "Document"}
        actions={[
          {
            label: "Open or send the PDF",
            icon: FileText,
            disabled: act.isPending,
            onPress: afterSheet(() =>
              act.mutate(async () => {
                await sharePdf(await renderPdf(page.id));
                return null;
              }),
            ),
          },
          ...(can("share_links")
            ? [
                {
                  label: live ? "Send the link again" : "Share a link to read it",
                  icon: Link2,
                  disabled: act.isPending,
                  onPress: afterSheet(share),
                },
              ]
            : []),
          ...(live && can("share_links")
            ? [
                {
                  label: "Stop sharing",
                  icon: Link2,
                  disabled: act.isPending,
                  onPress: () =>
                    act.mutate(async () => {
                      await setPageShare(page.id, false);
                      void queryClient.invalidateQueries({ queryKey: ["project-page", page.id] });
                      return "The link no longer works.";
                    }),
                },
              ]
            : []),
          ...(can("manage_templates")
            ? [
                {
                  label: "Save as a template",
                  icon: LayoutTemplate,
                  disabled: act.isPending,
                  onPress: afterSheet(() => {
                    setTyped(name);
                    setOpen("template");
                  }),
                },
              ]
            : []),
        ]}
      />
      <Sheet
        visible={open === "person" || open === "template"}
        onClose={() => setOpen(null)}
        title={open === "template" ? "Save as a template" : "Add a person"}
        subtitle={
          open === "template"
            ? "Your PDF and its boxes, without this job's answers."
            : "Who else fills in or signs this? For example Property manager."
        }
        avoidKeyboard
        footer={
          open === "template" ? (
            <Button
              label="Save template"
              fullWidth
              disabled={!typed.trim() || askTemplate.isPending}
              onPress={() => askTemplate.mutate()}
            />
          ) : (
            <Button label="Add" fullWidth disabled={!typed.trim()} onPress={addPerson} />
          )
        }
      >
        <Field
          label={open === "template" ? "Template name" : "Who they are"}
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="sentences"
        />
      </Sheet>
    </View>
  );
}

function PersonChip({
  name,
  color,
  icon,
  selected = false,
  onPress,
}: {
  name: string;
  color: string;
  icon?: LucideIcon;
  selected?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={icon ? "Add a person" : name}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        height: 40,
        paddingHorizontal: spacing.md,
        borderRadius: radius.pill,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? color : theme.colors.border,
        backgroundColor: theme.colors.background,
      }}
    >
      {icon ? (
        <Icon icon={icon} size="sm" color={color} />
      ) : (
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      )}
      <Text variant="caption">{name}</Text>
    </Pressable>
  );
}
