"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Loader2,
  Lock,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  GAME_WORLDS,
  TemplateAssetAnnotationSchema,
  getTemplatePlacementConfig,
  type AdminTemplateDetailResponse,
  type AdminTemplateUploadSlot,
  type CharacterPlacementAction,
  type GameWorldId,
  type OutputType,
  type ReplaceableSlotAnnotation,
  TARGET_ASPECT_RATIO_OPTIONS,
  inferAspectRatioFromDimensions,
  type TargetAspectRatio,
  type TemplateAnnotationEntry,
  type TemplateAssetAnnotation,
  type TemplateCategory,
  type TemplateFormatTag,
  type TemplateMode,
  type TemplatePlacementSupport,
  type TemplatePublishStatus,
  type TemplateStyle,
} from "@retro-studio/shared";
import { Alert, Badge, Button, ButtonLink, Card } from "@/components/ui";
import { FaceTargetPicker } from "@/components/FaceTargetPicker";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { getTemplateAssetForTemplate } from "@/lib/assets";

type StagedRole = "base" | "destination";

interface StagedMediaEntry {
  key: string;
  previewUrl: string;
  stagedAt: number;
}

type StagedMediaMap = Partial<Record<StagedRole, StagedMediaEntry>>;

const STAGED_MEDIA_TTL_MS = 24 * 60 * 60 * 1000;

function getStagedStorageKey(templateId: string): string {
  return `admin-template-staged:${templateId}`;
}

