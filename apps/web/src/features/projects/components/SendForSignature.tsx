import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, Clock, Download, Loader2, Mail, PenLine } from "lucide-react";
import { toast } from "sonner";
import { documentSigners, missingSignatures } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMyPermissions } from "@/hooks/use-my-permissions";
import { useConfirm } from "@/hooks/use-confirm";
import { downloadBase64File } from "@/lib/download-file";
import {
  cancelSigning,
  getPageSigning,
  getSignedPdf,
  remindSigner,
  sendForSignature,
  type PageSigner,
  type PageSigning,
} from "@/lib/project-pages.functions";

type PageSigningState = { available: boolean; signing: PageSigning | null };

/** Whether this document has been sent, and how far along it is. */
export function usePageSigning(pageId: string) {
  return useQuery({
    queryKey: ["page-signing", pageId],
    queryFn: () => getPageSigning({ data: { pageId } }),
    // An older server does not know this request yet: no button, no error.
    retry: false,
    refetchInterval: (q) => (q.state.data?.signing?.status === "out" ? 60_000 : false),
  });
}

export function isPageLocked(state: PageSigningState | undefined): boolean {
  return state?.signing?.status === "out" || state?.signing?.status === "completed";
}

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;
const day = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

type Draft = { role: string; name: string; email: string };

/**
 * Who signs, and in what order.
 *
 * The people come from the document: one line for each person it has an empty
 * signature for, so nobody is asked to sign a page with nowhere to sign.
 */
export function SendForSignatureDialog({
  open,
  onOpenChange,
  pageId,
  title,
  html,
  nowhereToSign = "This document has nowhere to sign yet. Add a signature from Form field, then send it.",
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageId: string;
  title: string;
  html: string;
  /** Said instead of the form when nobody has an empty signature. */
  nowhereToSign?: string;
  onSent: () => unknown;
}) {
  const [signers, setSigners] = useState<Draft[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMessage("");
    setSigners(
      documentSigners(html)
        .filter((who) => missingSignatures(html, who).length > 0)
        .map((role) => ({ role, name: "", email: "" })),
    );
    // Read once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const change = (i: number, patch: Partial<Draft>) =>
    setSigners((all) => all.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const swap = (i: number, j: number) =>
    setSigners((all) => {
      const next = [...all];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const ready = signers.length > 0 && signers.every((s) => s.name.trim() && s.email.trim());

  async function send() {
    setSending(true);
    try {
      await sendForSignature({
        data: { pageId, signers, message: message.trim() || undefined },
      });
      toast.success(`Sent to ${signers[0].name.trim()}`);
      onOpenChange(false);
      onSent();
    } catch (e) {
      toast.error(errorText(e, "Could not send it"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !sending && onOpenChange(v)}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send for signature</DialogTitle>
          <DialogDescription>
            {signers.length === 0
              ? nowhereToSign
              : `Each person gets a private link to "${title}" by email and signs on their phone or computer. The document is locked while it is out.`}
          </DialogDescription>
        </DialogHeader>

        {signers.length > 0 && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready && !sending) void send();
            }}
          >
            {signers.map((s, i) => (
              <div key={s.role} className="rounded-lg border border-border p-3">
                <div className="mb-2 flex items-center gap-2">
                  {signers.length > 1 && (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {i + 1}
                    </span>
                  )}
                  <p className="flex-1 text-sm font-bold">{s.role}</p>
                  {signers.length > 1 && (
                    <>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`${s.role} signs earlier`}
                        disabled={i === 0}
                        onClick={() => swap(i, i - 1)}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`${s.role} signs later`}
                        disabled={i === signers.length - 1}
                        onClick={() => swap(i, i + 1)}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    aria-label={`${s.role} name`}
                    placeholder="Full name"
                    value={s.name}
                    maxLength={120}
                    onChange={(e) => change(i, { name: e.target.value })}
                  />
                  <Input
                    aria-label={`${s.role} email`}
                    type="email"
                    placeholder="Email"
                    value={s.email}
                    onChange={(e) => change(i, { email: e.target.value })}
                  />
                </div>
              </div>
            ))}
            {signers.length > 1 && (
              <p className="text-xs text-muted-foreground">
                They sign in this order. Each person is emailed once the one before has signed.
              </p>
            )}
            <Textarea
              aria-label="Note to the signers"
              placeholder="Add a note (optional)"
              rows={2}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div className="flex justify-end">
              <Button type="submit" disabled={!ready || sending}>
                {sending ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="mr-1.5 h-4 w-4" />
                )}
                Send
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function signerLine(s: PageSigner, turn: boolean): string {
  if (s.status === "signed" && s.signedAt) return `Signed ${day(s.signedAt)}`;
  if (s.status === "declined") return s.declineReason ? `Declined: ${s.declineReason}` : "Declined";
  if (s.status === "viewed" && s.viewedAt) return `Opened ${day(s.viewedAt)}, not signed yet`;
  if (s.status === "sent" && s.sentAt) return `Emailed ${day(s.sentAt)}, not opened yet`;
  return turn ? "The email did not go out. Press Remind to send it." : "Waiting for their turn";
}

/** Above a document that has been sent: who has signed and who it is waiting on. */
export function SigningStatus({
  signing,
  onChanged,
}: {
  signing: PageSigning | null;
  onChanged: () => unknown;
}) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const maySend = useMyPermissions().can("send_contracts");
  if (!signing || signing.status === "cancelled") return null;
  const turn = signing.status === "out" ? signing.signers.find((s) => s.status !== "signed") : null;

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await work();
      if (done) toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(errorText(e, failed));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    const ok = await confirm({
      title: "Cancel this signature request?",
      description:
        "The links stop working and any signatures already given on it are not used. You can edit the document and send it again.",
      confirmText: "Cancel request",
      cancelText: "Keep it",
      variant: "destructive",
    });
    if (ok) {
      await run(
        () => cancelSigning({ data: { signingId: signing!.id } }),
        "Request cancelled",
        "Could not cancel it",
      );
    }
  }

  const heading =
    signing.status === "completed"
      ? "Signed by everyone"
      : signing.status === "declined"
        ? "Declined. You can change the document and send it again."
        : turn
          ? `Waiting for ${turn.name} to sign`
          : "Everyone has signed. Finishing the signed copy.";

  return (
    <div className="mx-auto mt-6 max-w-[850px] px-4 sm:px-0">
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <PenLine className="h-4 w-4 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 text-sm font-bold">{heading}</p>
          {signing.status === "out" && maySend && (
            <>
              {turn && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => remindSigner({ data: { signingId: signing.id } }),
                      `Emailed ${turn.name}`,
                      "Could not send the reminder",
                    )
                  }
                >
                  Remind
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel()}>
                Cancel request
              </Button>
            </>
          )}
          {signing.status === "completed" && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  async () => {
                    const pdf = await getSignedPdf({ data: { signingId: signing.id } });
                    downloadBase64File(pdf.pdfBase64, pdf.filename);
                  },
                  "",
                  "Could not download it",
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" /> Signed PDF
            </Button>
          )}
        </div>
        <ol className="mt-3 space-y-2">
          {signing.signers.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-sm">
              {s.status === "signed" ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0">
                <span className="font-semibold">{s.name}</span>{" "}
                <span className="text-muted-foreground">
                  ({s.role}, {s.email})
                </span>
                <span className="block text-xs text-muted-foreground">
                  {signerLine(s, s.id === turn?.id)}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
