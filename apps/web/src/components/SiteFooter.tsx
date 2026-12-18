import Link from "next/link";
import { Badge } from "@/components/ui";
import { BrandMark } from "./BrandMark";

export function SiteFooter() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@eravstudio.com";

  return (
    <footer className="border-t border-foreground/10 bg-background-deep text-muted">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7 shrink-0" />
            <p className="font-display text-lg tracking-wider text-foreground">
              ERA V <span className="text-primary">STUDIO</span>
            </p>
            <Badge variant="surface" size="xs" className="tracking-widest">
              Chapter V to VI
            </Badge>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-muted">
            Original tribute selfies and 1080p videos, from the West Coast to
            the coastal dusk. An independent fan tribute.
            Support:{" "}
            <a
              href={`mailto:${supportEmail}`}
              className="text-primary-light underline decoration-primary-soft/40 underline-offset-2 hover:text-primary-pale"
            >
              {supportEmail}
            </a>
          </p>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium"
        >
          <Link href="/pricing" className="transition hover:text-foreground">
            Credits &amp; Pricing
          </Link>
          <Link href="/studio" className="transition hover:text-foreground">
            Studio
          </Link>
          <Link href="/gallery" className="transition hover:text-foreground">
            Media Vault
          </Link>
          <Link href="/support" className="transition hover:text-foreground">
            Support
          </Link>
          <Link href="/terms" className="transition hover:text-foreground">
            Terms of Service
          </Link>
          <Link href="/privacy" className="transition hover:text-foreground">
            Privacy Policy
          </Link>
          <Link href="/refunds" className="transition hover:text-foreground">
            Refund Policy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
