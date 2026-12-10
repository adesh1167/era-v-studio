import type { Metadata } from "next";
import { LegalDocument } from "@/components/ui";

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "Refund Policy for Era V Studio credit packs.",
};

export default function RefundsPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@yourdomain.com";

  return (
    <LegalDocument title="REFUND POLICY">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          1. Automatic Credit Refunds
        </h2>
        <p>
          If an AI image or video generation job fails permanently due to a
          system or upstream processing error, your spent credits are
          automatically refunded to your Era V Studio account.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. Unused Credit Pack Refunds
        </h2>
        <p>
          Unused credit packs may be refunded within 7 days of purchase provided
          none of the credits in the pack have been spent. Once credits are
          consumed for GPU rendering, they are non-refundable except where
          required by applicable law.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          3. Requesting Support
        </h2>
        <p>
          To request an unused-pack refund or report a billing issue, email{" "}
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
