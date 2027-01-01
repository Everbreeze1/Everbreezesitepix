import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  PHONE_CODE_LENGTH,
  PHONE_RESEND_SECONDS,
  cleanPhoneCode,
  formatPhone,
  normalizePhone,
} from "@everlumen/shared";
import { spacing } from "@/theme";
import { Button, Field } from "@/ui";
import { KeyRound, Smartphone } from "@/ui/icons";

type Result = { error: string | null };

/**
 * A phone number, then the code texted to it. Sign in uses it to sign in and
 * Sign-in details uses it to add a number. The web has the same form.
 */
export function PhoneCodeForm({
  onSend,
  onConfirm,
  onDone,
  confirmLabel,
  hint,
}: {
  onSend: (phone: string) => Promise<Result>;
  onConfirm: (phone: string, code: string) => Promise<Result>;
  onDone?: () => void;
  confirmLabel: string;
  hint?: string;
}) {
  const [typed, setTyped] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function run(step: () => Promise<Result>) {
    setBusy(true);
    setError(null);
    const { error: problem } = await step().catch(() => ({
      error: "No connection. Check your signal and try again.",
    }));
    setBusy(false);
    setError(problem);
    return !problem;
  }

  async function send(phone: string) {
    if (!(await run(() => onSend(phone)))) return;
    setSentTo(phone);
    setCode("");
    setWait(PHONE_RESEND_SECONDS);
  }

  async function submit() {
    if (busy) return;
    if (sentTo) {
      if (code.length < PHONE_CODE_LENGTH) return;
      if (await run(() => onConfirm(sentTo, code))) onDone?.();
      return;
    }
    const phone = normalizePhone(typed);
    if (!phone) {
      setError("Enter a 10-digit US or Canadian number.");
      return;
    }
    await send(phone);
  }

  if (!sentTo) {
    return (
      <View style={{ gap: spacing.md }}>
        <Field
          key="number"
          label="Mobile number"
          value={typed}
          onChangeText={(next) => {
            setTyped(next);
            setError(null);
          }}
          icon={Smartphone}
          placeholder="(555) 555-0123"
          keyboardType="phone-pad"
          autoComplete="tel"
          autoCapitalize="none"
          hint={`${hint ? `${hint} ` : ""}We'll text you a code. Message and data rates may apply.`}
          error={error ?? undefined}
        />
        <Button
          label="Text me a code"
          fullWidth
          disabled={!typed.trim()}
          loading={busy}
          onPress={() => void submit()}
        />
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <Field
        key="code"
        label={`Code sent to ${formatPhone(sentTo)}`}
        value={code}
        onChangeText={(next) => {
          setCode(cleanPhoneCode(next));
          setError(null);
        }}
        icon={KeyRound}
        placeholder={`${PHONE_CODE_LENGTH}-digit code`}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        autoCapitalize="none"
        error={error ?? undefined}
      />
      <Button
        label={confirmLabel}
        fullWidth
        disabled={code.length < PHONE_CODE_LENGTH}
        loading={busy}
        onPress={() => void submit()}
      />
      <Button
        label={wait > 0 ? `Send again in ${wait}s` : "Send again"}
        variant="secondary"
        fullWidth
        disabled={busy || wait > 0}
        onPress={() => void send(sentTo)}
      />
      <Button
        label="Change number"
        variant="ghost"
        fullWidth
        disabled={busy}
        onPress={() => {
          setSentTo(null);
          setError(null);
        }}
      />
    </View>
  );
}
