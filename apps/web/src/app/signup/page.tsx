import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Sign Up",
  description:
    "Create an Era V Studio account and turn your selfies into West Coast Era V Farewell tribute art.",
};

export default function SignupPage() {
  return (
    <section className="px-4 py-16 sm:px-6 sm:py-24">
      <AuthForm mode="signup" />
    </section>
  );
}
