import type { ReactNode } from "react";

export type BadgeVariant =
  | "gradient"
  | "primary"
  | "primary-outline"
  | "primary-solid"
  | "secondary"
  | "secondary-outline"
  | "success"
  | "neutral"
  | "overlay"
  | "overlay-muted"
  | "surface";

export type BadgeSize = "xs" | "sm" | "md";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  gradient: "bg-brand-gradient text-primary-foreground",
  primary: "bg-primary/20 text-primary-light",
  "primary-outline": "border border-primary-soft/35 bg-primary/10 text-primary-light",
  "primary-solid": "bg-primary text-background",
  secondary: "bg-secondary/20 text-secondary-light",
  "secondary-outline":
    "border border-secondary-soft/40 bg-secondary/15 text-secondary-light",
  success: "border border-success-soft/35 bg-success/10 text-success-light",
  neutral: "border border-foreground/15 bg-foreground/5 text-muted-soft",
  overlay:
    "border border-foreground/15 bg-surface/85 text-primary-light shadow-sm backdrop-blur-md",
  "overlay-muted":
    "border border-foreground/15 bg-surface/80 text-muted-soft shadow-sm backdrop-blur-md",
  surface: "border border-foreground/10 bg-surface text-muted",
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: "px-2 py-1 text-[10px]",
  sm: "px-2.5 py-1.5 text-[10px]",
  md: "px-3 py-1.5 text-xs",
};

const ROUNDED_CLASSES: Record<"sm" | "md" | "full", string> = {
  sm: "rounded",
  md: "rounded-md",
  full: "rounded-full",
};

export interface BadgeProps {
  variant?: BadgeVariant;
  size?: BadgeSize;
  rounded?: "sm" | "md" | "full";
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}

/**
 * Compact status/tag badge using `.text-trim` (`text-box: trim-both cap alphabetic`)
 * so upper and lower font leading—including alphabet tail padding—is trimmed flush.
 */
export function Badge({
  variant = "primary",
  size = "xs",
  rounded = "sm",
  icon,
  className = "",
  children,
}: BadgeProps) {
  const baseClasses = [
    "inline-flex items-center gap-1.5 font-mono font-bold tracking-wider uppercase",
    ROUNDED_CLASSES[rounded],
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    !icon ? "text-trim" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (icon) {
    return (
      <span className={baseClasses}>
        {icon}
        <span className="text-trim">{children}</span>
      </span>
    );
  }

  return <span className={baseClasses}>{children}</span>;
}
