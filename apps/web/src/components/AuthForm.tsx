"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Flame, Loader2 } from "lucide-react";
import { Alert, Button, Card } from "@/components/ui";
import { useAuth } from "./AuthProvider";

interface AuthFormProps {
  mode: "login" | "signup";
}

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const { signInWithEmail, signUpWithEmail, signInWithGoogle, configured } =
    useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isSignup = mode === "signup";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      if (isSignup) {
        await signUpWithEmail(email.trim(), password, fullName);
      } else {
        await signInWithEmail(email.trim(), password);
      }
      router.push("/studio");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message.replace(/^Firebase:\s*/i, "")
          : "Authentication failed. Please verify your credentials.";
      setErrorMsg(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogle() {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
      router.push("/studio");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message.replace(/^Firebase:\s*/i, "")
          : "Google sign-in failed.";
      setErrorMsg(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card variant="panel" className="mx-auto w-full max-w-md shadow-2xl sm:p-8">
      <div className="mb-6 space-y-2 text-center">
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-primary-soft/35 bg-primary/10 text-primary-light">
          <Flame className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="font-display text-3xl tracking-wide text-foreground">
          {isSignup ? "CREATE YOUR STUDIO ACCOUNT" : "WELCOME BACK TO ERA V"}
        </h1>
        <p className="text-sm text-muted">
          {isSignup
            ? "Sign up to generate Era V Farewell selfies and 1080p Chapter transition clips."
            : "Log in to access your Studio workspace and Media Vault."}
        </p>
      </div>

      {!configured ? (
        <Alert variant="warning" role="status" className="mb-5 text-xs">
          Firebase client keys are not configured in <code>.env.local</code> yet.
          Add <code>NEXT_PUBLIC_FIREBASE_*</code> variables to enable live auth.
        </Alert>
      ) : null}

      {errorMsg ? (
        <Alert variant="error" role="status" ariaLive="polite" className="mb-5">
          {errorMsg}
        </Alert>
      ) : null}

      <Button
        variant="secondary"
        size="lg"
        fullWidth
        onClick={() => void handleGoogle()}
        disabled={submitting}
        className="hover:border-primary-soft/40"
      >
        <span>Continue with Google</span>
      </Button>

      <div className="my-6 flex items-center gap-3">
        <div className="h-px flex-1 bg-white/10" />
        <span className="font-mono text-xs font-medium text-subtle uppercase">
          or
        </span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {isSignup ? (
          <div className="field-group flex flex-col gap-1.5">
            <label
              htmlFor="full-name"
              className="text-sm font-medium text-muted-soft"
            >
              Full name
            </label>
            <input
              id="full-name"
              name="full-name"
              type="text"
              autoComplete="name"
              enterKeyHint="next"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Mercer"
              className="min-h-12 w-full rounded-xl border border-white/15 bg-background px-3.5 py-2.5 text-base text-foreground placeholder:text-subtle"
            />
          </div>
        ) : null}

        <div className="field-group flex flex-col gap-1.5">
          <label
            htmlFor="email"
            className="text-sm font-medium text-muted-soft"
          >
            Email address{" "}
            <span aria-hidden="true" className="text-primary">
              *
            </span>
          </label>
          <span id="email-hint" className="text-xs text-muted">
            Format: you@example.com
          </span>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="next"
            aria-describedby="email-hint"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="min-h-12 w-full rounded-xl border border-white/15 bg-background px-3.5 py-2.5 text-base text-foreground placeholder:text-subtle"
          />
          <p className="field-error text-xs text-secondary-soft">
            Enter a valid email address in the format you@example.com.
          </p>
        </div>

        <div className="field-group flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="password"
              className="text-sm font-medium text-muted-soft"
            >
              Password{" "}
              <span aria-hidden="true" className="text-primary">
                *
              </span>
            </label>
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
              className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary-light hover:text-primary-pale"
            >
              {showPassword ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hide</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show</span>
                </>
              )}
            </button>
          </div>
          {isSignup ? (
            <span id="password-hint" className="text-xs text-muted">
              Minimum 8 characters.
            </span>
          ) : null}
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            minLength={8}
            autoComplete={isSignup ? "new-password" : "current-password"}
            enterKeyHint="done"
            aria-describedby={isSignup ? "password-hint" : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-white/15 bg-background px-3.5 py-2.5 text-base text-foreground"
          />
          <p className="field-error text-xs text-secondary-soft">
            Password must be at least 8 characters.
          </p>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          disabled={submitting}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          <span>{isSignup ? "Create Account" : "Log In"}</span>
        </Button>
      </form>

      <p className="mt-6 text-center text-xs text-muted">
        {isSignup ? (
          <>
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-primary-light hover:underline"
            >
              Log in
            </Link>
          </>
        ) : (
          <>
            New to Era V Studio?{" "}
            <Link
              href="/signup"
              className="font-semibold text-primary-light hover:underline"
            >
              Create an account
            </Link>
          </>
        )}
      </p>
    </Card>
  );
}
