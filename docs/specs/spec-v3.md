# Upgrade Specification (v3.0): Era V Studio — Admin Dashboard, RBAC Support Ops & Dynamic Template CMS

**Version:** 3.0 (Builds on `docs/specs/spec-v1.md` and `docs/specs/spec-v2.md`)  
**Status:** Draft / Ready for Phased Implementation  
**Scope:** Adds a secure, role-based `/admin` dashboard split cleanly into **two independently shippable phases**:
- **Phase 1 (Launch / Day 1 — Support, Ops & RBAC MVP):** Firebase Custom Claims authentication, 3-tier RBAC, admin appointment/revocation, immutable audit logging, unified customer support lookup (users, credits, jobs, transactions), 1-click refunds/retries, stuck-job recovery, and emergency kill switches.
- **Phase 2 (Growth — Dynamic Template CMS & R2 Annotation Pipeline):** Zero-rebuild template & image management via Cloudflare R2 + Firestore, 1-click single-template Gemini Vision annotation via the Cloud Run Worker, manual Zod-validated annotation editing with `"locked": true` protection, and live R2 `templates/manifest.json` consumption with bundled fallback.

All v1.0 and v2.0 systems remain intact (Firebase Auth/Firestore lockdown, `ADMIN_FIREBASE_*` / `FIREBASE_*` support, Polar.sh + Paystack geo-routed checkout, Cloudflare R2 TTL storage, Hostinger email delivery, `AI_MOCK_MODE=true`, legal/brand compliance, and Obsidian/Gold/Coral AAA HUD design system).

---

## 1. NON-NEGOTIABLE SECURITY, COMPLIANCE & ARCHITECTURE BOUNDARIES

1. **Zero Client-Side Firestore Elevation:** Keep `firestore.rules` locked down to document owners (`users`, `jobs`) and server-only (`transactions`, `admin_audit_logs`, `system_config`). All admin reads and writes MUST execute through server-side Next.js API routes (`/api/admin/**`) using the Firebase Admin SDK after verifying the caller's Firebase ID token and Custom Claims.
2. **Strict Web vs. Worker Boundary:** Never run `sharp`, FFmpeg, or long-running Gemini Vision annotation inside Next.js API routes. In Phase 2, `apps/web` uploads/presigns R2 assets and delegates image resizing + Gemini Vision annotation to a protected endpoint on `apps/worker` authenticated with `WORKER_SHARED_SECRET`.
3. **Immutable Audit Trail:** Every state-changing admin action MUST atomically record an audit entry in Firestore (`admin_audit_logs`) containing `actorUid`, `actorEmail`, `actorRole`, `action`, `targetType`, `targetId`, `reason`, `before`, `after`, and `createdAt`.
4. **Hard Boundaries (Never Exposed in Admin UI):**
   - **Legal & Moderation Guardrails:** Core franchise/IP compliance rules and weapon/violence bans remain hardcoded in `apps/worker/src/prompts/directorSystemPrompt.ts` and `GEMINI.md` so no editor can break Polar.sh / Paystack compliance.
   - **AI Model & Cost Guardrails:** `FAL_IMAGE_MODEL`, `FAL_VIDEO_MODEL`, `FAL_VIDEO_RESOLUTION`, and the `<= 1 MP` `sharp` cap remain Worker environment/code constants so a UI click cannot accidentally multiply AI spend.
   - **Credit Pack Pricing & Product IDs:** `CREDIT_PACKS` and `CREDIT_COSTS` remain code-defined in `packages/shared/src/pricing.ts` to prevent accidental checkout breakage.
5. **User Privacy in Support Views:** Raw customer selfies (`uploads/raw/`, 24h TTL) shown in the Support Job Inspector MUST be blurred by default with an explicit click-to-reveal toggle, and never cached or re-uploaded permanently.

---

## 2. AUTHENTICATION, RBAC & ADMIN APPOINTMENT

### 2.1 Admin Roles (`AdminRole`)
Stored as a Firebase Auth Custom Claim: `{ adminRole: "super_admin" | "support" | "content_editor" }`.

