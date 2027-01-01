import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Link2 as LinkIcon,
  Loader2,
  Mail,
  Smartphone,
} from "lucide-react";
import { confirmSignInCode, sendSignInCode } from "@everlumen/shared";
import { authErrorMessage, isUnconfirmedEmail } from "@/lib/auth-errors";
import { useAuthProviders } from "@/hooks/use-auth-providers";
import { BrandLogo } from "@/components/BrandLogo";
import { MobileAppBanner } from "@/components/MobileAppBanner";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/PasswordInput";
import { PhoneCodeForm } from "@/components/PhoneCodeForm";
import { supabase } from "@/integrations/everlumen/client";
import { useAuth } from "@/hooks/use-auth";
import loginImg from "@/assets/collaboration-image.png";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect:
      typeof search.redirect === "string" &&
      search.redirect.startsWith("/") &&
      !search.redirect.startsWith("//")
        ? search.redirect
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Sign in - Everlumen" },
      {
        name: "description",
        content:
          "Sign in to Everlumen to access your construction job site photos, projects, and reports.",
      },
      { property: "og:title", content: "Sign in - Everlumen" },
      {
        property: "og:description",
        content:
          "Sign in to Everlumen to access your construction job site photos, projects, and reports.",
      },
      { property: "og:url", content: "https://www.everlumen.co/login" },
    ],
    links: [{ rel: "canonical", href: "https://www.everlumen.co/login" }],
  }),
  component: LoginPage,
});

const highlights = [
  "Photos sorted by job automatically",
  "Live updates from every active site",
  "Share ready-to-send client reports",
];

const inputClass =
  "mt-2 h-[46px] rounded-lg border-[0.8px] border-border bg-card px-4 font-manrope text-sm text-foreground placeholder:text-[#9CA3AF] focus-visible:border-primary focus-visible:ring-ring/30";

function LoginPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { redirect } = Route.useSearch();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usingPhone, setUsingPhone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resending, setResending] = useState(false);
  const [oauthPending, setOauthPending] = useState<"google" | "apple" | null>(null);

  /*
   * Same normalisation as signup. Without it an account created as
   * "A@B.com " cannot be logged into by typing "a@b.com", and the error the
   * user sees is "incorrect email or password" - which sends them to reset a
   * password that was never wrong.
   */
  const cleanEmail = email.trim().toLowerCase();

  // Only offer social buttons the project has actually enabled.
  const social = useAuthProviders();

  useEffect(() => {
    if (user) navigate({ to: (redirect || "/dashboard") as "/dashboard", replace: true });
  }, [user, navigate, redirect]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setNeedsVerification(false);
    const { error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setLoading(false);
    if (error) {
      if (isUnconfirmedEmail(error)) {
        setNeedsVerification(true);
        return toast.error("Please verify your email before signing in.");
      }
      // Everything else goes through the shared mapper, so an unparseable
      // error can no longer reach the user as `{}`.
      console.error("[login] failed", error);
      return toast.error(authErrorMessage(error));
    }
    toast.success("Welcome back!");
  };

  const handleResend = async () => {
    if (!cleanEmail) return toast.error("Enter your email first.");
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: cleanEmail,
      options: { emailRedirectTo: `${window.location.origin}/dashboard` },
    });
    setResending(false);
    if (error) {
      console.error("[login] resend failed", error);
      return toast.error(authErrorMessage(error));
    }
    toast.success("Verification email sent. Check your inbox.");
  };

  const handleOAuth = async (provider: "google" | "apple") => {
    // Guarded the same way as signup: the redirect takes a moment, and nothing
    // on screen changed to say so, so a second click during it started a
    // competing handshake whose `state` overwrote the first one's.
    if (oauthPending) return;
    setOauthPending(provider);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}${redirect || "/dashboard"}` },
    });
    if (error) {
      setOauthPending(null);
      console.error("[login] oauth failed", error);
      toast.error(authErrorMessage(error, `${provider} sign-in failed`));
    }
  };

  const handleForgot = async () => {
    if (!cleanEmail) return toast.error("Enter your email first to reset password.");
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      console.error("[login] reset request failed", error);
      return toast.error(authErrorMessage(error));
    }
    toast.success("Password reset email sent. Check your inbox.");
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-sidebar landing px-4 py-10">
      {/* LEFT - marketing panel (desktop only) */}
      <aside className="hidden">
        {/* Background rather than <img> - see signup.tsx. `hidden lg:flex` does
            not stop an <img src> downloading, so this 606 KB decoration was
            being fetched on every phone that opened the login page. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-35"
          style={{ backgroundImage: `url(${loginImg})` }}
        />
        <div className="absolute inset-0 bg-sidebar/75" />

        <div className="relative z-10 flex h-full flex-col justify-between p-10">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandLogo size={40} />
            <span className="font-manrope text-lg font-extrabold tracking-[-0.01em] text-sidebar-foreground">
              Ever<span className="text-brand-gold">lumen</span>
            </span>
          </Link>

          <div className="max-w-[448px]">
            <p className="font-manrope text-xs font-extrabold uppercase tracking-[1.92px] text-sidebar-ring">
              Field-ready documentation
            </p>
            <h1 className="font-display mt-4 text-5xl font-bold uppercase leading-tight tracking-[-0.01em] text-sidebar-foreground xl:text-6xl">
              Know what happened. <span className="text-sidebar-ring">Prove it.</span>
            </h1>
            <p className="font-manrope mt-6 text-base leading-7 text-sidebar-foreground/70">
              Photos, walkthroughs, reports, and your project history - all in the same place.
            </p>
            <ul className="mt-8 space-y-3">
              {highlights.map((h) => (
                <li key={h} className="flex items-center gap-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-sidebar-ring" />
                  <span className="font-manrope text-sm font-bold text-sidebar-foreground/85">
                    {h}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="font-manrope text-xs text-sidebar-foreground/45">
            Â© {new Date().getFullYear()} Everlumen
          </p>
        </div>
      </aside>

      {/* RIGHT - form */}
      <div className="w-full max-w-[420px] rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex items-center justify-between lg:hidden"></div>

        <div className="flex w-full flex-col">
          <MobileAppBanner />

          <div className="mb-7 flex flex-col items-center text-center">
            <BrandLogo size={44} />
            <div className="mt-3 flex items-baseline text-xl font-bold tracking-tight">
              <span className="text-foreground">Ever</span>
              <span className="text-brand">lumen</span>
            </div>
          </div>

          <p className="font-manrope text-xs font-extrabold uppercase tracking-[1.92px] text-primary">
            Welcome back
          </p>
          <h2 className="font-display mt-3 text-2xl font-bold leading-tight tracking-[-0.01em] text-foreground">
            Back to the work.
          </h2>
          <p className="font-manrope mt-4 text-sm leading-6 text-muted-foreground">
            Log in to your job record.
          </p>

          {/*
            Somebody was sent a link into the app itself.

            Only two people ever land here with a `redirect`: the owner, who
            gets taken on to the page after signing in, and a customer holding a
            URL that was never shareable - the private `/projects/...` or
            `/summaries/...` address, copied out of the sender's address bar
            instead of the Share button. Without this the second one just saw a
            sign-in form, and reported that the link is broken. Say which of the
            two they are and what to do about it.
          */}
          {redirect && (
            <div className="mt-5 flex gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
              <LinkIcon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="font-manrope text-sm leading-6">
                <p className="font-bold text-foreground">
                  That page is part of an Everlumen account.
                </p>
                <p className="mt-1 text-muted-foreground">
                  Sign in and we will take you straight to it. If a contractor sent you this link,
                  ask them for the share link instead: a shared report or summary opens with no
                  account and no password.
                </p>
              </div>
            </div>
          )}

          {usingPhone ? (
            <div className="mt-8">
              <PhoneCodeForm
                onSend={(phone) => sendSignInCode(supabase, phone)}
                onConfirm={(phone, code) => confirmSignInCode(supabase, phone, code)}
                onDone={() => toast.success("Welcome back!")}
                confirmLabel="Log in to Everlumen"
                hint="Use the number you added in Settings."
              />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <Label htmlFor="email" className="font-manrope text-sm font-bold text-foreground">
                  Work email
                </Label>
                <Input
                  id="email"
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
                  className={inputClass}
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="password"
                    className="font-manrope text-sm font-bold text-foreground"
                  >
                    Password
                  </Label>
                  <button
                    type="button"
                    onClick={handleForgot}
                    className="font-manrope text-xs font-bold text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <PasswordInput
                  id="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={inputClass}
                />
              </div>
              <Button
                type="submit"
                disabled={loading}
                className="font-manrope h-12 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground hover:bg-primary/90"
              >
                {loading ? (
                  "Logging inâ€¦"
                ) : (
                  <>
                    Log in to Everlumen <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </form>
          )}

          {needsVerification && !usingPhone && (
            <div className="mt-4 rounded-md border-[0.8px] border-border bg-card/60 p-3 text-sm">
              <p className="font-manrope text-muted-foreground">
                Your email isn't verified yet. We can send another link.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 w-full"
                onClick={handleResend}
                disabled={resending}
              >
                {resending ? "Sendingâ€¦" : "Resend verification email"}
              </Button>
            </div>
          )}

          {(social.any || social.phone) && (
            <>
              <div className="mt-7 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="font-manrope text-xs text-muted-foreground">or continue with</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <div className="mt-7 grid gap-2.5">
                {social.phone && (
                  <button
                    type="button"
                    onClick={() => setUsingPhone((on) => !on)}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-[0.8px] border-[#DAE2EA] bg-[#F9FCFF] font-manrope text-sm font-bold text-[#0B1C2C] shadow-sm hover:bg-[#F0F6FC]"
                  >
                    {usingPhone ? <Mail className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                    {usingPhone ? "Continue with email" : "Continue with phone number"}
                  </button>
                )}
                {social.has("google") && (
                  <button
                    type="button"
                    onClick={() => handleOAuth("google")}
                    disabled={!!oauthPending}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-[0.8px] border-[#DAE2EA] bg-[#F9FCFF] font-manrope text-sm font-bold text-[#0B1C2C] shadow-sm hover:bg-[#F0F6FC] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {oauthPending === "google" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <GoogleIcon />
                    )}
                    Continue with Google
                  </button>
                )}
                {social.has("apple") && (
                  <button
                    type="button"
                    onClick={() => handleOAuth("apple")}
                    disabled={!!oauthPending}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border-[0.8px] border-[#DAE2EA] bg-[#F9FCFF] font-manrope text-sm font-bold text-[#0B1C2C] shadow-sm hover:bg-[#F0F6FC] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {oauthPending === "apple" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <AppleIcon />
                    )}
                    Continue with Apple
                  </button>
                )}
              </div>
            </>
          )}

          <p className="font-manrope mt-7 text-center text-sm text-muted-foreground">
            New to Everlumen?{" "}
            <Link to="/signup" className="font-bold text-primary hover:underline">
              Sign up
            </Link>
          </p>
          <p className="font-manrope mt-3 text-center text-sm text-muted-foreground">
            Just exploring?{" "}
            <Link to="/demo" className="font-bold text-primary hover:underline">
              Tour the interactive demo
            </Link>{" "}
            - no account needed.
          </p>
          <p className="font-manrope mt-4 text-center text-xs leading-5 text-muted-foreground">
            By continuing, you agree to our{" "}
            <Link to="/terms-of-service" className="hover:underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link to="/privacy-policy" className="hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>

        <div className="mt-6 text-center text-xs text-muted-foreground">
          Â© {new Date().getFullYear()} Everlumen
        </div>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.83z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="#0B1C2C">
      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.08zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
    </svg>
  );
}
