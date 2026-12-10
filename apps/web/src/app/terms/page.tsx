import type { Metadata } from "next";
import { LegalDocument } from "@/components/ui";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of Service for Era V Studio.",
};

export default function TermsPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@yourdomain.com";

  return (
    <LegalDocument title="TERMS OF SERVICE">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          1. Service Overview
        </h2>
        <p>
          Era V Studio provides AI-powered image and video stylization services
          that transform user-submitted portraits into original open-world heist,
          West Coast farewell, and coastal dusk aesthetic artwork.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. Credits &amp; Usage
        </h2>
        <p>
          Generations are billed on a pay-as-you-go credit basis. Credits are
          deducted when a job is queued and are automatically refunded if a job
          permanently fails due to a system error. Purchased credits do not
          expire.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          3. Acceptable Use
        </h2>
        <p>
          You must only upload photos of yourself or individuals from whom you
          have explicit permission. You may not use the service to generate
          unlawful, defamatory, non-consensual, or infringing content.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">4. Contact</h2>
        <p>
          Questions about these Terms can be sent to{" "}
          <a
            href={`mailto:${supportEmail}`}
            className="text-primary-light underline"
          >
            {supportEmail}
          </a>
          .
        </p>
      </section>
    </LegalDocument>
  );
}