| Capability | `support` | `content_editor` | `super_admin` |
| :--- | :---: | :---: | :---: |
| Access `/admin` overview, KPIs & Worker health | Yes | Yes | Yes |
| Search users by email / UID / job ID / tx ref | Yes | No | Yes |
| View user profile, credits, job runs & transactions | Yes | No | Yes |
| Adjust / comp / refund credits (requires reason) | Capped (`<= 100` credits/op) | No | Unlimited |
| Retry failed job / force-verify payment transaction | Yes | No | Yes |
| Manage templates, upload R2 images, trigger annotations | No | Yes *(Phase 2)* | Yes *(Phase 2)* |
| Manually edit/lock annotations & publish manifest | No | Yes *(Phase 2)* | Yes *(Phase 2)* |
| Appoint, change, or revoke admin roles | No | No | Yes |
| Toggle emergency kill switches (maintenance / pause jobs) | No | No | Yes |
| View `admin_audit_logs` | Own actions | Own actions | All actions |

### 2.2 Appointment, Restrictions & Security Guards
- **Bootstrap First Super Admin:** Executed locally via `scripts/set-admin-role.ts --email <email> --role super_admin` (using Admin SDK credentials). No public signup or self-promotion endpoint may ever exist.
- **Email Verification Guard:** `verifyAdminRequest()` rejects any token where `email_verified !== true`.
- **Instant Revocation:** When a `super_admin` revokes or downgrades an admin's role, the server clears/updates the Custom Claim AND calls `adminAuth.revokeRefreshTokens(targetUid)` so old sessions are invalidated immediately.
- **Last Super Admin Guard:** The server blocks any request that would demote or remove the last remaining `super_admin` (tracked in Firestore `admin_users/{uid}` mirror for fast listing + last-admin checks).
- **UI Route Guard:** `/admin/**` checks session & role via `/api/admin/me` and renders a clean `403 Access Denied` screen for non-admins (never leaking admin data in SSR props).

---

## 3. PHASE 1 — SUPPORT, OPERATIONS & RBAC ADMIN MVP

**Goal:** Give founders and support staff a fast, secure operations console for Day-1 production traffic without touching the template pipeline or requiring R2 manifest changes.

### 3.1 Phase 1 File Placement Map

| File Path | Role |
| :--- | :--- |
| `packages/shared/src/admin.ts` | Shared TypeScript types & Zod schemas for `AdminRole`, `AdminAuditLog`, `SystemSettings`, `AdminUserSummary`, and credit adjustment payloads |
| `packages/shared/src/index.ts` | Re-export `admin.ts` types/schemas |
| `scripts/set-admin-role.ts` | Local CLI to bootstrap or update Firebase Custom Claims (`adminRole`) and sync `admin_users/{uid}` |
| `apps/web/src/lib/adminAuth.ts` | Server-side `verifyAdminRequest(req, allowedRoles)` helper + `writeAdminAuditLog()` |
| `apps/web/src/app/api/admin/me/route.ts` | Returns authenticated admin's profile, role, and permissions |
| `apps/web/src/app/api/admin/overview/route.ts` | 24h/7d job KPIs, stuck/failed job counts, payment totals (USD/NGN), Worker `/health` ping |
| `apps/web/src/app/api/admin/users/route.ts` | Search users by email, UID, job ID, or payment reference |
| `apps/web/src/app/api/admin/users/[uid]/route.ts` | Unified customer payload: profile, recent jobs, recent transactions, audit history |
| `apps/web/src/app/api/admin/users/[uid]/credits/route.ts` | Atomic manual credit grant/deduction (`support` capped at `<= 100`, mandatory `reason`, audit logged) |
| `apps/web/src/app/api/admin/jobs/route.ts` | Filterable job queue (`all`, `stuck`, `failed_unrefunded`, `queued`, `completed`) |
| `apps/web/src/app/api/admin/jobs/[jobId]/refund/route.ts` | Idempotent manual refund for a failed/disputed job (`refunded: true` guard + audit log) |
| `apps/web/src/app/api/admin/jobs/[jobId]/retry/route.ts` | Re-queues a failed job (verifies raw selfie is still reachable in R2 before dispatching to Worker) |
| `apps/web/src/app/api/admin/transactions/[txId]/reverify/route.ts` | Re-checks a pending/failed Polar.sh or Paystack transaction against the provider API and calls `grantUserCredits` if paid |
| `apps/web/src/app/api/admin/team/route.ts` | `super_admin` list/appoint/update/revoke admin roles (`admin_users` + Firebase Custom Claims) |
| `apps/web/src/app/api/admin/audit-logs/route.ts` | Paginated, filterable view of `admin_audit_logs` |
| `apps/web/src/app/api/admin/settings/route.ts` | `super_admin` read/update `system_config/runtime` (`pauseJobDispatch`, `maintenanceBanner`) |
| `apps/web/src/app/admin/layout.tsx` | Obsidian/Gold Admin Shell with role-aware sidebar navigation & auth guard |
| `apps/web/src/app/admin/page.tsx` | Overview & Ops Health dashboard |
| `apps/web/src/app/admin/support/page.tsx` | Fast Customer Lookup & Unified Support Drawer (Profile + Transactions + Jobs + 1-Click Actions) |
| `apps/web/src/app/admin/jobs/page.tsx` | Stuck & Failed Jobs Queue with quick inspect/refund/retry actions |
| `apps/web/src/app/admin/team/page.tsx` | Admin Team & Roles management (`super_admin` only) |
| `apps/web/src/app/admin/audit/page.tsx` | Immutable Audit Log viewer |

