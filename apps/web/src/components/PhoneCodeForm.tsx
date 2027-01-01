import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  PHONE_CODE_LENGTH,
  PHONE_RESEND_SECONDS,
  cleanPhoneCode,
  formatPhone,
  normalizePhone,
} from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Result = { error: string | null };

/**
 * A phone number, then the code texted to it. Login uses it to sign in and
 * Settings uses it to add a number, so the two cannot drift apart.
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

  const run = async (step: () => Promise<Result>) => {
    setBusy(true);
    setError(null);
    const { error: problem } = await step().catch(() => ({
      error: "No connection. Check your signal and try again.",
    }));
    setBusy(false);
    setError(problem);
    return !problem;
  };

  const send = async (phone: string) => {
    if (!(await run(() => onSend(phone)))) return;
    setSentTo(phone);
    setCode("");
    setWait(PHONE_RESEND_SECONDS);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (sentTo) {
      if (await run(() => onConfirm(sentTo, code))) onDone?.();
      return;
    }
    const phone = normalizePhone(typed);
    if (!phone) return setError("Enter a 10-digit US or Canadian number.");
    await send(phone);
  };

  const inputClass =
    "mt-2 h-[46px] rounded-lg border-[0.8px] border-border bg-card px-4 font-manrope text-sm text-foreground";
  const linkClass =
    "font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline";

  return (
    <form onSubmit={submit} className="space-y-4 font-manrope" noValidate>
      {sentTo ? (
        <div>
          <Label htmlFor="phone-code" className="text-sm font-bold text-foreground">
            Code sent to {formatPhone(sentTo)}
          </Label>
          <Input
            key="code"
            id="phone-code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(cleanPhoneCode(e.target.value))}
            placeholder={`${PHONE_CODE_LENGTH}-digit code`}
            className={inputClass}
          />
          <div className="mt-3 flex items-center justify-between text-xs">
            <button
              type="button"
              className={linkClass}
              disabled={busy || wait > 0}
              onClick={() => void send(sentTo)}
            >
              {wait > 0 ? `Send again in ${wait}s` : "Send again"}
            </button>
            <button
              type="button"
              className={linkClass}
              disabled={busy}
              onClick={() => {
                setSentTo(null);
                setError(null);
              }}
            >
              Change number
            </button>
          </div>
        </div>
      ) : (
        <div>
          <Label htmlFor="phone-number" className="text-sm font-bold text-foreground">
            Mobile number
          </Label>
          <Input
            key="number"
            id="phone-number"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="(555) 555-0123"
            className={inputClass}
          />
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {hint ? `${hint} ` : ""}We'll text you a code. Message and data rates may apply.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        disabled={busy || (sentTo ? code.length < PHONE_CODE_LENGTH : !typed.trim())}
        className="h-12 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground hover:bg-primary/90"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {sentTo ? confirmLabel : "Text me a code"}
      </Button>
    </form>
  );
}
