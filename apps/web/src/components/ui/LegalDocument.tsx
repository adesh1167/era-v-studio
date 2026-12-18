import type { ReactNode } from "react";
import { Card } from "./Card";

export interface LegalDocumentProps {
  title: string;
  updatedLabel?: string;
  children: ReactNode;
}

/**
 * Shared legal documentation page frame (Privacy, Terms, Refund Policy).
 */
export function LegalDocument({
  title,
  updatedLabel = "LAST UPDATED: DECEMBER 2026",
  children,
}: LegalDocumentProps) {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-16 text-sm leading-relaxed text-muted-soft sm:px-6">
      <header className="space-y-2 border-b border-foreground/10 pb-6">
        <p className="font-mono text-xs font-semibold tracking-[0.18em] text-primary uppercase">
          Legal Documentation
        </p>
        <h1 className="font-display text-4xl tracking-wide text-foreground">
          {title}
        </h1>
        <p className="font-mono text-xs text-muted">{updatedLabel}</p>
      </header>

      <Card variant="panel" className="space-y-6 p-6 sm:p-8">
        {children}
      </Card>
    </article>
  );
}
