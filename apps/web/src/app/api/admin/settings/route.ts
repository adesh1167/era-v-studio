import { NextRequest, NextResponse } from "next/server";
import { SystemRuntimeSettingsUpdateSchema } from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  getSystemRuntimeSettings,
  invalidateSystemSettingsCache,
} from "@/lib/systemSettings";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const settings = await getSystemRuntimeSettings({ bypassCache: true });
  return NextResponse.json({ settings });
}

export async function PUT(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin"]);
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = SystemRuntimeSettingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid settings payload." },
      { status: 400 }
    );
  }

  const { pauseJobDispatch, maintenanceBanner, reason } = parsed.data;
  const normalizedBanner =
    maintenanceBanner && maintenanceBanner.trim().length > 0
      ? maintenanceBanner.trim()
      : null;

  try {
    const previous = await getSystemRuntimeSettings({ bypassCache: true });
    const nowIso = new Date().toISOString();
    const db = getAdminDb();

    const nextSettings = {
      pauseJobDispatch,
      maintenanceBanner: normalizedBanner,
      updatedBy: auth.admin.email,
      updatedAt: nowIso,
    };

    await db
      .collection("system_config")
      .doc("runtime")
      .set(nextSettings, { merge: true });

    invalidateSystemSettingsCache();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "settings.update",
      targetType: "settings",
      targetId: "runtime",
      reason,
      before: {
        pauseJobDispatch: previous.pauseJobDispatch,
        maintenanceBanner: previous.maintenanceBanner,
      },
      after: {
        pauseJobDispatch: nextSettings.pauseJobDispatch,
        maintenanceBanner: nextSettings.maintenanceBanner,
      },
    });

    return NextResponse.json({ settings: nextSettings });
  } catch (error) {
    console.error("[admin/settings] Failed to update runtime settings:", error);
    return NextResponse.json(
      { error: "Unable to update runtime settings." },
      { status: 500 }
    );
  }
}
