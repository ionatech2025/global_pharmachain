"use client";

import { Button } from "@pharmachain/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@pharmachain/ui/components/card";
import { Input } from "@pharmachain/ui/components/input";
import { Label } from "@pharmachain/ui/components/label";
import { PasswordInput } from "@pharmachain/ui/components/password-input";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { toast } from "sonner";
import { decodeGoogleIdToken, GoogleSignInButton } from "@/components/google-sign-in-button";
import { api } from "@/lib/api/browser";
import { errorMessage } from "@/lib/api/http";
import { safeCallbackUrl } from "@/lib/callback-url";
import { SUPPORT_EMAIL } from "@/lib/contact";
import { PasskeyCeremonyError, passkeyDomainHelp } from "@/lib/passkey-domain";

/**
 * Asks the server for a challenge (naming no account) and has the browser sign it. The
 * WebAuthn client is imported here, not at the top, so it is downloaded only by people who
 * actually have a passkey.
 */
async function getPasskeyAssertion(): Promise<string> {
  const optionsJSON =
    await api.post<PublicKeyCredentialRequestOptionsJSON>("/auth/passkey/options");
  const { startAuthentication } = await import("@simplewebauthn/browser");
  try {
    return JSON.stringify(await startAuthentication({ optionsJSON }));
  } catch (err) {
    throw new PasskeyCeremonyError(err, optionsJSON.rpId);
  }
}

type SignInExtra = { totpCode?: string; passkey?: string };
type SignInAttempt = (extra: SignInExtra) => ReturnType<typeof signIn>;

// Google refusals stay on screen with a way forward, rather than as a passing toast.
type GoogleNotice = {
  code: "google_no_account" | "google_email_unconfirmed" | "google_not_authoritative";
  email: string;
};
const GOOGLE_NOTICE_CODES = new Set<string>([
  "google_no_account",
  "google_email_unconfirmed",
  "google_not_authoritative",
]);

