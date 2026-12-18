import type { Metadata } from "next";
import { ContactClient } from "@/components/ContactClient";

export const metadata: Metadata = {
  title: "Support",
  description:
    "Track your recent support tickets or reach the Era V Studio support team for help with credits, generations, Media Vault downloads, or account questions.",
};

export default function SupportPage() {
  return <ContactClient />;
}
