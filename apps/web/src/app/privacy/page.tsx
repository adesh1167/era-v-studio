import type { Metadata } from "next";
import { LegalDocument } from "@/components/ui";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for Era V Studio.",
};

export default function PrivacyPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@yourdomain.com";

  return (
    <LegalDocument title="PRIVACY POLICY">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          1. Data We Collect
        </h2>
        <p>
          We collect your account email, authentication identifier, credit
          transaction records, and the selfie images you upload solely to
          provide AI generation and Media Vault delivery.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. Media Retention &amp; Auto-Deletion
        </h2>
        <p>
          Raw uploaded selfies are stored in Cloudflare R2 and automatically
          deleted after 24 hours. Generated portraits and 1080p videos remain
          available in your Media Vault for 14 days before automatic expiration.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">3. Payments</h2>
        <p>
          Payments are processed securely by Polar.sh (USD) and Paystack (NGN).
          We do not store your credit card numbers on our servers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">4. Contact</h2>
        <p>
          To request account or data deletion, contact{" "}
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
