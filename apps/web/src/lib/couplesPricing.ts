import { parseCouplesModeExtraCredits } from "@retro-studio/shared";

export function getServerCouplesExtraCredits(): number {
  return parseCouplesModeExtraCredits(
    process.env.COUPLES_MODE_EXTRA_CREDITS ??
      process.env.NEXT_PUBLIC_COUPLES_MODE_EXTRA_CREDITS
  );
}

export function getClientCouplesExtraCredits(serverOverride?: number): number {
  if (typeof serverOverride === "number" && Number.isFinite(serverOverride)) {
    return parseCouplesModeExtraCredits(serverOverride);
  }
  return parseCouplesModeExtraCredits(
    process.env.NEXT_PUBLIC_COUPLES_MODE_EXTRA_CREDITS
  );
}
