import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Check, Clock, Download, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { CHECKED_TEXT, MAX_ANSWER_CHARS, emptySlotFor, type SigningField } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SignatureDialog } from "@/features/projects/components/SignatureDialog";
import { PdfSheet } from "@/features/projects/pdf/PdfSheet";
import { downloadBase64File } from "@/lib/download-file";
import { todayForDocument } from "@/lib/fill-field-input";
import {
  declineSigning,
  getSigning,
  getSigningPdf,
  signDocument,
  type SigningView,
} from "@/lib/project-pages.functions";

const errorText = (e: unknown) =>
  e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.";
const isDrawn = (f: SigningField) => f.kind === "signature" || f.kind === "initials";

/** The document itself. Never redrawn by React, because the answers are put into it by hand. */
const DocumentBody = memo(function DocumentBody({ html }: { html: string }) {
  return (
    <div className="tiptap prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
  );
});

function Notice({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Lock;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="container mx-auto max-w-xl px-4 py-16">
      <Card className="flex flex-col items-center gap-3 p-8 text-center">
        <Icon className="h-8 w-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">{title}</h1>
        <div className="text-sm text-muted-foreground">{children}</div>
      </Card>
    </div>
  );
}

/**
 * What the customer opens from the email: read the document, tap each marked
 * place, agree, sign. No account and nothing to install, mostly on a phone.
 */
export function SignDocumentPage({ token }: { token: string }) {
  const [view, setView] = useState<SigningView | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setView(await getSigning({ data: { token } }));
    } catch {
      setFailed(true);
    }
  }, [token]);
  useEffect(() => void load(), [load]);

  if (failed) {
    return (
      <Notice icon={Lock} title="This could not be opened">
        <p className="mb-4">Check your connection and try again.</p>
        <Button onClick={() => void load()}>Try again</Button>
      </Notice>
    );
  }
  if (!view) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  const sender = view.senderName ?? "The sender";
  switch (view.status) {
    case "not_found":
      return (
        <Notice icon={Lock} title="This link does not work">
          Ask the person who sent it for a new one.
        </Notice>
      );
    case "cancelled":
      return (
        <Notice icon={Lock} title="This request was cancelled">
          {sender} cancelled it. There is nothing for you to sign.
        </Notice>
      );
    case "declined":
      return (
        <Notice icon={Lock} title="This request is closed">
          The document was declined. Contact {sender} if that is a mistake.
        </Notice>
      );
    case "waiting":
      return (
        <Notice icon={Clock} title="It is not your turn yet">
          Someone else signs first. You will get an email when it is your turn.
        </Notice>
      );
    case "ready":
      return <SignForm token={token} view={view} onDone={load} />;
    default:
      return <SignedView token={token} view={view} />;
  }
}

function Page({ view, children }: { view: SigningView; children?: React.ReactNode }) {
  // Somebody's own PDF: its pages are the whole thing, with no margins of ours.
  if (view.isPdf) {
    return (
      <div>
        <h1 className="font-display mb-3 text-xl font-bold text-foreground">{view.title}</h1>
        {children ?? <PdfSheet html={view.contentHtml ?? ""} />}
      </div>
    );
  }
  return (
    <div className="rounded-sm border border-border bg-card p-5 shadow-sm sm:p-14">
      {view.headerHtml && (
        <div
          className="tiptap prose prose-sm mb-4 max-w-none border-b border-dashed border-border pb-3 text-muted-foreground"
          dangerouslySetInnerHTML={{ __html: view.headerHtml }}
        />
      )}
      <h1 className="font-display mb-6 text-2xl font-bold text-foreground sm:text-3xl">
        {view.title}
      </h1>
      {children ?? <DocumentBody html={view.contentHtml ?? ""} />}
      {view.footerHtml && (
        <div
          className="tiptap prose prose-sm mt-6 max-w-none border-t border-dashed border-border pt-3 text-muted-foreground"
          dangerouslySetInnerHTML={{ __html: view.footerHtml }}
        />
      )}
    </div>
  );
}

