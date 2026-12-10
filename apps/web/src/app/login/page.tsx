import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Log In",
  description:
    "Log in to Era V Studio to create Era V Farewell selfies and 1080p Chapter transition videos.",
};

export default function LoginPage() {
  return (
    <section className="px-4 py-16 sm:px-6 sm:py-24">
      <AuthForm mode="login" />
    </section>
  );
}
