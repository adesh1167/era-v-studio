import type { ReactNode } from "react";

export type AlertVariant = "error" | "success" | "warning";

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  error:
    "border-secondary/40 bg-secondary/10 text-secondary-pale",
  success:
    "border-success-soft/40 bg-success/10 text-success-pale",
  warning:
    "border-primary-soft/30 bg-primary/10 text-primary-pale",
};

export interface AlertProps {
  variant?: AlertVariant;
  role?: "alert" | "status";
  ariaLive?: "polite" | "assertive" | "off";
  className?: string;
  children: ReactNode;
}

/**
 * Semantic inline banner for status, warning, and error feedback.
 */
export function Alert({
  variant = "error",
  role = "alert",
  ariaLive,
  className = "",
  children,
}: AlertProps) {
  return (
    <div
      role={role}
      aria-live={ariaLive}
      className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </div>
  );
}