### 3.2 Phase 1 Firestore Collections (Server-Only via Admin SDK)
- **`admin_users/{uid}`:** `{ uid, email, displayName, role, appointedBy, createdAt, updatedAt }` — mirror of Custom Claims for listing admins and enforcing the last-`super_admin` guard.
- **`admin_audit_logs/{logId}`:** `{ id, actorUid, actorEmail, actorRole, action, targetType, targetId, reason, before, after, createdAt }`.
- **`system_config/runtime`:** `{ pauseJobDispatch: boolean, maintenanceBanner: string | null, updatedBy: string, updatedAt: string }` — checked by `/api/generate` before accepting new jobs.

### 3.3 Phase 1 Fast Support Workflow
1. Support agent opens `/admin/support` and pastes a customer's **email, UID, job ID, or Paystack/Polar reference**.
2. Single drawer displays:
   - **Account Header:** Email, UID, current credits, join date, **"Adjust Credits"** modal (requires reason code + note).
   - **Transactions List:** Provider (`polar` / `paystack`), pack, amount, currency, status, timestamp, and **"Re-verify"** button for pending items.
   - **Job Runs List:** Template, output type, `requestedSlot → resolvedSlot`, `targetAspectRatio`, progress/status, exact `errorMessage`, `refunded` status, output thumbnails, blurred-by-default 24h raw selfie preview, and **"Refund"** / **"Retry"** buttons.
3. Every action executes atomically, updates the UI immediately, and appends an entry to `admin_audit_logs`.

### 3.4 Phase 1 Verification Checklist
- [ ] `npm run typecheck` passes across `packages/shared`, `apps/worker`, and `apps/web`.
- [ ] Non-admin user visiting `/admin` or calling `/api/admin/**` receives `403`.
- [ ] `support` role cannot access `/api/admin/team`, `/api/admin/settings`, or grant `> 100` credits.
- [ ] `super_admin` cannot demote the last remaining `super_admin`.
- [ ] Manual refund respects `refunded: true` idempotency guard and writes to `admin_audit_logs`.
- [ ] `pauseJobDispatch: true` blocks `/api/generate` cleanly with a user-friendly `503` message.

---

## 4. PHASE 2 — DYNAMIC TEMPLATE CMS, R2 MANIFEST & LIVE ANNOTATION

**Goal:** Eliminate Docker/Next.js rebuilds when adding new templates, swapping preview/master artwork, running Gemini Vision annotations for a single template, or hand-tuning slot annotations.

