import { useEffect, useState } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { discardPhoneSignUp, sendEmailLink } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/everlumen/client";

/**
 * The second step of signing up with a phone number.
 *
 * Shown in place of the app until the account has a confirmed email, because
 * invitations, task emails and signing emails are all matched by it. Coming
 * back later lands here again, so a half-finished sign-up can be finished.
 */
export function ConfirmEmailStep() {
  const { user } = useAuth();
  const pending = user?.new_email ?? null;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = !!pending && !changing;

  // The link is often opened in another tab, so look again on the way back.
  useEffect(() => {
    if (!waiting) return;
    const check = () => {
      if (document.visibilityState === "visible") void supabase.auth.refreshSession();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [waiting]);

  const run = async (step: () => Promise<{ error: string | null }>, done?: string) => {
    setBusy(true);
    setNote(null);
    const { error } = await step().catch(() => ({
      error: "No connection. Check your signal and try again.",
    }));
    setBusy(false);
    if (error) setNote({ ok: false, text: error });
    else if (done) setNote({ ok: true, text: done });
    return !error;
  };

  const send = async (address: string) => {
    const link = `${window.location.origin}/dashboard`;
    if (await run(() => sendEmailLink(supabase, fullName, address, link), "Link sent."))
      setChanging(false);
  };

  const check = async () => {
    setBusy(true);
    setNote(null);
    const { data } = await supabase.auth.refreshSession();
    setBusy(false);
    if (!data.user?.email) {
      setNote({ ok: false, text: "Not confirmed yet. Open the link in the email first." });
    }
  };

  return (
    <div className="landing flex min-h-screen w-full items-center justify-center bg-sidebar px-4 py-10">
      <div className="w-full max-w-[440px] rounded-2xl bg-card p-8 font-manrope shadow-xl">
        <BrandLogo size={40} />
        <h1 className="font-display mt-6 text-2xl font-bold text-foreground">
          {waiting ? "Check your email" : "One more step: your name and email"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {waiting ? (
            <>
              We sent a link to <span className="font-bold text-foreground">{pending}</span>. Open
              it to finish setting up your account.
            </>
          ) : (
            "Team invites, task updates and documents to sign are sent here."
          )}
        </p>

        {waiting ? (
          <div className="mt-6 space-y-3">
            <Button
              className="h-12 w-full rounded-lg font-bold"
              disabled={busy}
              onClick={() => void check()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailCheck />}
              I've confirmed it
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full rounded-lg font-bold"
              disabled={busy}
              onClick={() => void send(pending)}
            >
              Send the link again
            </Button>
            <Button
              variant="ghost"
              className="h-11 w-full rounded-lg font-bold text-muted-foreground"
              disabled={busy}
              onClick={() => {
                setNote(null);
                setChanging(true);
              }}
            >
              Use a different email
            </Button>
          </div>
        ) : (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void send(email);
            }}
          >
            <div>
              <Label htmlFor="step-name" className="text-sm font-bold text-foreground">
                Full name
              </Label>
              <Input
                id="step-name"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Smith"
                className="mt-2 h-[46px] rounded-lg bg-card px-4 text-sm"
              />
            </div>
            <div>
              <Label htmlFor="step-email" className="text-sm font-bold text-foreground">
                Work email
              </Label>
              <Input
                id="step-email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-2 h-[46px] rounded-lg bg-card px-4 text-sm"
              />
            </div>
            <Button
              type="submit"
              className="h-12 w-full rounded-lg font-bold"
              disabled={busy || !fullName.trim() || !email.trim()}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Email me a link
            </Button>
          </form>
        )}

        {note && (
          <p
            role={note.ok ? "status" : "alert"}
            className={`mt-4 text-sm ${note.ok ? "text-muted-foreground" : "text-destructive"}`}
          >
            {note.text}
          </p>
        )}

        <p className="mt-7 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <button
            type="button"
            className="font-bold text-primary hover:underline"
            disabled={busy}
            onClick={() => void run(() => discardPhoneSignUp(supabase))}
          >
            Use my existing account
          </button>
        </p>
      </div>
    </div>
  );
}
