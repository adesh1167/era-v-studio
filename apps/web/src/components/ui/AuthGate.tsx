import { Flame } from "lucide-react";
import { ButtonLink } from "./Button";
import { Card } from "./Card";

export interface AuthGateProps {
  eyebrow?: string;
  title: string;
  description: string;
  loginLabel?: string;
}

/**
 * Shared sign-in prompt card for authenticated sections (Studio and Media Vault).
 */
export function AuthGate({
  eyebrow,
  title,
  description,
  loginLabel = "Log in",
}: AuthGateProps) {
  return (
    <section className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
      <Card variant="active" className="rounded-3xl p-8 shadow-2xl sm:p-12">
        <span className="hud-glow-primary mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-primary-soft/40 bg-gradient-to-br from-gradient-from/20 to-gradient-to/20 text-primary-light">
          <Flame className="h-7 w-7" aria-hidden="true" />
        </span>
        {eyebrow ? (
          <p className="font-mono text-xs font-semibold tracking-[0.2em] text-primary uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display mt-2 text-4xl tracking-wide text-foreground sm:text-5xl">
          {title}
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-muted-soft">
          {description}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-4">
          <ButtonLink href="/login" variant="primary" size="md" className="px-6">
            {loginLabel}
          </ButtonLink>
          <ButtonLink href="/signup" variant="secondary" size="md" className="px-6">
            Create Account
          </ButtonLink>
        </div>
      </Card>
    </section>
  );
}
