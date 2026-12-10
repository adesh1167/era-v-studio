import { NextRequest, NextResponse } from "next/server";
import type { AdminMeResponse } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const payload: AdminMeResponse = auth.admin;
  return NextResponse.json(payload);
}
