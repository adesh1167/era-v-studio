import { NextResponse } from "next/server";
import { getDynamicShowcaseItems } from "@/lib/showcaseCatalog";

export async function GET() {
  const items = await getDynamicShowcaseItems({ includeNonLive: false });
  return NextResponse.json(
    { items },
    {
      headers: {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
      },
    }
  );
}