function SignedView({ token, view }: { token: string; view: SigningView }) {
  const [busy, setBusy] = useState(false);
  const done = view.status === "completed";
  async function download() {
    setBusy(true);
    try {
      const pdf = await getSigningPdf({ data: { token } });
      downloadBase64File(pdf.pdfBase64, pdf.filename);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen bg-muted/30">
      <div className="container mx-auto max-w-[850px] px-4 py-8">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-600/40 bg-emerald-600/10 p-4">
          <Check className="h-5 w-5 shrink-0 text-emerald-700" />
          <p className="min-w-0 flex-1 text-sm font-semibold">
            {done
              ? "Everyone has signed. Here is your copy."
              : "Thank you, you have signed. You will get a copy by email once everyone has."}
          </p>
          {done && (
            <Button onClick={() => void download()} disabled={busy}>
              {busy ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-1.5 h-4 w-4" />
              )}
              Download PDF
            </Button>
          )}
        </div>
        <Page view={view} />
      </div>
    </div>
  );
}

function SignForm({
  token,
  view,
  onDone,
}: {
  token: string;
  view: SigningView;
  onDone: () => Promise<void>;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [active, setActive] = useState<SigningField | null>(null);
  const [draft, setDraft] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [name, setName] = useState(view.signerName ?? "");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  const mine = (view.fields ?? []).filter(
    (f) => !f.filled && f.who.toLowerCase() === view.role?.toLowerCase(),
  );
  const toSign = mine.filter((f) => f.required && !answers[f.index]);
  const blank = mine.filter((f) => !f.required && !answers[f.index]);

  const element = useCallback(
    (f: SigningField) =>
      bodyRef.current?.querySelector<HTMLElement>(`[data-field="${f.index}"]`) ?? null,
    [],
  );

  // Mark the places that are this person's, and make them work from a keyboard.
  useEffect(() => {
    for (const f of mine) {
      const el = element(f);
      if (!el) continue;
      el.classList.add("sign-here");
      el.tabIndex = 0;
      el.setAttribute("role", f.kind === "check" ? "checkbox" : "button");
      if (f.kind === "check") el.setAttribute("aria-checked", "false");
      el.setAttribute("aria-label", f.label);
      if (f.kind === "date" || f.kind === "text") el.dataset.hint = f.label;
    }
    // The document is set once, when this opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function put(f: SigningField, value: string) {
    const el = element(f);
    if (el instanceof HTMLImageElement) el.src = value || emptySlotFor(f.label);
    else if (el) el.textContent = value;
    if (f.kind === "check") el?.setAttribute("aria-checked", String(!!value));
    setAnswers((all) => {
      const next = { ...all };
      if (value) next[f.index] = value;
      else delete next[f.index];
      return next;
    });
  }

  function openField(f: SigningField) {
    if (f.kind === "check") {
      put(f, answers[f.index] ? "" : CHECKED_TEXT);
      return;
    }
    // Most dates on a document being signed are the day it is signed.
    setDraft(answers[f.index] ?? (f.kind === "date" ? todayForDocument() : ""));
    setActive(f);
  }

  function fieldAt(target: EventTarget) {
    const el = (target as HTMLElement).closest?.("[data-field]");
    return el ? mine.find((f) => String(f.index) === el.getAttribute("data-field")) : undefined;
  }

  function goTo(f: SigningField) {
    const el = element(f);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }

  async function finish() {
    setBusy(true);
    try {
      await signDocument({ data: { token, name: name.trim(), agreed: true, answers } });
      setFinishing(false);
      await onDone();
      window.scrollTo({ top: 0 });
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    setBusy(true);
    try {
      await declineSigning({ data: { token, reason: reason.trim() || undefined } });
      setDeclining(false);
      await onDone();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const drawing = active && isDrawn(active) ? active : null;
  const typing = active && !isDrawn(active) ? active : null;

  return (
    <div className="min-h-screen bg-muted/30 pb-28">
      <div className="container mx-auto max-w-[850px] px-4 py-6">
        <div className="mb-4 rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-semibold">
            {view.senderName} sent you this to sign, {view.signerName}.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Read it through, then tap each highlighted place.
          </p>
          {view.message && (
            <p className="mt-3 whitespace-pre-wrap border-l-2 border-border pl-3 text-sm">
              {view.message}
            </p>
          )}
        </div>
        <Page view={view}>
          <div
            ref={bodyRef}
            onClick={(e) => {
              const f = fieldAt(e.target);
              if (f) openField(f);
            }}
            onKeyDown={(e) => {
              const f = e.key === "Enter" || e.key === " " ? fieldAt(e.target) : undefined;
              if (!f) return;
              e.preventDefault();
              openField(f);
            }}
          >
            {view.isPdf ? (
              <PdfSheet html={view.contentHtml ?? ""} />
            ) : (
              <DocumentBody html={view.contentHtml ?? ""} />
            )}
          </div>
        </Page>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-[850px] items-center gap-3">
          <Button variant="ghost" onClick={() => setDeclining(true)}>
            Decline
          </Button>
          <p className="min-w-0 flex-1 text-right text-sm text-muted-foreground" aria-live="polite">
            {toSign.length > 0
              ? `${toSign.length} ${toSign.length === 1 ? "place" : "places"} to fill in`
              : "Ready to finish"}
          </p>
          {toSign.length > 0 ? (
            <Button size="lg" onClick={() => goTo(toSign[0])}>
              Next
            </Button>
          ) : (
            <Button size="lg" onClick={() => setFinishing(true)}>
              Finish
            </Button>
          )}
        </div>
      </div>

      <SignatureDialog
        open={!!drawing}
        who={drawing?.label ?? "Signature"}
        signed={!!drawing && !!answers[drawing.index]}
        onSign={(png) => {
          if (drawing) put(drawing, png);
          setActive(null);
        }}
        onClear={() => {
          if (drawing) put(drawing, "");
          setActive(null);
        }}
        onClose={() => setActive(null)}
      />

      <Dialog open={!!typing} onOpenChange={(v) => !v && setActive(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{typing?.label}</DialogTitle>
            <DialogDescription className="sr-only">Fill in this part</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (typing) put(typing, draft.trim());
              setActive(null);
            }}
          >
            <Input
              autoFocus
              aria-label={typing?.label}
              value={draft}
              maxLength={MAX_ANSWER_CHARS}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="flex justify-end">
              <Button type="submit">Done</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={finishing} onOpenChange={(v) => !busy && setFinishing(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sign this document</DialogTitle>
            <DialogDescription>
              {blank.length > 0
                ? `You left ${blank.length} empty: ${blank.map((f) => f.label).join(", ")}. You can go back, or sign without ${blank.length === 1 ? "it" : "them"}.`
                : "You have filled in everything marked for you."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (agreed && name.trim() && !busy) void finish();
            }}
          >
            <label className="block text-sm font-semibold">
              Your full name
              <Input
                className="mt-1"
                autoComplete="name"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex items-start gap-3 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={agreed}
                onCheckedChange={(v) => setAgreed(v === true)}
              />
              <span>{view.consent}</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setFinishing(false)}
              >
                Go back
              </Button>
              <Button type="submit" disabled={!agreed || !name.trim() || busy}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Sign document
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={declining} onOpenChange={(v) => !busy && setDeclining(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Decline to sign?</DialogTitle>
            <DialogDescription>
              This closes the request for everyone. {view.senderName} will see that you declined.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Reason"
            placeholder="Tell them why (optional)"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDeclining(false)}>
              Go back
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void decline()}>
              Decline
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
