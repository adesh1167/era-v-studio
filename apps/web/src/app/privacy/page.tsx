import type { Metadata } from "next";
import { LegalDocument } from "@/components/ui";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for Era V Studio.",
};

export default function PrivacyPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@eravstudio.com";

  return (
    <LegalDocument title="PRIVACY POLICY">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          1. What we collect
        </h2>
        <p>
          We collect your email, your sign-in ID, your credit purchases
          and the selfies you upload. We use them only to make your
          photos and videos and keep them in your vault.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          2. How long we keep your files
        </h2>
        <p>
          Your uploaded selfies are deleted automatically after 24 hours.
          Your finished photos and 1080p videos stay in your vault for 14 days,
          then they are deleted.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">3. Payments</h2>
        <p>
          Payments are handled by Polar.sh (USD) and Paystack (NGN).
          We never store your card number.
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
