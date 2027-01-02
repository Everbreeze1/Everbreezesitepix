import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  documentSigners,
  isSigningLocked,
  missingSignatures,
  signerLine,
  signerWithTurn,
  signingHeading,
  type PageSigning,
} from "@everlumen/shared";
import { sharePdf } from "@/api/pdf-files";
import {
  cancelSigning,
  getPageSigning,
  getSignedPdf,
  remindSigner,
  sendForSignature,
  type SignerDraft,
} from "@/api/signing";
import { useMyPermissions } from "@/lib/use-access";
import { spacing } from "@/theme";
import { ArrowUp, CircleCheck, Clock, Mail } from "@/ui/icons";
import { Button, ButtonRow, Card, Field, Icon, IconButton, Sheet, Text } from "@/ui";

/** Sending a document to be signed, and how far along it is. Web's SendForSignature.tsx. */

const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export function usePageSigning(pageId: string | undefined) {
  const { can } = useMyPermissions();
  const query = useQuery({
    queryKey: ["page-signing", pageId],
    queryFn: () => getPageSigning(pageId!),
    enabled: Boolean(pageId),
    // An older server does not know this request yet: no button, no error.
    retry: false,
    refetchInterval: (q) => (q.state.data?.signing?.status === "out" ? 60_000 : false),
  });
  const signing = query.data?.signing ?? null;
  return {
    signing,
    /** False until the server has said, so a signed document never opens as one to change. */
    known: !query.isPending,
    /** Out for signature, or signed: nothing in it can be changed. */
    locked: isSigningLocked(signing),
    maySend: Boolean(query.data?.available) && can("send_contracts"),
  };
}

