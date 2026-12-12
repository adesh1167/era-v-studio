import { NextResponse } from "next/server";
import { getDynamicTemplates } from "@/lib/templateCatalog";

export async function GET() {
  const templates = await getDynamicTemplates({ includeNonLive: false });
  return NextResponse.json(
    { templates },
    {
      headers: {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
      },
    }
  );
}
