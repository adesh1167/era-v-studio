import { LandingClient } from "@/components/LandingClient";
import { getServerCouplesExtraCredits } from "@/lib/couplesPricing";

export default function HomePage() {
  const couplesExtraCredits = getServerCouplesExtraCredits();

  return <LandingClient couplesExtraCredits={couplesExtraCredits} />;
}