/** Who signs, and in what order: one person for each empty signature in the document. */
export function SendForSignatureSheet({
  visible,
  onClose,
  pageId,
  html,
  nowhereToSign,
  onSent,
}: {
  visible: boolean;
  onClose: () => void;
  pageId: string;
  html: string;
  /** Said instead of the form when nobody has an empty signature. */
  nowhereToSign: string;
  onSent: () => void;
}) {
  const queryClient = useQueryClient();
  const [signers, setSigners] = useState<SignerDraft[]>([]);
  const [note, setNote] = useState("");

  const send = useMutation({
    mutationFn: () =>
      sendForSignature({
        pageId,
        signers: signers.map((s) => ({
          role: s.role,
          name: s.name.trim(),
          email: s.email.trim(),
        })),
        message: note.trim() || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["page-signing", pageId] });
      void queryClient.invalidateQueries({ queryKey: ["document-tree"] });
      onClose();
      onSent();
    },
  });
  const { reset } = send;

  useEffect(() => {
    if (!visible) return;
    reset();
    setNote("");
    setSigners(
      documentSigners(html)
        .filter((who) => missingSignatures(html, who).length > 0)
        .map((role) => ({ role, name: "", email: "" })),
    );
    // Read once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const change = (i: number, patch: Partial<SignerDraft>) =>
    setSigners((all) => all.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const earlier = (i: number) =>
    setSigners((all) => {
      const next = [...all];
      [next[i - 1], next[i]] = [next[i], next[i - 1]];
      return next;
    });
  const ready = signers.length > 0 && signers.every((s) => s.name.trim() && s.email.trim());

  return (
    <Sheet
      visible={visible}
      onClose={() => !send.isPending && onClose()}
      title="Send for signature"
      avoidKeyboard
      footer={
        signers.length > 0 ? (
          <>
            {send.error ? (
              <Text variant="caption" tone="destructive">
                {message(send.error, "Could not send it.")}
              </Text>
            ) : null}
            <Button
              label={send.isPending ? "Sending" : "Send"}
              icon={Mail}
              fullWidth
              disabled={!ready || send.isPending}
              onPress={() => send.mutate()}
            />
          </>
        ) : null
      }
    >
      {signers.length === 0 ? (
        <Text variant="body" tone="muted">
          {nowhereToSign}
        </Text>
      ) : (
        <>
          <Text variant="caption" tone="muted">
            {signers.length > 1
              ? "Each person gets a private link by email and signs on their own phone or computer, in this order. Everybody gets the signed copy."
              : "They get a private link by email and sign on their own phone or computer. You both get the signed copy."}
          </Text>
          {signers.map((s, i) => (
            <View key={s.role} style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Text variant="heading" style={{ flex: 1 }}>
                  {signers.length > 1 ? `${i + 1}. ${s.role}` : s.role}
                </Text>
                {i > 0 ? (
                  <IconButton
                    icon={ArrowUp}
                    accessibilityLabel={`${s.role} signs earlier`}
                    onPress={() => earlier(i)}
                    surface={false}
                  />
                ) : null}
              </View>
              <Field
                label="Full name"
                value={s.name}
                onChangeText={(name) => change(i, { name })}
                autoCapitalize="words"
                autoComplete="off"
              />
              <Field
                label="Email"
                value={s.email}
                onChangeText={(email) => change(i, { email })}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="off"
              />
            </View>
          ))}
          <Field label="Note (optional)" value={note} onChangeText={setNote} multiline rows={2} />
        </>
      )}
    </Sheet>
  );
}

/** Above a document that has been sent: who has signed and who it is waiting on. */
export function SigningStatus({
  pageId,
  signing,
  maySend,
}: {
  pageId: string;
  signing: PageSigning | null;
  maySend: boolean;
}) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (action: { work: () => Promise<void>; done?: string }) => {
      setNotice(null);
      await action.work();
      return action.done ?? null;
    },
    onSuccess: (done) => {
      setNotice(done);
      void queryClient.invalidateQueries({ queryKey: ["page-signing", pageId] });
      void queryClient.invalidateQueries({ queryKey: ["document-tree"] });
    },
  });
  if (!signing || signing.status === "cancelled") return null;
  const turn = signerWithTurn(signing);

  const cancel = () =>
    Alert.alert(
      "Cancel this signature request?",
      "The links stop working and any signatures already given on it are not used. You can edit the document and send it again.",
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Cancel request",
          style: "destructive",
          onPress: () => run.mutate({ work: () => cancelSigning(signing.id) }),
        },
      ],
    );

  return (
    <Card>
      <View style={{ gap: spacing.md }}>
        <Text variant="heading">{signingHeading(signing)}</Text>
        {signing.signers.map((s) => (
          <View key={s.id} style={{ flexDirection: "row", gap: spacing.sm }}>
            <Icon
              icon={s.status === "signed" ? CircleCheck : Clock}
              size="sm"
              tone={s.status === "signed" ? "success" : "muted"}
            />
            <View style={{ flex: 1 }}>
              <Text variant="body">{`${s.name} (${s.role})`}</Text>
              <Text variant="caption" tone="muted">
                {`${s.email}\n${signerLine(s, s.id === turn?.id)}`}
              </Text>
            </View>
          </View>
        ))}
        {run.error || notice ? (
          <Text variant="caption" tone={run.error ? "destructive" : "muted"}>
            {run.error ? message(run.error, "That did not work.") : notice}
          </Text>
        ) : null}
        {signing.status === "completed" ? (
          <Button
            label={run.isPending ? "Opening" : "Get the signed PDF"}
            fullWidth
            disabled={run.isPending}
            onPress={() =>
              run.mutate({ work: async () => sharePdf(await getSignedPdf(signing.id)) })
            }
          />
        ) : signing.status === "out" && maySend ? (
          <ButtonRow>
            <Button
              label="Cancel request"
              variant="secondary"
              size="sm"
              disabled={run.isPending}
              onPress={cancel}
            />
            {turn ? (
              <Button
                label="Remind"
                size="sm"
                disabled={run.isPending}
                onPress={() =>
                  run.mutate({
                    work: () => remindSigner(signing.id),
                    done: `Emailed ${turn.name}`,
                  })
                }
              />
            ) : null}
          </ButtonRow>
        ) : null}
      </View>
    </Card>
  );
}
