import type { ReactNode } from "react";

export interface SectionHeadingProps {
  eyebrow?: string;
  eyebrowTone?: "primary" | "secondary";
  title: ReactNode;
  description?: ReactNode;
  as?: "h1" | "h2";
  align?: "left" | "center";
  action?: ReactNode;
  titleId?: string;
  className?: string;
}

/**
 * Standardized HUD section header with optional eyebrow, description, and trailing action.
 */
export function SectionHeading({
  eyebrow,
  eyebrowTone = "primary",
  title,
  description,
  as: Heading = "h2",
  align = "left",
  action,
  titleId,
  className = "",
}: SectionHeadingProps) {
  const eyebrowColor =
    eyebrowTone === "secondary" ? "text-secondary-soft" : "text-primary";

  const textBlock = (
    <div className={align === "center" ? "text-center" : ""}>
      {eyebrow ? (
        <p
          className={`font-mono text-xs font-semibold tracking-[0.18em] uppercase ${eyebrowColor}`}
        >
          {eyebrow}
        </p>
      ) : null}
      <Heading
        id={titleId}
        className="font-display mt-1 text-3xl tracking-wide text-foreground sm:text-4xl"
      >
        {title}
      </Heading>
      {description ? (
        <p
          className={`mt-1.5 text-sm text-muted ${
            align === "center" ? "mx-auto max-w-2xl" : "max-w-2xl"
          }`}
        >
          {description}
        </p>
      ) : null}
    </div>
  );

  if (action && align === "left") {
    return (
      <div
        className={`flex flex-col justify-between gap-4 sm:flex-row sm:items-end ${className}`}
      >
        {textBlock}
        {action}
      </div>
    );
  }

  return <div className={className}>{textBlock}</div>;
}
