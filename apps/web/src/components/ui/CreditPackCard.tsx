import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { CreditPack } from "@retro-studio/shared";
import { Badge } from "./Badge";
import { Card } from "./Card";

export interface CreditPackCardProps {
  pack: CreditPack;
  priceDisplay: ReactNode;
  priceSubtext?: ReactNode;
  action: ReactNode;
  className?: string;
}

/**
 * Shared credit-pack pricing card rendered on both the landing page preview
 * and the full checkout pricing page.
 */
export function CreditPackCard({
  pack,
  priceDisplay,
  priceSubtext,
  action,
  className = "",
}: CreditPackCardProps) {
  return (
    <Card
      variant={pack.popular ? "active" : "panel"}
      className={`flex h-full flex-col justify-between ${className}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-foreground">{pack.name}</h3>
          {pack.popular ? (
            <Badge variant="gradient" size="xs">
              Most Popular
            </Badge>
          ) : null}
        </div>

        <div className="mt-4 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-extrabold text-foreground">
            {priceDisplay}
          </span>
          {priceSubtext ? (
            <span className="font-mono text-xs text-muted">{priceSubtext}</span>
          ) : null}
        </div>

        <p className="mt-1 font-mono text-xs font-semibold text-primary-light">
          {pack.credits} CREDITS
        </p>

        <p className="mt-3 text-sm text-muted">{pack.description}</p>

        <ul className="mt-5 space-y-2.5">
          {pack.features.map((feat) => (
            <li
              key={feat}
              className="flex items-start gap-2 text-xs text-muted-soft"
            >
              <Check
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span>{feat}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6">{action}</div>
    </Card>
  );
}
