import { useEffect, useState } from "react";
import { AppState, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { discardPhoneSignUp, sendEmailLink } from "@everlumen/shared";
import { BrandMark } from "@/components/BrandMark";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { spacing, useTheme } from "@/theme";
import { Button, Field, Text } from "@/ui";
import { Mail, UserRound } from "@/ui/icons";

/** The link opens in the browser; the person then comes back to the app. */
const AFTER_CONFIRM = "https://www.everlumen.co/dashboard";

/**
 * The second step of signing up with a phone number.
 *
 * Shown in place of the app until the account has a confirmed email, because
 * invitations, task emails and signing emails are all matched by it. Opening
 * the app later lands here again, so a half-finished sign-up can be finished.
 */
export function ConfirmEmailStep() {
  const { user } = useAuth();
  const theme = useTheme();
  const pending = user?.new_email ?? null;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = Boolean(pending) && !changing;

  // The link is opened outside the app, so look again on the way back.
  useEffect(() => {
    if (!waiting) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void supabase.auth.refreshSession();
    });
    return () => sub.remove();
  }, [waiting]);

  async function run(step: () => Promise<{ error: string | null }>, done?: string) {
    setBusy(true);
    setNote(null);
    const { error } = await step().catch(() => ({
      error: "No connection. Check your signal and try again.",
    }));
    setBusy(false);
    if (error) setNote({ ok: false, text: error });
    else if (done) setNote({ ok: true, text: done });
    return !error;
  }

  async function send(address: string) {
    const sent = await run(
      () => sendEmailLink(supabase, fullName, address, AFTER_CONFIRM),
      "Link sent.",
    );
    if (sent) setChanging(false);
  }

  async function check() {
    setBusy(true);
    setNote(null);
    const { data } = await supabase.auth.refreshSession();
    setBusy(false);
    if (!data.user?.email) {
      setNote({ ok: false, text: "Not confirmed yet. Open the link in the email first." });
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: spacing.xl,
          width: "100%",
          maxWidth: 560,
          alignSelf: "center",
          gap: spacing.md,
        }}
      >
        <BrandMark size={56} gapColor={theme.colors.background} />
        <Text variant="title">
          {waiting ? "Check your email" : "One more step: your name and email"}
        </Text>
        <Text variant="body" tone="muted">
          {waiting
            ? `We sent a link to ${pending}. Open it, then come back here.`
            : "Team invites, task updates and documents to sign are sent here."}
        </Text>

        {waiting && pending ? (
          <View style={{ gap: spacing.md }}>
            <Button
              label="I've confirmed it"
              fullWidth
              loading={busy}
              onPress={() => void check()}
            />
            <Button
              label="Send the link again"
              variant="secondary"
              fullWidth
              disabled={busy}
              onPress={() => void send(pending)}
            />
            <Button
              label="Use a different email"
              variant="ghost"
              fullWidth
              disabled={busy}
              onPress={() => {
                setNote(null);
                setChanging(true);
              }}
            />
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            <Field
              label="Full name"
              value={fullName}
              onChangeText={setFullName}
              icon={UserRound}
              autoCapitalize="words"
              autoComplete="name"
            />
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              icon={Mail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            <Button
              label="Email me a link"
              fullWidth
              disabled={!fullName.trim() || !email.trim()}
              loading={busy}
              onPress={() => void send(email)}
            />
          </View>
        )}

        {note ? (
          <Text variant="caption" tone={note.ok ? "success" : "destructive"}>
            {note.text}
          </Text>
        ) : null}

        <Button
          label="Use my existing account"
          variant="ghost"
          fullWidth
          disabled={busy}
          onPress={() => void run(() => discardPhoneSignUp(supabase))}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