### 4.1 Dynamic Storage & Caching Architecture
- **Source of Truth (Runtime):**
  1. **Template Catalog Metadata (Firestore `templates/{templateId}`):** Stores `id`, `worldId`, `name`, `tagline`, `description`, `category`, `badge`, `eraTag`, `formatTag`, `recommendedOutput`, `assetSlotId`, `gradientFrom`, `gradientTo`, `accentHex`, `imagePrompt`, `videoMotionPrompt`, `negativePrompt`, `status` (`"draft" | "live" | "archived"`), `sortOrder`, `previewImageUrl` (R2), `previewVideoUrl` (R2, optional), `updatedAt`.
  2. **Annotation Manifest (Cloudflare R2 `templates/manifest.json`):** Matches `TemplateAnnotationsManifestSchema` (`packages/shared/src/annotations.ts`). Updated atomically whenever an admin annotates, edits, or publishes a template, and also written by `npm run annotate:templates -- --sync-r2`.
  3. **Template Media (Cloudflare R2):**
     - `templates/{templateId}/preview.webp` (+ optional `preview.mp4`) — Website UI preview.
     - `templates/{templateId}/base.webp` — `<= 1 MP` AI master (`@image1` for FLUX.2).
     - `templates/{templateId}/destination.webp` — Optional `<= 1 MP` second world for transition videos.
- **Zero-Downtime Fallback & Cache:**
  - `apps/worker` fetches `R2_PUBLIC_URL/templates/manifest.json` with a **5-minute in-memory TTL cache** (plus an optional `POST /admin/cache/invalidate` hook), falling back to the bundled `packages/shared/src/generated/template-annotations.json` if R2 is unreachable.
  - `apps/web` serves live templates via a cached server helper (`unstable_cache` / 5-minute revalidation + on-demand `revalidateTag("templates")` when published in Admin), falling back to `RETRO_TEMPLATES` + `apps/web/public/assets/templates/` if Firestore/R2 has no overrides.
  - Cache-busting query strings (`?v=<sha256-8>`) are appended to `r2Url` and `previewImageUrl` on every image upload so CDN/browsers refresh immediately.

### 4.2 Phase 2 File Placement Map

| File Path | Role |
| :--- | :--- |
| `packages/shared/src/templates.ts` | Adds pure helper `mergeDynamicTemplates(baseList, overrides, manifest)` while keeping existing sync fallbacks |
| `scripts/annotate-templates.ts` | Updates `--sync-r2` to also upload `templates/manifest.json` to R2 so CLI and Admin UI stay in sync |
| `apps/worker/src/services/manifestCache.ts` | Fetches `R2_PUBLIC_URL/templates/manifest.json` with 5-minute TTL cache + bundled JSON fallback |
| `apps/worker/src/services/annotator.ts` | Shared Worker service: downloads raw master from R2, resizes to `<= 1 MP` WebP via `sharp`, uploads normalized master back to R2, runs Gemini Vision (`GEMINI_ANNOTATOR_MODEL`), returns `TemplateAssetAnnotation` |
| `apps/worker/src/index.ts` | Adds protected `POST /admin/annotate-template` and `POST /admin/cache/invalidate` endpoints (`x-worker-secret`) |
| `apps/worker/src/services/pipeline.ts` | Uses `getLiveTemplateAnnotations(template.id)` from `manifestCache.ts` instead of only static JSON |
| `apps/web/src/lib/templateCatalog.ts` | Server-side loader merging Firestore `templates` + R2 `templates/manifest.json` with `RETRO_TEMPLATES` fallback and `revalidateTag("templates")` |
| `apps/web/src/app/api/admin/templates/route.ts` | `content_editor` / `super_admin`: list all templates (including `draft`/`archived`) and create new template |
| `apps/web/src/app/api/admin/templates/[id]/route.ts` | Get/update/archive a template's copy, prompts, status, and manual annotation overrides (Zod-validated) |
| `apps/web/src/app/api/admin/templates/[id]/upload-url/route.ts` | Generates presigned R2 `PUT` URL for `preview`, `base`, or `destination` uploads (`<= 15 MB` image / `<= 30 MB` mp4) |
| `apps/web/src/app/api/admin/templates/[id]/annotate/route.ts` | Proxies single-template annotation request to Worker `POST /admin/annotate-template`, persists result to R2 `templates/manifest.json`, logs audit entry, and invalidates caches |
| `apps/web/src/app/admin/templates/page.tsx` | Template Catalog Manager grid (filter by world/status, create new template, toggle `draft`/`live`) |
| `apps/web/src/app/admin/templates/[id]/page.tsx` | Template Editor: metadata form, drag-and-drop R2 upload slots (`preview`, `base`, `destination`), **"Run Gemini Vision Annotation"** button, compliance flag warnings, and structured/JSON manual annotation editor with **`locked` toggle** |

