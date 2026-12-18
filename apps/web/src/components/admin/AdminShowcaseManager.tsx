"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Clapperboard,
  Film,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  AdminShowcaseUploadSlot,
  ShowcaseItemRecord,
  ShowcaseItemStatus,
} from "@retro-studio/shared";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";

interface ShowcaseListResponse {
  items: ShowcaseItemRecord[];
}

interface UploadMediaResponse {
  slot: AdminShowcaseUploadSlot;
  key: string;
  publicUrl: string;
}

const FORMAT_PRESETS = [
  "10s Video",
  "30s Video",
  "5s Video",
  "HD Selfie Pack",
] as const;

export function AdminShowcaseManager() {
  const { adminFetch } = useAdmin();

  const [items, setItems] = useState<ShowcaseItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createHandle, setCreateHandle] = useState("");
  const [createTitle, setCreateTitle] = useState("");
  const [createFormatBadge, setCreateFormatBadge] = useState("10s Video");
  const [createDurationOrCount, setCreateDurationOrCount] =
    useState("00:10 MP4");
  const [createViewsLabel, setCreateViewsLabel] = useState("250K VIEWS");
  const [createStatus, setCreateStatus] = useState<ShowcaseItemStatus>("live");
  const [createSortOrder, setCreateSortOrder] = useState("50");

  // Edit dialog state
  const [editingItem, setEditingItem] = useState<ShowcaseItemRecord | null>(
    null
  );
  const [editHandle, setEditHandle] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editFormatBadge, setEditFormatBadge] = useState("");
  const [editDurationOrCount, setEditDurationOrCount] = useState("");
  const [editViewsLabel, setEditViewsLabel] = useState("");
  const [editAlt, setEditAlt] = useState("");
  const [editSlotTag, setEditSlotTag] = useState("");
  const [editAccentFrom, setEditAccentFrom] = useState("#F59E0B");
  const [editAccentTo, setEditAccentTo] = useState("#F43F5E");
  const [editSortOrder, setEditSortOrder] = useState("10");
  const [editStatus, setEditStatus] = useState<ShowcaseItemStatus>("live");
  const [editImageSrc, setEditImageSrc] = useState<string | null>(null);
  const [editVideoSrc, setEditVideoSrc] = useState<string | null>(null);
  const [editReason, setEditReason] = useState("");

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingSlot, setUploadingSlot] =
    useState<AdminShowcaseUploadSlot | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const posterInputRef = useRef<HTMLInputElement | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<ShowcaseListResponse>("/api/admin/showcase");
      setItems(res.items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load TikTok showcase items."
      );
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  function openEditor(item: ShowcaseItemRecord) {
    setEditingItem(item);
    setEditHandle(item.creatorHandle);
    setEditTitle(item.title);
    setEditFormatBadge(item.formatBadge);
    setEditDurationOrCount(item.durationOrCount);
    setEditViewsLabel(item.viewsLabel);
    setEditAlt(item.alt);
    setEditSlotTag(item.slotTag);
    setEditAccentFrom(item.accentFrom);
    setEditAccentTo(item.accentTo);
    setEditSortOrder(String(item.sortOrder));
    setEditStatus(item.status);
    setEditImageSrc(item.imageSrc);
    setEditVideoSrc(item.videoSrc);
    setEditReason("");
    setDialogError(null);
  }

  function closeEditor() {
    if (saving || uploadingSlot || deleting) return;
    setEditingItem(null);
    setDialogError(null);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await adminFetch<{ item: ShowcaseItemRecord }>(
        "/api/admin/showcase",
        {
          method: "POST",
          body: JSON.stringify({
            creatorHandle: createHandle.trim(),
            title: createTitle.trim(),
            formatBadge: createFormatBadge.trim(),
            durationOrCount: createDurationOrCount.trim(),
            viewsLabel: createViewsLabel.trim(),
            status: createStatus,
            sortOrder: Number.parseInt(createSortOrder, 10) || 50,
            reason: "Created TikTok showcase card via Admin CMS",
          }),
        }
      );
      setCreateOpen(false);
      setCreateHandle("");
      setCreateTitle("");
      setCreateFormatBadge("10s Video");
      setCreateDurationOrCount("00:10 MP4");
      setCreateViewsLabel("250K VIEWS");
      setCreateStatus("live");
      setCreateSortOrder(String((items.length + 1) * 10));
      setStatusMessage(
        `Created "${res.item.creatorHandle}". Upload its video or poster below.`
      );
      await loadItems();
      openEditor(res.item);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create showcase item."
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleUploadMedia(slot: AdminShowcaseUploadSlot, file: File) {
    if (!editingItem) return;
    setUploadingSlot(slot);
    setDialogError(null);
    try {
      const formData = new FormData();
      formData.append("slot", slot);
      formData.append("file", file);

      const res = await adminFetch<UploadMediaResponse>(
        `/api/admin/showcase/${encodeURIComponent(editingItem.id)}/upload-url`,
        {
          method: "POST",
          body: formData,
        }
      );

      if (slot === "video") {
        setEditVideoSrc(res.publicUrl);
      } else {
        setEditImageSrc(res.publicUrl);
      }

      setItems((prev) =>
        prev.map((item) =>
          item.id === editingItem.id
            ? {
                ...item,
                videoSrc: slot === "video" ? res.publicUrl : item.videoSrc,
                imageSrc: slot === "poster" ? res.publicUrl : item.imageSrc,
              }
            : item
        )
      );
      setStatusMessage(
        `Uploaded ${slot === "video" ? "video" : "poster image"} to R2 for ${editingItem.creatorHandle}.`
      );
    } catch (err) {
      setDialogError(
        err instanceof Error ? err.message : `Failed to upload ${slot} to R2.`
      );
    } finally {
      setUploadingSlot(null);
      if (slot === "video" && videoInputRef.current) {
        videoInputRef.current.value = "";
      }
      if (slot === "poster" && posterInputRef.current) {
        posterInputRef.current.value = "";
      }
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    setSaving(true);
    setDialogError(null);
    try {
      const res = await adminFetch<{ item: ShowcaseItemRecord }>(
        `/api/admin/showcase/${encodeURIComponent(editingItem.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            creatorHandle: editHandle.trim(),
            title: editTitle.trim(),
            formatBadge: editFormatBadge.trim(),
            durationOrCount: editDurationOrCount.trim(),
            viewsLabel: editViewsLabel.trim(),
            alt: editAlt.trim() || `${editHandle.trim()} — ${editTitle.trim()}`,
            slotTag: editSlotTag.trim() || editingItem.slotTag,
            accentFrom: editAccentFrom,
            accentTo: editAccentTo,
            sortOrder: Number.parseInt(editSortOrder, 10) || 0,
            status: editStatus,
            imageSrc: editImageSrc,
            videoSrc: editVideoSrc,
            reason:
              editReason.trim().length >= 3
                ? editReason.trim()
                : "Updated TikTok showcase content via Admin CMS",
          }),
        }
      );

      setItems((prev) =>
        prev
          .map((item) => (item.id === res.item.id ? res.item : item))
          .sort((a, b) =>
            a.sortOrder !== b.sortOrder
              ? a.sortOrder - b.sortOrder
              : a.id.localeCompare(b.id)
          )
      );
      setStatusMessage(`Saved changes to ${res.item.creatorHandle}.`);
      setEditingItem(null);
    } catch (err) {
      setDialogError(
        err instanceof Error ? err.message : "Failed to save showcase changes."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteEditingItem() {
    if (!editingItem) return;
    const actionLabel = editingItem.isBuiltIn ? "archive" : "permanently delete";
    if (
      !window.confirm(
        `Are you sure you want to ${actionLabel} "${editingItem.creatorHandle}" (${editingItem.id})?`
      )
    ) {
      return;
    }

    setDeleting(true);
    setDialogError(null);
    try {
      const res = await adminFetch<{
        id: string;
        archived: boolean;
        deleted: boolean;
      }>(`/api/admin/showcase/${encodeURIComponent(editingItem.id)}`, {
        method: "DELETE",
      });

      if (res.deleted) {
        setItems((prev) => prev.filter((item) => item.id !== editingItem.id));
        setStatusMessage(`Deleted TikTok showcase item "${editingItem.id}".`);
      } else {
        setItems((prev) =>
          prev.map((item) =>
            item.id === editingItem.id ? { ...item, status: "archived" } : item
          )
        );
        setStatusMessage(
          `Archived built-in showcase slot "${editingItem.id}" (hidden from landing page).`
        );
      }
      setEditingItem(null);
    } catch (err) {
      setDialogError(
        err instanceof Error ? err.message : "Failed to remove showcase item."
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      id="tiktok-showcase"
      className="space-y-5 border-t border-foreground/10 pt-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Clapperboard
              className="h-5 w-5 text-primary"
              aria-hidden="true"
            />
            <h2 className="font-display text-2xl tracking-wider uppercase">
              TikTok &amp; Shorts Showcase Contents (R2)
            </h2>
          </div>
          <p className="text-xs text-muted">
            Upload vertical videos and optional poster covers directly to
            Cloudflare R2, and edit handles, captions, badges, and view counts
            shown on the landing page on the fly.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="xs"
            onClick={() => void loadItems()}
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
            onClick={() => {
              setCreateSortOrder(String((items.length + 1) * 10));
              setCreateOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New TikTok Card</span>
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {statusMessage ? <Alert variant="success">{statusMessage}</Alert> : null}

      {loading ? (
        <Card variant="panel" className="py-10 text-center text-xs text-muted">
          Loading TikTok showcase contents...
        </Card>
      ) : items.length === 0 ? (
        <Card variant="panel" className="py-10 text-center text-xs text-muted">
          No TikTok showcase cards yet. Click &ldquo;New TikTok Card&rdquo; to
          add one.
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <Card
              key={item.id}
              variant="panel"
              padding="none"
              className="flex flex-col justify-between overflow-hidden"
            >
              <div>
                <div
                  className="relative aspect-[9/14] w-full overflow-hidden border-b border-foreground/10 bg-background"
                  style={{
                    backgroundImage: `radial-gradient(circle at 78% 22%, color-mix(in srgb, ${item.accentFrom} 24%, transparent) 0%, transparent 56%), radial-gradient(circle at 18% 82%, color-mix(in srgb, ${item.accentTo} 24%, transparent) 0%, transparent 58%)`,
                  }}
                >
                  {item.imageSrc ? (
                    <img
                      src={item.imageSrc}
                      alt={item.alt}
                      className="h-full w-full object-cover"
                    />
                  ) : item.videoSrc ? (
                    <video
                      src={item.videoSrc}
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
                      <Film
                        className="h-6 w-6 text-muted"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[10px] tracking-wider text-muted uppercase">
                        No R2 media uploaded
                      </span>
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-1.5 p-2.5">
                    <Badge
                      variant={
                        item.status === "live"
                          ? "success"
                          : item.status === "draft"
                            ? "primary-outline"
                            : "neutral"
                      }
                      size="xs"
                    >
                      {item.status}
                    </Badge>
                    <div className="flex items-center gap-1">
                      {item.videoSrc ? (
                        <Badge
                          variant="overlay"
                          size="xs"
                          icon={<Film className="h-2.5 w-2.5" />}
                        >
                          VIDEO
                        </Badge>
                      ) : null}
                      {item.imageSrc ? (
                        <Badge
                          variant="overlay-muted"
                          size="xs"
                          icon={<ImageIcon className="h-2.5 w-2.5" />}
                        >
                          POSTER
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3 pt-8">
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="overlay"
                        size="xs"
                        icon={
                          item.formatBadge.includes("Video") ? (
                            <Play className="h-2.5 w-2.5" />
                          ) : (
                            <ImageIcon className="h-2.5 w-2.5" />
                          )
                        }
                      >
                        {item.formatBadge}
                      </Badge>
                      <span className="font-mono text-[10px] font-semibold text-muted-soft">
                        {item.durationOrCount}
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-foreground">
                      {item.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted">
                      <span>{item.creatorHandle}</span>
                      <span>{item.viewsLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between px-3 py-2 font-mono text-[10px] text-muted">
                  <span className="truncate">{item.id}</span>
                  <span>Order #{item.sortOrder}</span>
                </div>
              </div>

              <div className="border-t border-foreground/10 p-3">
                <Button
                  variant="accent-outline"
                  size="xs"
                  fullWidth
                  onClick={() => openEditor(item)}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit &amp; Upload Media</span>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <AdminDialog
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Add TikTok Showcase Card"
        subtitle="Create a new vertical showcase card, then upload its video/poster to Cloudflare R2."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-showcase-handle"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Creator Handle
              </label>
              <input
                id="new-showcase-handle"
                type="text"
                required
                autoFocus
                value={createHandle}
                onChange={(e) => setCreateHandle(e.target.value)}
                placeholder="@creator.clips"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-showcase-views"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Views Label
              </label>
              <input
                id="new-showcase-views"
                type="text"
                required
                value={createViewsLabel}
                onChange={(e) => setCreateViewsLabel(e.target.value)}
                placeholder="1.2M VIEWS"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-showcase-title"
              className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
            >
              Description / Caption
            </label>
            <textarea
              id="new-showcase-title"
              required
              rows={2}
              value={createTitle}
              onChange={(e) => setCreateTitle(e.target.value)}
              placeholder="Chapter V to Chapter VI transition at golden hour"
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-showcase-format"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Format Badge
              </label>
              <input
                id="new-showcase-format"
                type="text"
                required
                list="showcase-format-presets"
                value={createFormatBadge}
                onChange={(e) => setCreateFormatBadge(e.target.value)}
                placeholder="10s Video"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              />
              <datalist id="showcase-format-presets">
                {FORMAT_PRESETS.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-showcase-duration"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Duration / Count Tag
              </label>
              <input
                id="new-showcase-duration"
                type="text"
                required
                value={createDurationOrCount}
                onChange={(e) => setCreateDurationOrCount(e.target.value)}
                placeholder="00:10 MP4"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-showcase-status"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Status
              </label>
              <select
                id="new-showcase-status"
                value={createStatus}
                onChange={(e) =>
                  setCreateStatus(e.target.value as ShowcaseItemStatus)
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="live">Live (Visible on Home)</option>
                <option value="draft">Draft (Hidden)</option>
                <option value="archived">Archived (Hidden)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-showcase-order"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Sort Order
              </label>
              <input
                id="new-showcase-order"
                type="number"
                min={0}
                max={9999}
                value={createSortOrder}
                onChange={(e) => setCreateSortOrder(e.target.value)}
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creating}>
              {creating ? "Creating..." : "Create & Upload Media"}
            </Button>
          </div>
        </form>
      </AdminDialog>

      {/* Edit & R2 Media Upload Dialog */}
      <AdminDialog
        open={Boolean(editingItem)}
        onClose={closeEditor}
        title={
          editingItem
            ? `Edit TikTok Card — ${editingItem.creatorHandle}`
            : "Edit TikTok Card"
        }
        subtitle={
          editingItem
            ? `Slot ID: ${editingItem.id} • Media uploads straight to Cloudflare R2`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {editingItem ? (
          <form onSubmit={handleSaveEdit} className="space-y-5">
            {dialogError ? <Alert variant="error">{dialogError}</Alert> : null}

            {/* R2 Media Upload Section */}
            <div className="grid gap-4 rounded-xl border border-foreground/10 bg-background/60 p-4 sm:grid-cols-2">
              {/* Video Upload */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold tracking-wider text-primary-light uppercase">
                    Vertical Video (MP4 / WebM)
                  </span>
                  {editVideoSrc ? (
                    <button
                      type="button"
                      onClick={() => setEditVideoSrc(null)}
                      className="inline-flex items-center gap-1 font-mono text-[10px] text-muted hover:text-secondary-light"
                    >
                      <X className="h-3 w-3" />
                      Clear
                    </button>
                  ) : null}
                </div>

                <div className="relative aspect-[9/12] w-full overflow-hidden rounded-lg border border-foreground/10 bg-surface">
                  {editVideoSrc ? (
                    <video
                      key={editVideoSrc}
                      src={editVideoSrc}
                      controls
                      muted
                      loop
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 text-muted">
                      <Film className="h-6 w-6" aria-hidden="true" />
                      <span className="font-mono text-[10px]">
                        No video uploaded
                      </span>
                    </div>
                  )}
                </div>

                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleUploadMedia("video", file);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  fullWidth
                  disabled={uploadingSlot !== null}
                  onClick={() => videoInputRef.current?.click()}
                >
                  {uploadingSlot === "video" ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Uploading Video to R2...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {editVideoSrc ? "Replace Video (R2)" : "Upload Video (R2)"}
                      </span>
                    </>
                  )}
                </Button>
                <p className="font-mono text-[10px] text-subtle">
                  Max 50 MB &bull; MP4 or WebM (9:16 recommended)
                </p>
              </div>

              {/* Poster / Cover Image Upload */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase">
                    Poster / Cover Image (Optional)
                  </span>
                  {editImageSrc ? (
                    <button
                      type="button"
                      onClick={() => setEditImageSrc(null)}
                      className="inline-flex items-center gap-1 font-mono text-[10px] text-muted hover:text-secondary-light"
                    >
                      <X className="h-3 w-3" />
                      Clear
                    </button>
                  ) : null}
                </div>

                <div className="relative aspect-[9/12] w-full overflow-hidden rounded-lg border border-foreground/10 bg-surface">
                  {editImageSrc ? (
                    <img
                      src={editImageSrc}
                      alt={editAlt || editTitle}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-muted">
                      <ImageIcon className="h-6 w-6" aria-hidden="true" />
                      <span className="font-mono text-[10px]">
                        Optional thumbnail (uses video frame if omitted)
                      </span>
                    </div>
                  )}
                </div>

                <input
                  ref={posterInputRef}
                  type="file"
                  accept="image/webp,image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleUploadMedia("poster", file);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  fullWidth
                  disabled={uploadingSlot !== null}
                  onClick={() => posterInputRef.current?.click()}
                >
                  {uploadingSlot === "poster" ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Uploading Poster to R2...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {editImageSrc
                          ? "Replace Poster (R2)"
                          : "Upload Poster (R2)"}
                      </span>
                    </>
                  )}
                </Button>
                <p className="font-mono text-[10px] text-subtle">
                  Max 15 MB &bull; WebP, JPG, or PNG
                </p>
              </div>
            </div>

            {/* Metadata Fields */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-handle"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Creator Handle
                </label>
                <input
                  id="edit-showcase-handle"
                  type="text"
                  required
                  value={editHandle}
                  onChange={(e) => setEditHandle(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-views"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Views Label
                </label>
                <input
                  id="edit-showcase-views"
                  type="text"
                  required
                  value={editViewsLabel}
                  onChange={(e) => setEditViewsLabel(e.target.value)}
                  placeholder="1.4M VIEWS"
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-showcase-title"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Description / Caption
              </label>
              <textarea
                id="edit-showcase-title"
                required
                rows={2}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-format"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Format Badge
                </label>
                <input
                  id="edit-showcase-format"
                  type="text"
                  required
                  list="showcase-format-presets"
                  value={editFormatBadge}
                  onChange={(e) => setEditFormatBadge(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-duration"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Duration / Count
                </label>
                <input
                  id="edit-showcase-duration"
                  type="text"
                  required
                  value={editDurationOrCount}
                  onChange={(e) => setEditDurationOrCount(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-status"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Publish Status
                </label>
                <select
                  id="edit-showcase-status"
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as ShowcaseItemStatus)
                  }
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="live">Live</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-order"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Sort Order
                </label>
                <input
                  id="edit-showcase-order"
                  type="number"
                  min={0}
                  max={9999}
                  value={editSortOrder}
                  onChange={(e) => setEditSortOrder(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-slottag"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Slot Tag
                </label>
                <input
                  id="edit-showcase-slottag"
                  type="text"
                  value={editSlotTag}
                  onChange={(e) => setEditSlotTag(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-accent-from"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Accent From
                </label>
                <input
                  id="edit-showcase-accent-from"
                  type="color"
                  value={editAccentFrom}
                  onChange={(e) => setEditAccentFrom(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-lg border border-foreground/15 bg-background p-1"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-accent-to"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Accent To
                </label>
                <input
                  id="edit-showcase-accent-to"
                  type="color"
                  value={editAccentTo}
                  onChange={(e) => setEditAccentTo(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-lg border border-foreground/15 bg-background p-1"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-alt"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Accessible Alt Text
                </label>
                <input
                  id="edit-showcase-alt"
                  type="text"
                  value={editAlt}
                  onChange={(e) => setEditAlt(e.target.value)}
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-showcase-reason"
                  className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
                >
                  Audit Note (Optional)
                </label>
                <input
                  id="edit-showcase-reason"
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Replaced TikTok clip with new creator sample"
                  className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-foreground/10 pt-3">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="border-secondary/40 text-secondary-light hover:bg-secondary/10"
                disabled={deleting || saving || uploadingSlot !== null}
                onClick={() => void handleDeleteEditingItem()}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {deleting
                    ? "Removing..."
                    : editingItem.isBuiltIn
                      ? "Archive Slot"
                      : "Delete Card"}
                </span>
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={closeEditor}
                  disabled={saving || uploadingSlot !== null}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={saving || uploadingSlot !== null}
                >
                  {saving ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </div>
          </form>
        ) : null}
      </AdminDialog>
    </section>
  );
}
