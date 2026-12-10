import { getCreditPackById, type CreditPack } from "@retro-studio/shared";

export function getAppBaseUrl(req?: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (req?.url) {
    try {
      return new URL(req.url).origin;
    } catch {
      // Fallback below
    }
  }
  return "http://localhost:3000";
}

export function getPolarEnvironment(): "sandbox" | "production" {
  return process.env.POLAR_ENV === "production" ? "production" : "sandbox";
}

export function getPolarProductIdForPack(
  packId: CreditPack["id"]
): string | undefined {
  switch (packId) {
    case "starter":
      return process.env.POLAR_PRODUCT_ID_STARTER?.trim() || undefined;
    case "creator":
      return process.env.POLAR_PRODUCT_ID_CREATOR?.trim() || undefined;
    case "legend":
      return process.env.POLAR_PRODUCT_ID_LEGEND?.trim() || undefined;
  }
}

export function getPackByPolarProductId(
  productId: string | null | undefined
): CreditPack | undefined {
  const normalized = productId?.trim();
  if (!normalized) {
    return undefined;
  }

  const pairs: Array<[CreditPack["id"], string | undefined]> = [
    ["starter", process.env.POLAR_PRODUCT_ID_STARTER?.trim()],
    ["creator", process.env.POLAR_PRODUCT_ID_CREATOR?.trim()],
    ["legend", process.env.POLAR_PRODUCT_ID_LEGEND?.trim()],
  ];

  for (const [packId, envProductId] of pairs) {
    if (envProductId && envProductId === normalized) {
      return getCreditPackById(packId);
    }
  }

  return undefined;
}
