import type { SystemRuntimeSettings } from "@retro-studio/shared";
import { toIsoString } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";

const SETTINGS_CACHE_TTL_MS = 30_000;

const DEFAULT_SYSTEM_SETTINGS: SystemRuntimeSettings = {
  pauseJobDispatch: false,
  maintenanceBanner: null,
  updatedBy: null,
  updatedAt: null,
};

let cachedSettings: {
  value: SystemRuntimeSettings;
  expiresAtMs: number;
} | null = null;

export function invalidateSystemSettingsCache(): void {
  cachedSettings = null;
}

export async function getSystemRuntimeSettings(opts?: {
  bypassCache?: boolean;
}): Promise<SystemRuntimeSettings> {
  const nowMs = Date.now();
  if (!opts?.bypassCache && cachedSettings && nowMs < cachedSettings.expiresAtMs) {
    return cachedSettings.value;
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection("system_config").doc("runtime").get();
    if (!snap.exists) {
      cachedSettings = {
        value: DEFAULT_SYSTEM_SETTINGS,
        expiresAtMs: nowMs + SETTINGS_CACHE_TTL_MS,
      };
      return DEFAULT_SYSTEM_SETTINGS;
    }

    const data = snap.data() ?? {};
    const banner =
      typeof data.maintenanceBanner === "string" && data.maintenanceBanner.trim()
        ? data.maintenanceBanner.trim()
        : null;

    const value: SystemRuntimeSettings = {
      pauseJobDispatch: Boolean(data.pauseJobDispatch),
      maintenanceBanner: banner,
      updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
      updatedAt: toIsoString(data.updatedAt) || null,
    };

    cachedSettings = {
      value,
      expiresAtMs: nowMs + SETTINGS_CACHE_TTL_MS,
    };
    return value;
  } catch (error) {
    console.warn("[systemSettings] Failed to read system_config/runtime:", error);
    return cachedSettings?.value ?? DEFAULT_SYSTEM_SETTINGS;
  }
}
