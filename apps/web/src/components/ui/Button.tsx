import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";

export type ButtonVariant =
  | "primary"
  | "primary-rich"
  | "secondary"
  | "surface"
  | "accent-outline"
  | "accent-gradient-outline"
  | "success"
  | "ghost"
  | "icon";

export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl" | "icon" | "icon-md";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-brand-gradient text-primary-foreground hud-glow-primary hover:brightness-110",
  "primary-rich":
    "bg-brand-gradient-rich text-primary-foreground hud-glow-primary-lg hover:brightness-110",
  secondary:
    "border border-foreground/15 bg-foreground/5 text-foreground hover:bg-foreground/10",
  surface:
    "border border-foreground/15 bg-surface/80 text-foreground backdrop-blur-md hover:border-primary-soft/40 hover:bg-foreground/10",
  "accent-outline":
    "border border-primary-soft/35 bg-primary/10 text-primary-light hover:bg-primary/20",
  "accent-gradient-outline":
    "border border-primary-soft/35 bg-gradient-to-r from-gradient-from/20 to-gradient-to/20 text-primary-pale hover:brightness-115",
  success: "bg-success-soft text-background hover:bg-success-light",
  ghost: "text-muted-soft hover:text-foreground",
  icon: "border border-foreground/15 bg-surface text-muted-soft hover:border-primary-soft/40 hover:text-foreground",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "min-h-9 rounded-lg px-3 py-1.5 text-xs",
  sm: "min-h-10 rounded-lg px-3.5 py-2 text-xs",
  md: "min-h-11 rounded-xl px-5 py-2.5 text-xs",
  lg: "min-h-12 rounded-xl px-5 py-3 text-xs",
  xl: "min-h-12 rounded-xl px-6 py-3.5 text-sm",
  icon: "h-9 w-9 rounded-lg p-0",
  "icon-md": "h-10 w-10 rounded-xl p-0",
};

const BASE_DISPLAY_RE =
  /(?:^|\s)(?:hidden|inline-flex|flex|inline-block|block|grid|inline-grid)(?=\s|$)/;

export function buttonStyles({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}): string {
  const hasBaseDisplay = BASE_DISPLAY_RE.test(className);

  return [
    hasBaseDisplay ? "" : "inline-flex",
    "items-center justify-center gap-2 font-bold tracking-wider uppercase transition [touch-action:manipulation] hover:cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

/**
 * Reusable interactive button wired to centralized CSS theme tokens.
 */
export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonStyles({ variant, size, fullWidth, className })}
      {...props}
    >
      {children}
    </button>
  );
}

export interface ButtonLinkProps {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
  external?: boolean;
  download?: boolean | string;
  target?: string;
  rel?: string;
  onClick?: () => void;
  children: ReactNode;
}

/**
 * Navigation or download link styled with the shared Button variants.
 */
export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  external = false,
  download,
  target,
  rel,
  onClick,
  children,
}: ButtonLinkProps) {
  const classes = buttonStyles({ variant, size, fullWidth, className });

  if (external || download !== undefined) {
    return (
      <a
        href={href}
        download={download}
        target={target ?? (external ? "_blank" : undefined)}
        rel={rel ?? (external ? "noreferrer" : undefined)}
        onClick={onClick}
        className={classes}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} onClick={onClick} className={classes}>
      {children}
    </Link>
  );
}