function TotpField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="totpCode">Authenticator code</Label>
      <Input
        id="totpCode"
        inputMode="numeric"
        pattern="\d{6}"
        maxLength={6}
        required
        autoComplete="one-time-code"
        placeholder="6-digit code"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function GoogleNoticeText({ notice }: { notice: GoogleNotice }) {
  if (notice.code === "google_no_account") {
    return (
      <>
        No Global PharmaChain account uses {notice.email}.{" "}
        <Link href="/register" className="text-primary underline">
          Register your company
        </Link>
        , or ask your company admin to invite you.
      </>
    );
  }
  if (notice.code === "google_email_unconfirmed") {
    // Someone may have registered under this address without owning it: a person who never
    // registered must not reset and adopt that account.
    return (
      <>
        Before you can use Google with {notice.email}, confirm the account is yours. If you created
        it,{" "}
        <Link href="/forgot-password" className="text-primary underline">
          reset your password
        </Link>{" "}
        once, and Google sign-in works from then on. If you never registered, email{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary underline">
          {SUPPORT_EMAIL}
        </a>{" "}
        instead.
      </>
    );
  }
  return (
    <>
      Google can&apos;t confirm that {notice.email} is yours. Sign in with your password or an email
      code instead.
    </>
  );
}

export function LoginForm({ googleClientId }: { googleClientId: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  // Second factor: revealed only after the API answers TOTP_REQUIRED for a
  // correct password (deferred item: TOTP 2FA).
  const [totpNeeded, setTotpNeeded] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [busy, setBusy] = useState(false);
  // Shown after a passkey prompt fails, in case the account also has an authenticator app.
  const [passkeyFallback, setPasskeyFallback] = useState(false);
  // Held for the second-factor retry after Google proved the first factor.
  const [google, setGoogle] = useState<{ idToken: string; email: string } | null>(null);
  const [googleNotice, setGoogleNotice] = useState<GoogleNotice | null>(null);

  async function requestOtp() {
    setBusy(true);
    try {
      await api.post("/auth/otp/request", { email });
      setOtpSent(true);
      toast.success("If the account exists, a 6-digit code is on its way");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function leaveGoogle() {
    setGoogle(null);
    setTotpNeeded(false);
    setTotpCode("");
    setPasskeyFallback(false);
  }

  function googleAttempt(idToken: string): SignInAttempt {
    return (extra) => signIn("google", { idToken, ...extra, redirect: false });
  }

  function onGoogleCredential(idToken: string) {
    const signedIn = { idToken, email: decodeGoogleIdToken(idToken).email };
    leaveGoogle();
    setGoogleNotice(null);
    setGoogle(signedIn);
    void signInWith(googleAttempt(idToken), {}, signedIn.email);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const attempt: SignInAttempt = google
      ? googleAttempt(google.idToken)
      : (extra) =>
          mode === "password"
            ? signIn("credentials", { email, password, ...extra, redirect: false })
            : signIn("otp", { email, otp, ...extra, redirect: false });
    void signInWith(attempt, totpNeeded ? { totpCode } : {}, google?.email);
  }

  /** One sign-in, with the passkey and authenticator-code step-ups every method shares. */
  async function signInWith(attempt: SignInAttempt, first: SignInExtra, googleEmail?: string) {
    setBusy(true);
    try {
      let result = await attempt(first);
      if (result?.error && result.code === "passkey_required") {
        // The password (or code) was right and this account must also present a passkey:
        // ask the browser for one, then finish signing in with it.
        toast.info("Use your passkey to finish signing in");
        let assertion: string;
        try {
          assertion = await getPasskeyAssertion();
        } catch (err) {
          setPasskeyFallback(true);
          const domainHelp =
            err instanceof PasskeyCeremonyError ? passkeyDomainHelp(err.cause, err.rpId) : null;
          toast.error(
            domainHelp ?? "Passkey sign-in was cancelled or is not available on this device.",
          );
          return;
        }
        result = await attempt({ passkey: assertion });
      }
      if (result?.error) {
        // The provider forwards the API's reason as `code`, so a refusal that
        // is not about the password can say so plainly.
        if (result.code === "totp_required") {
          setTotpNeeded(true);
          toast.info("Enter the 6-digit code from your authenticator app");
          return;
        }
        if (result.code === "passkey_invalid") {
          toast.error("That passkey could not be verified. Try again, or use a different passkey.");
          return;
        }
        if (result.code === "rate_limited") {
          if (googleEmail !== undefined) leaveGoogle();
          // Being locked out is otherwise indistinguishable from a typo — down
          // to the correct password being refused (US-205).
          toast.error(
            "Too many failed sign-in attempts. Try again in 15 minutes, or reset your password.",
          );
          return;
        }
        if (result.code === "company_suspended") {
          if (googleEmail !== undefined) leaveGoogle();
          toast.error(
            "Your company's access has been suspended by a platform administrator. Contact support to have it reviewed.",
          );
          return;
        }
        if (googleEmail !== undefined && GOOGLE_NOTICE_CODES.has(result.code ?? "")) {
          leaveGoogle();
          setGoogleNotice({ code: result.code as GoogleNotice["code"], email: googleEmail });
          return;
        }
        if (result.code === "google_failed") {
          leaveGoogle();
          toast.error("Google sign-in didn't complete. Try again.");
          return;
        }
        if (result.code === "unavailable") {
          // Not the user's fault, and not their password: saying "invalid
          // password" here sent people to reset passwords that were fine.
          toast.error(
            "We couldn't reach Global PharmaChain to check your sign-in — try again shortly.",
          );
          return;
        }
        const codeRefused = first.totpCode !== undefined;
        if (googleEmail !== undefined && !codeRefused) {
          leaveGoogle();
          toast.error("Google sign-in didn't complete. Try again.");
          return;
        }
        toast.error(codeRefused ? "Invalid verification code" : "Invalid email or password");
        return;
      }
      // Back to the page that sent them here (an email's deep link, a lapsed
      // session mid-task) — validated as a same-site path — or the dashboard.
      router.push(safeCallbackUrl(params.get("callbackUrl")) ?? "/dashboard");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>Sign in</h1>
        </CardTitle>
        <CardDescription>
          {params.get("registered")
            ? "Registration received — sign in to upload your verification documents."
            : "Access your Global PharmaChain workspace."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {googleNotice && (
          <p
            role="alert"
            className="mb-5 rounded-xl border border-border bg-muted/50 p-3 text-sm leading-relaxed"
          >
            <GoogleNoticeText notice={googleNotice} />
          </p>
        )}
        {google ? (
          <form onSubmit={submit} className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              Signed in with Google as{" "}
              <span className="font-medium text-foreground">{google.email}</span>.
              {totpNeeded ? " Enter the 6-digit code from your authenticator app." : ""}
            </p>
            {totpNeeded ? (
              <TotpField value={totpCode} onChange={setTotpCode} />
            ) : (
              passkeyFallback && (
                <p className="text-xs text-muted-foreground">
                  Passkey not available?{" "}
                  <button
                    type="button"
                    className="text-primary underline"
                    onClick={() => setTotpNeeded(true)}
                  >
                    Use an authenticator app code instead
                  </button>{" "}
                  (only if your account has one set up).
                </p>
              )
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Signing in…" : totpNeeded ? "Verify" : "Try your passkey again"}
            </Button>
            <Button type="button" variant="ghost" onClick={leaveGoogle} disabled={busy}>
              Use a different method
            </Button>
          </form>
        ) : (
          <>
            {googleClientId && (
              <>
                <GoogleSignInButton
                  clientId={googleClientId}
                  text="continue_with"
                  onCredential={onGoogleCredential}
                />
                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  or
                  <span className="h-px flex-1 bg-border" />
                </div>
              </>
            )}
            <div
              role="group"
              aria-label="Sign-in method"
              className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm"
            >
              {(["password", "otp"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`min-h-9 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                    mode === m
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m === "password" ? "Password" : "Email code"}
                </button>
              ))}
            </div>
            <form onSubmit={submit} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="email">Work email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              {mode === "password" ? (
                <div className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <Link href="/forgot-password" className="text-xs text-primary underline">
                      Forgot password?
                    </Link>
                  </div>
                  <PasswordInput
                    id="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {totpNeeded && (
                    <div className="mt-2">
                      <TotpField value={totpCode} onChange={setTotpCode} />
                    </div>
                  )}
                  {passkeyFallback && !totpNeeded && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Passkey not available?{" "}
                      <button
                        type="button"
                        className="text-primary underline"
                        onClick={() => setTotpNeeded(true)}
                      >
                        Use an authenticator app code instead
                      </button>{" "}
                      (only if your account has one set up).
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor="otp">6-digit code</Label>
                  <div className="flex gap-2">
                    <Input
                      id="otp"
                      inputMode="numeric"
                      pattern="\d{6}"
                      placeholder="000000"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      disabled={!otpSent}
                      required={otpSent}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={requestOtp}
                      disabled={busy || !email}
                    >
                      {otpSent ? "Resend" : "Send code"}
                    </Button>
                  </div>
                </div>
              )}
              <Button type="submit" disabled={busy || (mode === "otp" && !otpSent)}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </>
        )}
        <p className="mt-4 text-center text-sm text-muted-foreground">
          New to Global PharmaChain?{" "}
          <Link href="/register" className="text-primary underline">
            Register your company
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
