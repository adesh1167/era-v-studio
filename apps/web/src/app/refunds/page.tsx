import type { Metadata } from "next";
import { LegalDocument } from "@/components/ui";

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "Refund Policy for Era V Studio credit packs.",
};

export default function RefundsPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@eravstudio.com";

  return (
    <LegalDocument title="REFUND POLICY">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          1. Failed creations
        </h2>
        <p>
          If a photo or video fails because of a problem on our side, your
          credits are
          returned to your account automatically.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. Unused credit packs
        </h2>
        <p>
          Unused credit packs may be refunded within 7 days of purchase provided
          none of the credits in the pack have been spent. Once credits are
          used, they cannot be refunded except where
          required by applicable law.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          3. Contact us
        </h2>
        <p>
          For a refund or a billing problem, email{" "}
          <a
            href={`mailto:${supportEmail}`}
            className="text-primary-light underline"
          >
            {supportEmail}
          </a>{" "}
          with your account email and transaction ID.
        </p>
      </section>
    </LegalDocument>
  );
}
