import type { ReactNode } from "react";

export type CardVariant = "panel" | "active" | "solid" | "inset";
export type CardPadding = "none" | "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<CardVariant, string> = {
  panel: "hud-panel",
  active: "hud-active-border hud-glow-card",
  solid: "border border-foreground/10 bg-surface",
  inset: "border border-foreground/10 bg-background/70",
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
};

export interface CardProps {
  as?: "div" | "section" | "aside" | "article";
  variant?: CardVariant;
  padding?: CardPadding;
  interactive?: boolean;
  className?: string;
  "aria-live"?: "off" | "polite" | "assertive";
  children: ReactNode;
}

/**
 * Reusable HUD surface container backed by theme CSS variables.
 */
export function Card({
  as: Component = "div",
  variant = "panel",
  padding = "lg",
  interactive = false,
  className = "",
  "aria-live": ariaLive,
  children,
}: CardProps) {
  const classes = [
    "rounded-2xl",
    VARIANT_CLASSES[variant],
    PADDING_CLASSES[padding],
    interactive ? "transition-colors hover:border-primary-soft/40" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Component aria-live={ariaLive} className={classes}>
      {children}
    </Component>
  );
}
