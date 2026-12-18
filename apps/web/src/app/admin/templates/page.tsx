"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  GAME_WORLDS,
  getTemplatePlacementConfig,
  type AdminTemplateSummary,
  type GameWorldId,
  type OutputType,
  type TemplateCategory,
  type TemplateFormatTag,
  type TemplatePlacementSupport,
  type TemplatePublishStatus,
} from "@retro-studio/shared";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  PaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { AdminShowcaseManager } from "@/components/admin/AdminShowcaseManager";
import { getTemplateAssetForTemplate } from "@/lib/assets";
import { paginateItems } from "@/lib/pagination";

const TEMPLATES_PAGE_SIZE = 12;

type StatusFilter = "all" | TemplatePublishStatus;

interface TemplatesListResponse {
  templates: AdminTemplateSummary[];
  r2ManifestGeneratedAt: string;
}

export default function AdminTemplatesPage() {
  const router = useRouter();
  const { admin, adminFetch } = useAdmin();
  const canManageTemplates = Boolean(admin?.permissions.canManageTemplates);

  const [templates, setTemplates] = useState<AdminTemplateSummary[]>([]);
  const [manifestDate, setManifestDate] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [worldFilter, setWorldFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Template Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [newTagline, setNewTagline] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newWorldId, setNewWorldId] =
    useState<GameWorldId>("west-coast-heist");
  const [newCategory, setNewCategory] = useState<TemplateCategory>("squad");
  const [newFormatTag, setNewFormatTag] =
    useState<TemplateFormatTag>("Selfie & Video");
  const [newRecommendedOutput, setNewRecommendedOutput] =
    useState<OutputType>("selfie_pack");
  const [newPlacementSupport, setNewPlacementSupport] =
    useState<TemplatePlacementSupport>("replace");
  const [newImagePrompt, setNewImagePrompt] = useState("");
  const [newVideoPrompt, setNewVideoPrompt] = useState("");
  const [creating, setCreating] = useState(false);

  const loadTemplates = useCallback(async () => {
    if (!canManageTemplates) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<TemplatesListResponse>(
        "/api/admin/templates"
      );
      setTemplates(res.templates);
      setManifestDate(res.r2ManifestGeneratedAt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load templates."
      );
    } finally {
      setLoading(false);
    }
  }, [adminFetch, canManageTemplates]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!canManageTemplates) {
        await Promise.resolve();
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await adminFetch<TemplatesListResponse>(
          "/api/admin/templates"
        );
        if (cancelled) return;
        setTemplates(res.templates);
        setManifestDate(res.r2ManifestGeneratedAt);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Unable to load templates."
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
  }, [adminFetch, canManageTemplates]);

  if (!canManageTemplates) {
    return (
      <Card variant="panel" className="space-y-3 py-10 text-center">
        <ShieldAlert
          className="mx-auto h-8 w-8 text-secondary-light"
          aria-hidden="true"
        />
        <h2 className="font-display text-2xl tracking-wider uppercase">
          Content Editor Clearance Required
        </h2>
        <p className="text-xs text-muted">
          Only content_editor and super_admin roles can manage templates and
          annotations.
        </p>
      </Card>
    );
  }

  const q = searchQuery.trim().toLowerCase();
  const filteredTemplates = templates.filter((tpl) => {
    const status = tpl.status ?? "live";
    if (statusFilter !== "all" && status !== statusFilter) {
      return false;
    }
    if (worldFilter !== "all" && tpl.worldId !== worldFilter) {
      return false;
    }
    if (
      q &&
      !tpl.name.toLowerCase().includes(q) &&
      !tpl.id.toLowerCase().includes(q) &&
      !tpl.tagline.toLowerCase().includes(q) &&
      !tpl.worldId.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const paginated = paginateItems(filteredTemplates, page, TEMPLATES_PAGE_SIZE);

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const created = await adminFetch<{ template: { id: string } }>(
        "/api/admin/templates",
        {
          method: "POST",
          body: JSON.stringify({
            id: newId.trim().toLowerCase(),
            worldId: newWorldId,
            name: newName.trim(),
            tagline: newTagline.trim(),
            description: newDescription.trim(),
            category: newCategory,
            formatTag: newFormatTag,
            recommendedOutput: newRecommendedOutput,
            placementSupport: newPlacementSupport,
            defaultPlacementAction:
              newPlacementSupport === "replace" ? "replace" : "add",
            imagePrompt: newImagePrompt.trim(),
            videoMotionPrompt: newVideoPrompt.trim(),
            status: "draft",
            reason: "Created new template via Admin CMS",
          }),
        }
      );
      setCreateOpen(false);
      router.push(`/admin/templates/${encodeURIComponent(created.template.id)}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create template."
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl tracking-wider uppercase">
            Dynamic Template CMS &amp; R2 Annotations
          </h2>
          <p className="text-xs text-muted">
            Manage scenes, upload preview/master media to R2, run single-template
            Gemini Vision annotations, and publish without rebuilding.
          </p>
          {manifestDate ? (
            <p className="mt-0.5 font-mono text-[10px] text-subtle">
              Manifest synced: {new Date(manifestDate).toLocaleString()}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="#tiktok-showcase"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-foreground/15 bg-surface px-3 font-mono text-[11px] font-semibold tracking-wider text-muted-soft uppercase transition hover:border-primary-soft/50 hover:text-primary-light"
          >
            TikTok Showcase
          </a>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => void loadTemplates()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
          <Button
            variant="primary"
            size="xs"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Template</span>
          </Button>
        </div>
      </div>

      <div className="no-scrollbar flex flex-nowrap items-center justify-between gap-2 overflow-x-auto">
        <div className="flex flex-nowrap items-center gap-2">
          {(["all", "live", "draft", "archived"] as StatusFilter[]).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold tracking-wider whitespace-nowrap uppercase transition ${
                  statusFilter === st
                    ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                    : "border-foreground/10 bg-surface text-muted-soft hover:border-foreground/25 hover:text-foreground"
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>

        <div className="flex flex-nowrap items-center gap-2">
          <div className="relative shrink-0">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search templates..."
              aria-label="Search templates"
              className="h-9 w-48 rounded-xl border border-foreground/15 bg-surface pr-3 pl-8 text-xs text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:w-56"
            />
          </div>
          <select
            aria-label="Filter by game world"
            value={worldFilter}
            onChange={(e) => {
              setWorldFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3 text-xs text-foreground"
          >
            <option value="all">All Worlds</option>
            {GAME_WORLDS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {loading ? (
        <Card variant="panel" className="py-10 text-center text-xs text-muted">
          Loading dynamic template catalog...
        </Card>
      ) : filteredTemplates.length === 0 ? (
        <Card variant="panel" className="py-10 text-center text-xs text-muted">
          No templates match the selected filters.
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {paginated.items.map((tpl) => {
            const asset = getTemplateAssetForTemplate(tpl);
            const status = tpl.status ?? "live";
            return (
              <Card
                key={tpl.id}
                variant="panel"
                padding="none"
                className="flex flex-col justify-between overflow-hidden"
              >
                <div>
                  <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-foreground/10 bg-background">
                    {asset.imageSrc ? (
                      <img
                        src={asset.imageSrc}
                        alt={tpl.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center font-mono text-xs text-muted">
                        NO PREVIEW IMAGE
                      </div>
                    )}
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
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
                      {tpl.isBaseLocked ? (
                        <Badge
                          variant="overlay"
                          size="xs"
                          icon={<Lock className="h-2.5 w-2.5" />}
                        >
                          Locked
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          {tpl.name}
                        </h3>
                        <p className="font-mono text-[11px] text-muted">
                          {tpl.id} &bull; {tpl.worldId}
                        </p>
                      </div>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-soft">
                      {tpl.tagline}
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Badge
                        variant={
                          tpl.hasBaseAnnotation ? "success" : "neutral"
                        }
                        size="xs"
                      >
                        {tpl.hasBaseAnnotation
                          ? `Annotated (${tpl.defaultAspectRatio ?? "4:5"})`
                          : "Unannotated"}
                      </Badge>
                      {tpl.supportsCouplesMode ? (
                        <Badge variant="primary-outline" size="xs">
                          Couples Ready
                        </Badge>
                      ) : null}
                      <Badge variant="neutral" size="xs">
                        {(() => {
                          const p = getTemplatePlacementConfig(tpl);
                          return p.support === "both"
                            ? "Add + Replace"
                            : p.support === "add"
                              ? "Add Only"
                              : "Replace Only";
                        })()}
                      </Badge>
                      {tpl.hasComplianceWarning ? (
                        <Badge
                          variant="secondary-outline"
                          size="xs"
                          icon={<AlertTriangle className="h-2.5 w-2.5" />}
                        >
                          Compliance Flag
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="border-t border-foreground/10 p-3">
                  <ButtonLink
                    href={`/admin/templates/${encodeURIComponent(tpl.id)}`}
                    variant="accent-outline"
                    size="xs"
                    fullWidth
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit &amp; Annotate</span>
                  </ButtonLink>
                </div>
              </Card>
            );
          })}
          </div>
          <PaginationControls
            currentPage={paginated.page}
            totalItems={paginated.totalItems}
            pageSize={TEMPLATES_PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="templates"
          />
        </>
      )}

      <AdminShowcaseManager />

      <AdminDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Template"
        subtitle="Starts in draft status so you can upload artwork and annotate before publishing live."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateTemplate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-tpl-id"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Template Slug ID
              </label>
              <input
                id="new-tpl-id"
                type="text"
                required
                autoFocus
                pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
                placeholder="sunset-pier-couple"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-tpl-name"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Display Name
              </label>
              <input
                id="new-tpl-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Sunset Pier Duo"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-tpl-world"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                World
              </label>
              <select
                id="new-tpl-world"
                value={newWorldId}
                onChange={(e) => setNewWorldId(e.target.value as GameWorldId)}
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
              <label
                htmlFor="new-tpl-output"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Recommended Output
              </label>
              <select
                id="new-tpl-output"
                value={newRecommendedOutput}
                onChange={(e) =>
                  setNewRecommendedOutput(e.target.value as OutputType)
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="selfie_pack">Selfie Pack (3 HD)</option>
                <option value="video_5s">5s Video</option>
                <option value="video_10s">10s Transition</option>
                <option value="video_30s">30s Finale</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-tpl-category"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Category
              </label>
              <select
                id="new-tpl-category"
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as TemplateCategory)
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="squad">squad</option>
                <option value="transition">transition</option>
                <option value="portrait">portrait</option>
                <option value="mansion">mansion</option>
                <option value="getaway">getaway</option>
                <option value="desert">desert</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-tpl-format"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Format Tag
              </label>
              <select
                id="new-tpl-format"
                value={newFormatTag}
                onChange={(e) =>
                  setNewFormatTag(e.target.value as TemplateFormatTag)
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="Selfie & Video">Selfie &amp; Video</option>
                <option value="Selfie Flagship">Selfie Flagship</option>
                <option value="Video Transition">Video Transition</option>
                <option value="HD Portrait">HD Portrait</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-tpl-placement"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Character Placement Support
            </label>
            <select
              id="new-tpl-placement"
              value={newPlacementSupport}
              onChange={(e) =>
                setNewPlacementSupport(
                  e.target.value as TemplatePlacementSupport
                )
              }
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="replace">
                Replace Only (Swap existing character)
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
            <label
              htmlFor="new-tpl-tagline"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Tagline
            </label>
            <input
              id="new-tpl-tagline"
              type="text"
              required
              value={newTagline}
              onChange={(e) => setNewTagline(e.target.value)}
              placeholder="Golden-hour boardwalk portrait overlooking palm-lined surf"
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-tpl-desc"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Description
            </label>
            <textarea
              id="new-tpl-desc"
              required
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Describe the scene shown to users in Studio."
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-tpl-img-prompt"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Fallback Image Prompt (Compliance-Safe)
            </label>
            <textarea
              id="new-tpl-img-prompt"
              required
              rows={2}
              value={newImagePrompt}
              onChange={(e) => setNewImagePrompt(e.target.value)}
              placeholder="Stylized West Coast crime-drama tribute illustration at sunset pier..."
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-tpl-vid-prompt"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Fallback Video Motion Prompt (No Weapon/Violence Terms)
            </label>
            <textarea
              id="new-tpl-vid-prompt"
              required
              rows={2}
              value={newVideoPrompt}
              onChange={(e) => setNewVideoPrompt(e.target.value)}
              placeholder="Smooth handheld golden-hour orbit as ocean breeze moves palm leaves..."
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creating}>
              {creating ? "Creating..." : "Create Draft"}
            </Button>
          </div>
        </form>
      </AdminDialog>
    </div>
  );
}