### 4.3 Phase 2 Single-Template Annotation & Manual Edit Flow
1. Editor (`content_editor` or `super_admin`) opens `/admin/templates/[id]`.
2. Uploads a new `base` image (and optional `destination` or `preview`) directly to R2 via presigned URL.
3. Clicks **"Annotate with Gemini Vision"**:
   - `apps/web` calls `apps/worker` `POST /admin/annotate-template` with `{ templateId, role: "base" | "destination", sourceR2Key, force }`.
   - Worker resizes to `<= 1 MP` WebP, writes `templates/{templateId}/{role}.webp`, runs `GEMINI_ANNOTATOR_MODEL`, and returns the Zod-validated annotation + `complianceFlags`.
   - If `complianceFlags` detects a logo, watermark, or weapon, the Admin UI highlights a prominent warning banner before allowing publish.
4. Editor reviews the detected `mode`, `aspectRatio`, `replaceableSlots`, `sceneSummary`, and `lightingNotes`. They can edit any field manually and toggle **`locked: true`** so future automated runs won't overwrite their hand-tuned slots.
5. Clicking **"Save & Publish"** validates the payload with `TemplateAssetAnnotationSchema`, writes the updated `templates/manifest.json` to R2, updates Firestore `templates/{id}`, logs to `admin_audit_logs`, calls `revalidateTag("templates")`, and pings `POST /admin/cache/invalidate` on the Worker.
6. New/updated template is live across Web and Worker within seconds—**zero Docker rebuild, zero Cloud Run redeploy, zero Next.js rebuild**.

### 4.4 Phase 2 Verification Checklist
- [ ] `npm run typecheck` passes across all workspaces.
- [ ] `content_editor` can upload images, run single-template annotation, edit annotations, and publish, but receives `403` on `/api/admin/users/**`, `/api/admin/team`, and `/api/admin/settings`.
- [ ] Uploading a new `base` image and running annotation updates `templates/manifest.json` in R2 with a cache-busted `r2Url` and respects `"locked": true` unless `force: true`.
- [ ] Worker picks up the updated R2 manifest without a redeploy, and falls back gracefully to bundled `template-annotations.json` if R2 fetch fails.
- [ ] `AI_MOCK_MODE=true` supports mocking `/admin/annotate-template` locally at `$0` AI cost.

---

## 5. ENVIRONMENT VARIABLES (v3.0 ADDITIONS)

| Variable | App | Phase | Purpose |
| :--- | :--- | :---: | :--- |
| `ADMIN_BOOTSTRAP_UIDS` | `apps/web` (optional) | Phase 1 | Comma-separated fallback UIDs allowed as `super_admin` during initial setup |
| `SUPPORT_CREDIT_GRANT_CAP` | `apps/web` (optional) | Phase 1 | Max credits a `support` admin can grant in a single action (default: `100`) |
| `R2_MANIFEST_CACHE_TTL_MS` | `apps/worker` (optional) | Phase 2 | In-memory TTL for R2 `templates/manifest.json` (default: `300000` = 5 min) |

*(Reuses existing `ADMIN_FIREBASE_*` / `FIREBASE_*`, `WORKER_URL`, `WORKER_SHARED_SECRET`, `R2_*`, and `GEMINI_API_KEY` / `GEMINI_ANNOTATOR_MODEL`.)*
