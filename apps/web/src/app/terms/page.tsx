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
          Era V Studio turns your selfies into photos and videos
          in an original West Coast farewell style,
          from golden hillsides to coastal dusk.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. Credits
        </h2>
        <p>
          You pay as you go with credits. Credits are taken when you start a
          creation and returned automatically if it fails because of a problem on
          our side. Purchased credits do not
          expire.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          3. Using the service
        </h2>
        <p>
          Only upload photos of yourself or people who have said you can. Do not
          use the service to make anything unlawful, defamatory, non-consensual
          or infringing.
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