function readStoredStagedMedia(templateId: string): StagedMediaMap {
  if (typeof window === "undefined" || !templateId) return {};
  try {
    const raw = window.localStorage.getItem(getStagedStorageKey(templateId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const now = Date.now();
    const result: StagedMediaMap = {};
    for (const role of ["base", "destination"] as const) {
      const entry = parsed[role] as Partial<StagedMediaEntry> | undefined;
      if (
        entry &&
        typeof entry.key === "string" &&
        typeof entry.previewUrl === "string" &&
        /^https?:\/\//.test(entry.previewUrl) &&
        typeof entry.stagedAt === "number" &&
        now - entry.stagedAt < STAGED_MEDIA_TTL_MS
      ) {
        result[role] = {
          key: entry.key,
          previewUrl: entry.previewUrl,
          stagedAt: entry.stagedAt,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeStoredStagedMedia(
  templateId: string,
  next: StagedMediaMap
): void {
  if (typeof window === "undefined" || !templateId) return;
  try {
    const persistable: StagedMediaMap = {};
    for (const role of ["base", "destination"] as const) {
      const entry = next[role];
      if (entry && /^https?:\/\//.test(entry.previewUrl)) {
        persistable[role] = entry;
      }
    }
    if (Object.keys(persistable).length === 0) {
      window.localStorage.removeItem(getStagedStorageKey(templateId));
    } else {
      window.localStorage.setItem(
        getStagedStorageKey(templateId),
        JSON.stringify(persistable)
      );
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function AdminTemplateEditorClient() {
  const params = useParams<{ id: string }>();
  const templateId = params?.id ?? "";
  const { admin, adminFetch } = useAdmin();
  const canManageTemplates = Boolean(admin?.permissions.canManageTemplates);

  const [detail, setDetail] = useState<AdminTemplateDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable metadata fields
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [worldId, setWorldId] = useState<GameWorldId>("west-coast-heist");
  const [category, setCategory] = useState<TemplateCategory>("squad");
  const [badge, setBadge] = useState("");
  const [eraTag, setEraTag] = useState("");
  const [formatTag, setFormatTag] =
    useState<TemplateFormatTag>("Selfie & Video");
  const [recommendedOutput, setRecommendedOutput] =
    useState<OutputType>("selfie_pack");
  const [status, setStatus] = useState<TemplatePublishStatus>("live");
  const [supportsCouplesMode, setSupportsCouplesMode] = useState(false);
  const [placementSupport, setPlacementSupport] =
    useState<TemplatePlacementSupport>("replace");
  const [defaultPlacementAction, setDefaultPlacementAction] =
    useState<CharacterPlacementAction>("replace");
  const [sortOrder, setSortOrder] = useState("0");
  const [gradientFrom, setGradientFrom] = useState("#F59E0B");
  const [gradientTo, setGradientTo] = useState("#F43F5E");
  const [accentHex, setAccentHex] = useState("#F59E0B");
  const [imagePrompt, setImagePrompt] = useState("");
  const [videoMotionPrompt, setVideoMotionPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");

  // Annotation state
  const [annotations, setAnnotations] = useState<TemplateAnnotationEntry>({});
  const [activeRole, setActiveRole] = useState<"base" | "destination">("base");
  const [jsonEditorOpen, setJsonEditorOpen] = useState(false);
  const [rawAnnotationJson, setRawAnnotationJson] = useState("");
  const [forceOverwriteLocked, setForceOverwriteLocked] = useState(false);

  // Uploads & staging R2 keys + previews for base / destination
  const [uploadingSlot, setUploadingSlot] =
    useState<AdminTemplateUploadSlot | null>(null);
  const [stagedMedia, setStagedMedia] = useState<StagedMediaMap>({});
  const [localUploadPreviews, setLocalUploadPreviews] = useState<
    Partial<Record<AdminTemplateUploadSlot, string>>
  >({});
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const [annotatingRole, setAnnotatingRole] = useState<
    "base" | "destination" | null
  >(null);

  const revokeObjectUrl = useCallback((url: string | undefined) => {
    if (!url || !url.startsWith("blob:")) return;
    if (objectUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(url);
    }
  }, []);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  // Save dialog
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveReason, setSaveReason] = useState("");
  const [saving, setSaving] = useState(false);

  const hydrateFromDetail = useCallback((res: AdminTemplateDetailResponse) => {
    setDetail(res);
    const t = res.template;
    setName(t.name);
    setTagline(t.tagline);
    setDescription(t.description);
    setWorldId(t.worldId);
    setCategory(t.category);
    setBadge(t.badge);
    setEraTag(t.eraTag);
    setFormatTag(t.formatTag);
    setRecommendedOutput(t.recommendedOutput);
    setStatus(t.status ?? "live");
    setSupportsCouplesMode(Boolean(t.supportsCouplesMode));
    const resolvedPlacement = getTemplatePlacementConfig(t);
    setPlacementSupport(resolvedPlacement.support);
    setDefaultPlacementAction(resolvedPlacement.defaultAction);
    setSortOrder(String(t.sortOrder ?? 0));
    setGradientFrom(t.gradientFrom);
    setGradientTo(t.gradientTo);
    setAccentHex(t.accentHex);
    setImagePrompt(t.imagePrompt);
    setVideoMotionPrompt(t.videoMotionPrompt);
    setNegativePrompt(t.negativePrompt);
    setAnnotations(res.annotations ?? {});
    const initialRoleAnn = res.annotations?.base;
    setRawAnnotationJson(
      initialRoleAnn ? JSON.stringify(initialRoleAnn, null, 2) : ""
    );
  }, []);

  const loadDetail = useCallback(async () => {
    if (!canManageTemplates || !templateId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<AdminTemplateDetailResponse>(
        `/api/admin/templates/${encodeURIComponent(templateId)}`
      );
      hydrateFromDetail(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load template."
      );
    } finally {
      setLoading(false);
    }
  }, [adminFetch, canManageTemplates, hydrateFromDetail, templateId]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!canManageTemplates || !templateId) {
        await Promise.resolve();
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await adminFetch<AdminTemplateDetailResponse>(
          `/api/admin/templates/${encodeURIComponent(templateId)}`
        );
        if (cancelled) return;
        hydrateFromDetail(res);
        setStagedMedia(readStoredStagedMedia(templateId));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load template."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [adminFetch, canManageTemplates, hydrateFromDetail, templateId]);

  const currentRoleAnnotation: TemplateAssetAnnotation | undefined =
    annotations[activeRole];

  const switchRoleTab = (role: "base" | "destination") => {
    setActiveRole(role);
    const ann = annotations[role];
    setRawAnnotationJson(ann ? JSON.stringify(ann, null, 2) : "");
  };

  const updateCurrentRoleAnnotation = (
    updater: (prev: TemplateAssetAnnotation) => TemplateAssetAnnotation
  ) => {
    setAnnotations((prev) => {
      const current = prev[activeRole];
      if (!current) return prev;
      const updated = updater(current);
      setRawAnnotationJson(JSON.stringify(updated, null, 2));
      return {
        ...prev,
        [activeRole]: updated,
      };
    });
  };

  const handleUploadFile = async (
    slot: AdminTemplateUploadSlot,
    file: File | null
  ) => {
    if (!file) return;
    const localObjectUrl = URL.createObjectURL(file);
    objectUrlsRef.current.add(localObjectUrl);
    setLocalUploadPreviews((prev) => {
      if (prev[slot]) {
        revokeObjectUrl(prev[slot]);
      }
      return { ...prev, [slot]: localObjectUrl };
    });
    setUploadingSlot(slot);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("slot", slot);
      fd.append("file", file);

      const res = await adminFetch<{
        slot: AdminTemplateUploadSlot;
        key: string;
        publicUrl: string;
      }>(`/api/admin/templates/${encodeURIComponent(templateId)}/upload-url`, {
        method: "POST",
        body: fd,
      });

      if (slot === "base" || slot === "destination") {
        const hasRemoteUrl = /^https?:\/\//.test(res.publicUrl);
        const nextPreviewUrl = hasRemoteUrl ? res.publicUrl : localObjectUrl;
        setStagedMedia((prev) => {
          const oldUrl = prev[slot]?.previewUrl;
          if (oldUrl && oldUrl !== nextPreviewUrl) {
            revokeObjectUrl(oldUrl);
          }
          const next: StagedMediaMap = {
            ...prev,
            [slot]: {
              key: res.key,
              previewUrl: nextPreviewUrl,
              stagedAt: Date.now(),
            },
          };
          writeStoredStagedMedia(templateId, next);
          return next;
        });
        setLocalUploadPreviews((prev) => {
          const next = { ...prev };
          delete next[slot];
          return next;
        });
        if (hasRemoteUrl) {
          revokeObjectUrl(localObjectUrl);
        }
        setActiveRole(slot);
        setNotice(
          `Uploaded ${slot} source to R2 staging (${res.key}). Preview updated. Click "Run Gemini Vision Annotation (${slot})" to normalize & annotate this uploaded image.`
        );
      } else {
        setNotice(
          `Uploaded ${slot} directly to R2 and updated template preview.`
        );
        await loadDetail();
        setLocalUploadPreviews((prev) => {
          const next = { ...prev };
          delete next[slot];
          return next;
        });
        revokeObjectUrl(localObjectUrl);
      }
    } catch (err) {
      setLocalUploadPreviews((prev) => {
        const next = { ...prev };
        delete next[slot];
        return next;
      });
      revokeObjectUrl(localObjectUrl);
      setError(
        err instanceof Error ? err.message : "Media upload failed."
      );
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleRunAnnotation = async (role: "base" | "destination") => {
    setAnnotatingRole(role);
    setError(null);
    setNotice(null);
    try {
      const sourceR2Key = stagedMedia[role]?.key;
      const res = await adminFetch<{
        annotation: TemplateAssetAnnotation;
      }>(`/api/admin/templates/${encodeURIComponent(templateId)}/annotate`, {
        method: "POST",
        body: JSON.stringify({
          role,
          ...(sourceR2Key ? { sourceR2Key } : {}),
          force: forceOverwriteLocked,
          reason: `Gemini Vision annotation for ${templateId}/${role}`,
        }),
      });

      setAnnotations((prev) => ({
        ...prev,
        [role]: res.annotation,
      }));
      setActiveRole(role);
      setRawAnnotationJson(JSON.stringify(res.annotation, null, 2));
      setStagedMedia((prev) => {
        revokeObjectUrl(prev[role]?.previewUrl);
        const next: StagedMediaMap = { ...prev };
        delete next[role];
        writeStoredStagedMedia(templateId, next);
        return next;
      });
      setNotice(
        `Annotated ${templateId}/${role} (${res.annotation.aspectRatio}, mode=${res.annotation.mode}) and synced R2 manifest.`
      );
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gemini Vision annotation failed."
      );
    } finally {
      setAnnotatingRole(null);
    }
  };

  const handleApplyRawJson = () => {
    setError(null);
    try {
      const parsed = TemplateAssetAnnotationSchema.parse(
        JSON.parse(rawAnnotationJson)
      );
      setAnnotations((prev) => ({
        ...prev,
        [activeRole]: parsed,
      }));
      setNotice(
        "Validated & applied raw JSON annotation edits locally. Click Save & Publish to persist to R2."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `Invalid annotation JSON: ${err.message}`
          : "Invalid annotation JSON."
      );
    }
  };

  const handleSaveAll = async () => {
    if (saveReason.trim().length < 3) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch<AdminTemplateDetailResponse>(
        `/api/admin/templates/${encodeURIComponent(templateId)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            name: name.trim(),
            tagline: tagline.trim(),
            description: description.trim(),
            worldId,
            category,
            badge: badge.trim(),
            eraTag: eraTag.trim(),
            formatTag,
            recommendedOutput,
            status,
            supportsCouplesMode,
            placementSupport,
            defaultPlacementAction:
              placementSupport === "add"
                ? "add"
                : placementSupport === "replace"
                  ? "replace"
                  : defaultPlacementAction,
            sortOrder: Number.parseInt(sortOrder, 10) || 0,
            gradientFrom,
            gradientTo,
            accentHex,
            imagePrompt: imagePrompt.trim(),
            videoMotionPrompt: videoMotionPrompt.trim(),
            negativePrompt: negativePrompt.trim(),
            ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
            reason: saveReason.trim(),
          }),
        }
      );
      hydrateFromDetail(res);
      setSaveDialogOpen(false);
      setSaveReason("");
      setNotice(
        "Saved template metadata & annotations to Firestore and R2. Web & Worker caches invalidated."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save template."
      );
    } finally {
      setSaving(false);
    }
  };

  if (!canManageTemplates) {
    return (
      <Alert variant="error">
        Content Editor or Super Admin role required to edit templates.
      </Alert>
    );
  }

  if (loading) {
    return (
      <Card variant="panel" className="flex items-center gap-3 py-12">
        <Loader2
          className="h-5 w-5 animate-spin text-primary"
          aria-hidden="true"
        />
        <span className="font-mono text-xs text-muted uppercase">
          Loading Template Studio...
        </span>
      </Card>
    );
  }

  if (!detail) {
    return (
      <Card variant="panel" className="space-y-4 py-10 text-center">
        <Alert variant="error">{error || "Template not found."}</Alert>
        <ButtonLink href="/admin/templates" variant="secondary" size="sm">
          Back to Templates
        </ButtonLink>
      </Card>
    );
  }

  const previewAsset = getTemplateAssetForTemplate(detail.template);
  const compliance = currentRoleAnnotation?.complianceFlags;
  const hasComplianceFlag = Boolean(
    compliance?.hasVisibleLogoOrText ||
      compliance?.hasWatermark ||
      compliance?.hasVisibleWeapon
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/admin/templates" variant="secondary" size="xs">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>All Templates</span>
          </ButtonLink>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl tracking-wider uppercase">
                {detail.template.name}
              </h2>
              <Badge
                variant={
                  status === "live"
                    ? "success"
                    : status === "draft"
                      ? "primary-outline"
                      : "neutral"
                }
                size="xs"
              >
                {status}
              </Badge>
            </div>
            <p className="font-mono text-xs text-muted">{templateId}</p>
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setSaveReason("");
            setSaveDialogOpen(true);
          }}
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save &amp; Publish</span>
        </Button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* R2 Media Slots */}
      <Card variant="panel" padding="lg" className="space-y-4">
        <div>
          <h3 className="font-display text-xl tracking-wider uppercase">
            R2 Media Assets
          </h3>
          <p className="text-xs text-muted">
            Upload Website UI previews directly to R2, or upload high-res{" "}
            <code>base</code> / <code>destination</code> masters to normalize to{" "}
            <code>&lt;= 1 MP</code> WebP and annotate with Gemini Vision.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {(
            [
              {
                slot: "preview" as const,
                label: "Web Preview Image",
                accept: "image/jpeg,image/png,image/webp",
                previewUrl: localUploadPreviews.preview ?? previewAsset.imageSrc,
                isVideo: false,
              },
              {
                slot: "preview_video" as const,
                label: "Web Preview Video (MP4)",
                accept: "video/mp4",
                previewUrl:
                  localUploadPreviews.preview_video ?? previewAsset.videoSrc,
                isVideo: true,
              },
              {
                slot: "base" as const,
                label: "AI Master Base (@image1)",
                accept: "image/jpeg,image/png,image/webp",
                previewUrl:
                  localUploadPreviews.base ??
                  stagedMedia.base?.previewUrl ??
                  annotations.base?.r2Url,
                isVideo: false,
              },
              {
                slot: "destination" as const,
                label: "Transition Destination",
                accept: "image/jpeg,image/png,image/webp",
                previewUrl:
                  localUploadPreviews.destination ??
                  stagedMedia.destination?.previewUrl ??
                  annotations.destination?.r2Url,
                isVideo: false,
              },
            ] as const
          ).map((item) => {
            const busy = uploadingSlot === item.slot;
            const hasStaged =
              (item.slot === "base" && Boolean(stagedMedia.base)) ||
              (item.slot === "destination" && Boolean(stagedMedia.destination));

            return (
              <div
                key={item.slot}
                className="flex flex-col justify-between gap-3 rounded-xl border border-foreground/10 bg-background/70 p-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-foreground uppercase">
                      {item.label}
                    </span>
                    {hasStaged ? (
                      <Badge variant="primary-outline" size="xs">
                        Staged
                      </Badge>
                    ) : null}
                  </div>
                  <div className="aspect-[4/3] overflow-hidden rounded-lg border border-foreground/10 bg-surface">
                    {item.previewUrl ? (
                      item.isVideo ? (
                        <video
                          key={item.previewUrl}
                          src={item.previewUrl}
                          muted
                          loop
                          playsInline
                          controls
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <img
                          key={item.previewUrl}
                          src={item.previewUrl}
                          alt={item.label}
                          className="h-full w-full object-cover"
                        />
                      )
                    ) : (
                      <div className="flex h-full items-center justify-center font-mono text-[10px] text-muted">
                        EMPTY SLOT
                      </div>
                    )}
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-foreground/15 bg-foreground/5 px-3 py-2 text-xs font-semibold tracking-wider text-foreground uppercase transition hover:bg-foreground/10">
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{busy ? "Uploading..." : "Upload File"}</span>
                  <input
                    type="file"
                    accept={item.accept}
                    disabled={busy}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      void handleUploadFile(item.slot, file);
                    }}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Gemini Vision Annotation & Compliance Editor */}
      <Card variant="panel" padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl tracking-wider uppercase">
              Gemini Vision Annotations ({activeRole})
            </h3>
            <p className="text-xs text-muted">
              Analyze a staged or existing R2 master via the Cloud Run Worker,
              review compliance flags, or hand-tune slots and lock them.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["base", "destination"] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => switchRoleTab(role)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tracking-wider uppercase transition ${
                  activeRole === role
                    ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                    : "border-foreground/10 bg-background/60 text-muted-soft hover:text-foreground"
                }`}
              >
                {role}
                {annotations[role] ? " ✓" : ""}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-foreground/10 bg-background/70 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="sm"
              disabled={annotatingRole !== null || uploadingSlot === activeRole}
              onClick={() => void handleRunAnnotation(activeRole)}
            >
              {annotatingRole === activeRole ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {annotatingRole === activeRole
                  ? "Annotating via Worker..."
                  : stagedMedia[activeRole]
                    ? `Run Gemini Vision Annotation on Staged ${activeRole}`
                    : `Run Gemini Vision Annotation (${activeRole})`}
              </span>
            </Button>

            {stagedMedia[activeRole] ? (
              <Badge variant="primary-outline" size="xs">
                Target: Newly uploaded {activeRole}
              </Badge>
            ) : null}

            {currentRoleAnnotation?.locked ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-soft">
                <input
                  type="checkbox"
                  checked={forceOverwriteLocked}
                  onChange={(e) => setForceOverwriteLocked(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>Force overwrite locked annotation</span>
              </label>
            ) : null}
          </div>

          {currentRoleAnnotation ? (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={Boolean(currentRoleAnnotation.locked)}
                  onChange={(e) =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      locked: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-primary"
                />
                <Lock className="h-3.5 w-3.5 text-primary" />
                <span>Lock Annotation</span>
              </label>

              <Button
                variant="secondary"
                size="xs"
                onClick={() => setJsonEditorOpen((prev) => !prev)}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{jsonEditorOpen ? "Structured View" : "Raw JSON"}</span>
              </Button>
            </div>
          ) : null}
        </div>

        {hasComplianceFlag && compliance ? (
          <Alert variant="error">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-bold uppercase">
                  Compliance Warning Detected
                </div>
                <p className="mt-0.5 text-xs">
                  Flags:{" "}
                  {[
                    compliance.hasVisibleLogoOrText && "Visible Logo/Text",
                    compliance.hasWatermark && "Watermark",
                    compliance.hasVisibleWeapon && "Visible Weapon Prop",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  {compliance.notes ? `: ${compliance.notes}` : ""}
                </p>
              </div>
            </div>
          </Alert>
        ) : currentRoleAnnotation ? (
          <div className="flex items-center gap-2 rounded-xl border border-success-soft/30 bg-success/10 px-3 py-2 text-xs text-success-pale">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Compliance clear ({currentRoleAnnotation.width}x
              {currentRoleAnnotation.height}, {currentRoleAnnotation.aspectRatio}
              )
            </span>
          </div>
        ) : null}

        {!currentRoleAnnotation ? (
          <p className="py-6 text-center text-xs text-muted">
            No {activeRole} annotation yet. Upload a {activeRole} image above
            and click &ldquo;Run Gemini Vision Annotation&rdquo;.
          </p>
        ) : jsonEditorOpen ? (
          <div className="space-y-3">
            <textarea
              rows={16}
              value={rawAnnotationJson}
              onChange={(e) => setRawAnnotationJson(e.target.value)}
              className="w-full rounded-xl border border-foreground/15 bg-background p-3 font-mono text-xs text-foreground"
            />
            <div className="flex justify-end">
              <Button
                variant="accent-outline"
                size="xs"
                onClick={handleApplyRawJson}
              >
                Validate &amp; Apply JSON
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="block font-mono text-[11px] text-muted-soft uppercase">
                  Mode
                </label>
                <select
                  value={currentRoleAnnotation.mode}
                  onChange={(e) => {
                    const nextMode = e.target.value as TemplateMode;
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      mode: nextMode,
                    }));
                    if (activeRole === "base" && nextMode === "duo_swap") {
                      setSupportsCouplesMode(true);
                    }
                  }}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="solo_swap">solo_swap (Replace 1 Lead)</option>
                  <option value="duo_swap">duo_swap (Replace 2 Leads)</option>
                  <option value="group_insert">
                    group_insert (Add Beside Fixed Crew)
                  </option>
                  <option value="world_destination">
                    world_destination (Scenery Only)
                  </option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block font-mono text-[11px] text-muted-soft uppercase">
                  Style
                </label>
                <select
                  value={currentRoleAnnotation.style}
                  onChange={(e) =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      style: e.target.value as TemplateStyle,
                    }))
                  }
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="stylized_game_art">stylized_game_art</option>
                  <option value="photorealistic">photorealistic</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block font-mono text-[11px] text-muted-soft uppercase">
                  Aspect Ratio
                </label>
                <select
                  value={currentRoleAnnotation.aspectRatio}
                  onChange={(e) =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      aspectRatio: e.target.value as TargetAspectRatio,
                    }))
                  }
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                >
                  {TARGET_ASPECT_RATIO_OPTIONS.map((opt) => {
                    const label =
                      opt.value === "auto" &&
                      currentRoleAnnotation.width > 0 &&
                      currentRoleAnnotation.height > 0
                        ? `Match Base Image (Default, ~${inferAspectRatioFromDimensions(
                            currentRoleAnnotation.width,
                            currentRoleAnnotation.height
                          )})`
                        : opt.label;
                    return (
                      <option key={opt.value} value={opt.value}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block font-mono text-[11px] text-muted-soft uppercase">
                Scene Summary
              </label>
              <textarea
                rows={2}
                value={currentRoleAnnotation.sceneSummary}
                onChange={(e) =>
                  updateCurrentRoleAnnotation((prev) => ({
                    ...prev,
                    sceneSummary: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block font-mono text-[11px] text-muted-soft uppercase">
                  Lighting &amp; Palette
                </label>
                <textarea
                  rows={2}
                  value={currentRoleAnnotation.lightingAndPalette}
                  onChange={(e) =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      lightingAndPalette: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-mono text-[11px] text-muted-soft uppercase">
                  Fixed Elements (1 per line)
                </label>
                <textarea
                  rows={2}
                  value={currentRoleAnnotation.fixedElements.join("\n")}
                  onChange={(e) =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      fixedElements: e.target.value
                        .split("\n")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            {currentRoleAnnotation.role === "base" &&
            (currentRoleAnnotation.detectedFaces?.length ?? 0) > 0 &&
            currentRoleAnnotation.r2Url ? (
              <div className="space-y-2 rounded-xl border border-foreground/10 bg-background/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-muted-soft uppercase">
                    Detected Face Targets
                  </span>
                  <Badge variant="primary-outline" size="xs">
                    {currentRoleAnnotation.detectedFaces?.length ?? 0} FACES
                  </Badge>
                </div>
                {stagedMedia.base ? (
                  <p className="text-[11px] text-primary-light">
                    Showing face boxes from the previous base image. Run Gemini
                    Vision Annotation to detect faces on your newly staged base
                    image.
                  </p>
                ) : null}
                <div className="max-w-md">
                  <FaceTargetPicker
                    imageUrl={currentRoleAnnotation.r2Url}
                    imageAlt={`${name || templateId} annotated face bounding boxes`}
                    faces={currentRoleAnnotation.detectedFaces ?? []}
                    maxSelections={1}
                    selectedFaceIds={[]}
                    readOnly
                  />
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-muted-soft uppercase">
                  Replaceable Slots (
                  {currentRoleAnnotation.replaceableSlots.length})
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() =>
                    updateCurrentRoleAnnotation((prev) => ({
                      ...prev,
                      replaceableSlots: [
                        ...prev.replaceableSlots,
                        {
                          slotId: "solo",
                          position: "center foreground",
                          clothing: "casual jacket",
                          poseAndExpression: "confident smile",
                          visibleSkinAreas: ["face", "neck"],
                          genderPresentation: "neutral",
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Slot</span>
                </Button>
              </div>

              {currentRoleAnnotation.replaceableSlots.map((slot, idx) => {
                const updateSlot = (
                  patch: Partial<ReplaceableSlotAnnotation>
                ) => {
                  updateCurrentRoleAnnotation((prev) => ({
                    ...prev,
                    replaceableSlots: prev.replaceableSlots.map((s, sIdx) =>
                      sIdx === idx ? { ...s, ...patch } : s
                    ),
                  }));
                };

                return (
                  <div
                    key={`${slot.slotId}-${idx}`}
                    className="grid gap-2.5 rounded-xl border border-foreground/10 bg-background/70 p-3 sm:grid-cols-3"
                  >
                    <select
                      value={slot.slotId}
                      onChange={(e) =>
                        updateSlot({
                          slotId: e.target
                            .value as ReplaceableSlotAnnotation["slotId"],
                        })
                      }
                      className="rounded-lg border border-foreground/15 bg-surface px-2.5 py-1.5 text-xs text-foreground"
                    >
                      <option value="solo">solo</option>
                      <option value="male_lead">male_lead</option>
                      <option value="female_lead">female_lead</option>
                    </select>

                    <select
                      value={slot.genderPresentation}
                      onChange={(e) =>
                        updateSlot({
                          genderPresentation: e.target
                            .value as ReplaceableSlotAnnotation["genderPresentation"],
                        })
                      }
                      className="rounded-lg border border-foreground/15 bg-surface px-2.5 py-1.5 text-xs text-foreground"
                    >
                      <option value="neutral">neutral</option>
                      <option value="male">male</option>
                      <option value="female">female</option>
                    </select>

                    <div className="flex justify-end">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          updateCurrentRoleAnnotation((prev) => ({
                            ...prev,
                            replaceableSlots: prev.replaceableSlots.filter(
                              (_, sIdx) => sIdx !== idx
                            ),
                          }))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Remove</span>
                      </Button>
                    </div>

                    <input
                      type="text"
                      value={slot.position}
                      onChange={(e) =>
                        updateSlot({ position: e.target.value })
                      }
                      placeholder="Position"
                      className="rounded-lg border border-foreground/15 bg-surface px-2.5 py-1.5 text-xs text-foreground"
                    />
                    <input
                      type="text"
                      value={slot.clothing}
                      onChange={(e) =>
                        updateSlot({ clothing: e.target.value })
                      }
                      placeholder="Clothing"
                      className="rounded-lg border border-foreground/15 bg-surface px-2.5 py-1.5 text-xs text-foreground"
                    />
                    <input
                      type="text"
                      value={slot.poseAndExpression}
                      onChange={(e) =>
                        updateSlot({ poseAndExpression: e.target.value })
                      }
                      placeholder="Pose & expression"
                      className="rounded-lg border border-foreground/15 bg-surface px-2.5 py-1.5 text-xs text-foreground"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Template Copy & Prompt Metadata */}
      <Card variant="panel" padding="lg" className="space-y-4">
        <h3 className="font-display text-xl tracking-wider uppercase">
          Template Copy, Routing &amp; Fallback Prompts
        </h3>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Status
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as TemplatePublishStatus)
              }
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="live">live</option>
              <option value="draft">draft</option>
              <option value="archived">archived</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              World
            </label>
            <select
              value={worldId}
              onChange={(e) => setWorldId(e.target.value as GameWorldId)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              {GAME_WORLDS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Recommended Output
            </label>
            <select
              value={recommendedOutput}
              onChange={(e) =>
                setRecommendedOutput(e.target.value as OutputType)
              }
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="selfie_pack">selfie_pack</option>
              <option value="video_5s">video_5s</option>
              <option value="video_10s">video_10s</option>
              <option value="video_30s">video_30s</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Sort Order
            </label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Character Placement Capability
            </label>
            <select
              value={placementSupport}
              onChange={(e) => {
                const next = e.target.value as TemplatePlacementSupport;
                setPlacementSupport(next);
                if (next === "add") {
                  setDefaultPlacementAction("add");
                } else if (next === "replace") {
                  setDefaultPlacementAction("replace");
                }
              }}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="replace">
                Replace Only (Swap existing character in scene)
              </option>
              <option value="add">
                Add Only (Keep all original characters &amp; add customer)
              </option>
              <option value="both">
                Both Allowed (Customer chooses Add or Replace in Studio)
              </option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Default Studio Mode (When Both Allowed)
            </label>
            <select
              value={
                placementSupport === "add"
                  ? "add"
                  : placementSupport === "replace"
                    ? "replace"
                    : defaultPlacementAction
              }
              disabled={placementSupport !== "both"}
              onChange={(e) =>
                setDefaultPlacementAction(
                  e.target.value as CharacterPlacementAction
                )
              }
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground disabled:opacity-50"
            >
              <option value="add">
                Default to &ldquo;Join Scene (Add Me)&rdquo;
              </option>
              <option value="replace">
                Default to &ldquo;Replace Character&rdquo;
              </option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-foreground/10 bg-background/70 p-3.5">
          <input
            type="checkbox"
            checked={supportsCouplesMode}
            onChange={(e) => setSupportsCouplesMode(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary"
          />
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-foreground">
              Enable Couples Mode (<code>duo_both</code>, 2 selfies)
            </div>
            <p className="text-[11px] text-muted">
              Unlocks the Couples Mode pill and 2nd selfie dropzone in Studio.
              Works for both <code>duo_swap</code> (replacing 2 leads) and{" "}
              <code>group_insert</code> (adding a couple beside fixed crew
              members).
            </p>
          </div>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Tagline
            </label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Badge
            </label>
            <input
              type="text"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Era Tag
            </label>
            <input
              type="text"
              value={eraTag}
              onChange={(e) => setEraTag(e.target.value)}
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-mono text-[11px] text-muted-soft uppercase">
              Format Tag
            </label>
            <select
              value={formatTag}
              onChange={(e) =>
                setFormatTag(e.target.value as TemplateFormatTag)
              }
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="Selfie Flagship">Selfie Flagship</option>
              <option value="Video Transition">Video Transition</option>
              <option value="HD Portrait">HD Portrait</option>
              <option value="Selfie & Video">Selfie &amp; Video</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="block font-mono text-[11px] text-muted-soft uppercase">
            Description
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label className="block font-mono text-[11px] text-muted-soft uppercase">
            Fallback Image Prompt
          </label>
          <textarea
            rows={3}
            value={imagePrompt}
            onChange={(e) => setImagePrompt(e.target.value)}
            className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label className="block font-mono text-[11px] text-muted-soft uppercase">
            Fallback Video Motion Prompt
          </label>
          <textarea
            rows={3}
            value={videoMotionPrompt}
            onChange={(e) => setVideoMotionPrompt(e.target.value)}
            className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label className="block font-mono text-[11px] text-muted-soft uppercase">
            Negative Prompt
          </label>
          <input
            type="text"
            value={negativePrompt}
            onChange={(e) => setNegativePrompt(e.target.value)}
            className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
      </Card>

      <AdminDialog
        open={saveDialogOpen}
        onClose={() => setSaveDialogOpen(false)}
        title="Save & Publish Template"
        subtitle={`Updates Firestore templates/${templateId}, syncs R2 templates/manifest.json, and invalidates Web + Worker caches.`}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-foreground/10 bg-background/70 p-3 text-xs space-y-1">
            <div>
              Publish Status:{" "}
              <span className="font-mono font-bold text-primary-light uppercase">
                {status}
              </span>
            </div>
            <div>
              Placement Mode:{" "}
              <span className="font-mono text-muted-soft uppercase">
                {placementSupport}
                {placementSupport === "both"
                  ? ` (default: ${defaultPlacementAction})`
                  : ""}
              </span>
            </div>
            <div>
              Base Annotation:{" "}
              <span className="font-mono text-muted-soft">
                {annotations.base
                  ? `${annotations.base.mode} (${annotations.base.aspectRatio})${annotations.base.locked ? " [LOCKED]" : ""}`
                  : "None"}
              </span>
            </div>
            {stagedMedia.base || stagedMedia.destination ? (
              <div className="pt-1 text-primary-light">
                Note: Staged{" "}
                {[
                  stagedMedia.base && "base",
                  stagedMedia.destination && "destination",
                ]
                  .filter(Boolean)
                  .join(" & ")}{" "}
                upload(s) are normalized &amp; published to R2 when you click
                &ldquo;Run Gemini Vision Annotation&rdquo;.
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="template-save-reason"
              className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
            >
              Audit Reason (Required)
            </label>
            <input
              id="template-save-reason"
              type="text"
              autoFocus
              value={saveReason}
              onChange={(e) => setSaveReason(e.target.value)}
              placeholder="e.g., Updated base artwork & locked couples slots"
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSaveDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={saving || saveReason.trim().length < 3}
              onClick={() => void handleSaveAll()}
            >
              {saving ? "Publishing..." : "Confirm & Publish"}
            </Button>
          </div>
        </div>
      </AdminDialog>
    </div>
  );
}
