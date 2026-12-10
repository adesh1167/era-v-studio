import { NextResponse } from "next/server";
import { getSystemRuntimeSettings } from "@/lib/systemSettings";

export async function GET() {
  const settings = await getSystemRuntimeSettings();
  return NextResponse.json(
    {
      pauseJobDispatch: settings.pauseJobDispatch,
      maintenanceBanner: settings.maintenanceBanner,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=15",
      },
    }
  );
}
