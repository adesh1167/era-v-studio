# Upgrade Specification (v2.0): Era V Studio — Gemini Director, Local Template Annotator, Couples Mode & Multi-Reference Pipeline

**Version:** 2.0 (Builds on `docs/specs/spec-v1.md`)  
**Status:** Active Implementation Target  
**Scope:** Upgrades AI orchestration, template authoring, media processing, and `/studio` multi-subject uploads while keeping all v1.0 systems intact (Firebase Auth/Firestore rules, `ADMIN_FIREBASE_*` / `FIREBASE_*` support, Polar.sh + Paystack geo-routing and 72-hour verification ledger, Cloudflare R2 lifecycle rules, Hostinger SMTP / PHP mailer, atomic credit deduction/refunds, legal compliance rules, and the Obsidian/Gold/Coral AAA HUD design system).

---

## 1. NON-NEGOTIABLE LEGAL, BRAND & MODERATION RULES
- **Zero Prohibited IP References:** Never use prohibited third-party franchise, studio, city, or trademarked character names anywhere in UI copy, URLs, SEO metadata, code comments, filenames, JSON annotations, or generated AI prompts.
- **Original Framing:** Keep all branding framed around **"Era V Studio"**, **"West Coast Heist — Era V Farewell"**, **"Chapter V → Chapter VI Transition"**, and **"Multi-World Tribute Aesthetics"**.
- **Video Moderation Hygiene:** Never emit firearms, crime, or violence trigger terms (such as weapons, shootings, robberies, or blood) inside image or video prompts. Describe subjects strictly by visual appearance, clothing, lighting, and friendly/cinematic actions.

---

## 2. MONOREPO FILE PLACEMENT MAP (v2.0 ADDITIONS & UPDATES)

| File Path | Role |
| :--- | :--- |
| `docs/specs/spec-v1.md` | Archived v1.0 baseline spec |
| `docs/specs/spec-v2.md` | Active v2.0 upgrade spec (this file) |
| `docs/spec.md` | Master specification index |
| `GEMINI.md` | Synced root agent rules |
| `.antigravityignore` | Ignores `assets/templates/**` raw binaries + build/secret paths |
| `assets/templates/<template-id>/` | Local master source templates (`base.*`, optional `destination.*`, optional `meta.json`) |
| `packages/shared/src/annotations.ts` | Shared TypeScript types + Zod schemas for template annotations & character slots |
| `packages/shared/src/generated/template-annotations.json` | Auto-generated, human-editable JSON annotation manifest (tracked in git) |
| `packages/shared/src/templates.ts` | Merges `template-annotations.json` into template lookup helpers |
| `packages/shared/src/types.ts` | Extends `GenerationJob` with `requestedSlot`, `resolvedSlot`, `rawSelfieUrl2`, `targetAspectRatio` |
| `scripts/annotate-templates.ts` | Local one-time/incremental Gemini Vision Annotator CLI + optional `--sync-r2` |
| `apps/worker/src/services/imagePrep.ts` | Server-side `sharp` resizing (`<= 1 MP`, max `1024px`, EXIF `.rotate()`) |
| `apps/worker/src/prompts/directorSystemPrompt.ts` | Production system prompt + 3 few-shot gold examples for Gemini Prompt Director |
| `apps/worker/src/services/promptDirector.ts` | Runtime Gemini Prompt Director + co-located `PromptDirectorResultSchema` |
| `apps/worker/src/providers/fal.ts` | Upgraded `FalImageProvider` (`flux-2-pro/edit`) & `FalVideoProvider` (`kling/v4/flash/reference-to-video`) |
| `apps/worker/src/services/ffmpeg.ts` | Dynamic aspect-ratio normalization + native Kling stereo audio preservation |
| `apps/worker/src/services/firebase.ts` | Worker Firebase Admin helpers including atomic `claimJobForProcessing` (`queued` → `generating_image`) and `markJobFailedAndRefund` |
| `apps/worker/src/services/pipeline.ts` | Orchestrates atomic job claim → `imagePrep` → `PromptDirector` (gatekeeper) → FLUX.2 → Kling → FFmpeg |
| `apps/web/src/components/StudioClient.tsx` | Adds role pill selector (`Auto-Detect`, `Male Lead`, `Female Lead`, `Couples Mode`), 2nd selfie dropzone, and Launch Mission scroll-to-top + overlay trigger |
| `apps/web/src/components/MissionProgressProvider.tsx` | App-wide real-time Firestore listener & state context for active generation jobs and overlay controls |
| `apps/web/src/components/MissionProgressOverlay.tsx` | Native `<dialog>` screen overlay showing single-mission launch progress or multi-task running summary with `"Check in Media Vault"` navigation and Studio dismiss action |
| `apps/web/src/components/GlobalMissionIndicator.tsx` | Floating site-wide work-in-progress indicator (hidden on `/studio` and `/gallery` Media Vault) that opens the running tasks summary overlay |
| `apps/web/src/app/layout.tsx` & `apps/web/src/app/globals.css` | Root `<MissionProgressProvider>` wiring and top-layer `<dialog>` entry/exit transitions (`@starting-style`, `transition-behavior: allow-discrete`) |
| `apps/web/src/app/api/generate/route.ts` | Validates `characterSlot` + optional `selfie2` (`<= 10 MB`, MIME, magic bytes) + R2 upload & atomic rollback |
| `apps/web/src/app/api/jobs/reconcile-stale/route.ts` | Authenticated endpoint that atomically marks orphaned in-progress jobs (`>10 min`) as failed and restores deducted credits |
| `apps/web/src/app/api/jobs/[jobId]/download/route.ts` | Authenticated download endpoint serving single presigned R2 attachment URLs (`single`), batch attachment URLs (`all`), or a PKZIP archive (`zip`) |
| `apps/web/src/lib/zip.ts` & `apps/web/src/lib/downloads.ts` | Zero-dependency PKZIP 2.0 STORE archive builder and browser download trigger helpers (`single`, staggered `all`, `zip`) |

---

## 3. TWO-STAGE DIRECT GEMINI ARCHITECTURE (`@google/genai` + `GEMINI_API_KEY`)
Use the official **`@google/genai`** SDK authenticated via **`GEMINI_API_KEY`** (Google AI Studio key for local CLI execution and Cloud Run secret injection).
- Enforce structured JSON outputs via Zod v4 native `z.toJSONSchema()` passed to `config.responseJsonSchema` with `config.responseMimeType: "application/json"`.
- **Offline Annotator Model (`GEMINI_ANNOTATOR_MODEL`):** Default `gemini-3.8-flash`.
- **Runtime Prompt Director Model (`GEMINI_DIRECTOR_MODEL`):** Default `gemini-3.5-flash-lite`.

---

## 4. STAGE A: LOCAL TEMPLATE ANNOTATOR CLI (`scripts/annotate-templates.ts`)
Eliminates writing and maintaining split male/female/couple prompts manually for every scene template.

### 4.1 Local Master Asset Layout
```text
assets/
└── templates/
    └── <template-id>/
        ├── base.{jpg,png,webp}         # Required primary scene/character template
        ├── destination.{jpg,png,webp}  # Optional second world for world_transition videos
        └── meta.json                   # Optional overrides (worldId, title, supportedOutputTypes, defaultAspectRatio)
```

### 4.2 Annotator CLI Behavior & Outputs
- **Shared Schemas (`packages/shared/src/annotations.ts`):** Defines and exports `TemplateMode`, `TemplateStyle`, `CharacterSlot`, `TargetAspectRatio`, `ReplaceableSlotAnnotation`, `TemplateAssetAnnotation`, and their corresponding Zod v4 schemas; re-exported from `packages/shared/src/index.ts`.
- **Generated Manifest (`packages/shared/src/generated/template-annotations.json`):** Tracked in git so `apps/web` and `apps/worker` consume template metadata without bundling raw binaries (`assets/templates/**` is ignored by `.antigravityignore`).
- **Pre-Resize & Incremental Hashing:** Before sending master assets to Gemini (`GEMINI_ANNOTATOR_MODEL=gemini-3.8-flash`), `scripts/annotate-templates.ts` resizes images via `sharp` to `<= 1 MP` (`1024px` longest edge) and computes a SHA-256 hash of each source file. Existing unchanged entries are skipped unless `--force` is passed.
- **Manual Override Lock (`"locked": true`):** Any entry marked `"locked": true` in `template-annotations.json` is never overwritten by re-annotation, preserving hand-tuned slot descriptions.
- **Compliance Warnings:** `complianceFlags` (`hasVisibleLogoOrText`, `hasWatermark`, `hasVisibleWeapon`, `notes`) are surfaced as terminal warnings during annotation so problematic source templates can be cleaned up before publishing.
- **R2 Sync (`--sync-r2`):** Optionally converts master `base` and `destination` assets to `<= 1 MP` WebP and uploads them to Cloudflare R2 at `templates/{templateId}/{role}.webp`, recording `r2Url` in the manifest.
- **Template Registry (`packages/shared/src/templates.ts`):** Merges `template-annotations.json` into template lookup helpers with safe v1.0 fallbacks when a template has not yet been annotated locally.

---

## 5. STAGE B: RUNTIME GEMINI PROMPT DIRECTOR (`apps/worker/src/services/promptDirector.ts`)
- **Model & Structured Output:** Uses `@google/genai` with `GEMINI_DIRECTOR_MODEL` (default `gemini-3.5-flash-lite`), `config.responseMimeType: "application/json"`, and `config.responseJsonSchema` generated via `z.toJSONSchema(PromptDirectorResultSchema)`.
- **Co-Located Schema (`apps/worker/src/services/promptDirector.ts`):**
  - `PromptDirectorResultSchema` validates `validUpload` (`boolean`), `rejectionReason` (`string | null`), `resolvedSlot` (`"solo" | "male_lead" | "female_lead" | "duo_both"`), `fluxPrompts` (`1..5` strings — 5 distinct angle/lighting variations for `selfie_pack`, 1 hero prompt for video jobs), and `klingPrompt` (`string | null` — timed `5s`/`10s` reference-to-video script for video jobs, `null` for `selfie_pack`).
- **System Prompt & Few-Shot Examples (`apps/worker/src/prompts/directorSystemPrompt.ts`):**
  - **Selfie Gatekeeper:** Evaluates uploaded selfies *before* any `fal.ai` calls. Rejects unusable inputs (no visible human face, extreme obstruction/blur, inappropriate content) by setting `validUpload: false` and a clear `rejectionReason`, triggering an immediate atomic credit refund via `markJobFailedAndRefund`.
  - **Deterministic Non-Conditional Slot Routing:** Resolves `requestedSlot` (`auto`, `solo`, `male_lead`, `female_lead`, `duo_both`) against the template's `replaceableSlots` and uploaded selfies (`selfie1`, optional `selfie2` in Couples Mode). Emits concrete, single-outcome prompts with zero conditional `if/else` phrasing.
  - **Ordered Reference Indexing:**
    - FLUX.2 prompts address `@image1` (template master), `@image2` (resized selfie 1), and `@image3` (optional resized selfie 2 for `duo_both`).
    - Kling prompts address `@Image1` (Step 1 hero image), optional `@Image2` (destination scene for `world_transition`), `@Image3` / `@Image4` (resized subject selfies as identity anchors).
  - **Compliance & Hygiene:** Enforces zero prohibited franchise/studio/city/character names and zero weapon/crime/violence terms. Includes 3 few-shot gold examples (solo portrait, duo auto/explicit swap, and world-transition couples video).
- **Zero-Cost Mock Mode (`AI_MOCK_MODE=true`):** Bypasses live Gemini API calls and returns deterministic mock `PromptDirectorResult` outputs so end-to-end testing remains `$0`.

---

## 6. `sharp` COST GUARDRAIL & UPGRADED MEDIA PROVIDERS

### 6.1 Image Preparation (`apps/worker/src/services/imagePrep.ts`)
- Every customer selfie (and template image if not already `<= 1 MP` WebP) is processed with `sharp` using `.rotate()` (respecting EXIF orientation) and resized so the longest edge is `<= 1024px` and total pixel count is `<= 1 MP`.
- Resized temporary inputs are uploaded to R2 (`uploads/raw/{userId}/{jobId}-prep-*.webp` or `.jpg`) so `fal.ai` and Gemini receive compact, orientation-corrected URLs.

### 6.2 `FalImageProvider` (`apps/worker/src/providers/fal.ts`)
- **Model (`FAL_IMAGE_MODEL`):** Default `fal-ai/flux-2-pro/edit`.
- **Payload:** Passes ordered `image_urls` (`[templateUrl, resizedSelfie1Url, resizedSelfie2Url?]`) matching `@image1`, `@image2`, `@image3` references in `fluxPrompts`.
- **Under-1-MP Output Dimensions by Target Aspect Ratio:**
  - `4:5` -> `896x1120`
  - `9:16` -> `720x1280`
  - `16:9` -> `1280x720`

### 6.3 `FalVideoProvider` (`apps/worker/src/providers/fal.ts`)
- **Model (`FAL_VIDEO_MODEL`):** Default `kling/v4/flash/reference-to-video`.
- **Resolution (`FAL_VIDEO_RESOLUTION`):** Explicit `resolution: "720p"`.
- **Reference Anchoring:**
  - `start_image_url`: Step 1 hero image (`heroUrl`).
  - `image_urls`: `[heroUrl, destinationUrl?, resizedSelfie1Url, resizedSelfie2Url?]`.
  - **Strict Rules:** NEVER pass a destination scene into `end_image_url`, and NEVER attach video clips as reference elements.
  - **Moderation Safety:** Maps upstream content-moderation rejections cleanly into user-friendly failure messages so `markJobFailedAndRefund` refunds credits atomically.

---

## 7. FFMPEG POST-PROCESSING (`apps/worker/src/services/ffmpeg.ts`)
- **Dynamic Aspect-Ratio Normalization:** Scales and pads clips to match the job's `targetAspectRatio` (`4:5` -> `1080x1350`, `9:16` -> `1080x1920`, `16:9` -> `1920x1080`) at `30fps`, `yuv420p`, `libx264 -preset fast -crf 20 -movflags +faststart`.
- **Native Stereo Audio Preservation:** Runs `ffprobe` on the generated clips to detect whether a native Kling stereo audio stream exists:
  - If native audio exists and `RETRO_AUDIO_URL` is configured, ducks and mixes `RETRO_AUDIO_URL` underneath via `amix`.
  - If native audio exists and `RETRO_AUDIO_URL` is unset, preserves the native stereo audio track directly.
  - Uses `anullsrc` silent stereo track ONLY when the input clip has no audio stream (and `RETRO_AUDIO_URL` is unset).
- **Zero-FFmpeg Portrait Mock & Binary Overrides:** `generateMockRetroImage()` renders `AI_MOCK_MODE=true` portrait packs directly via `sharp` SVG-to-PNG without requiring a local `ffmpeg` binary, while `FFMPEG_PATH` / `FFPROBE_PATH` optionally override binary locations for video operations.

---

## 8. FRONTEND `/studio` COUPLES MODE, LIVE MISSION OVERLAY, GLOBAL WIP INDICATOR & `/api/generate`
- **`apps/web/src/components/StudioClient.tsx`:**
  - Retains the Obsidian/Gold/Coral AAA HUD design system and 4-step Mission Briefing layout.
  - On duo-capable templates, displays a HUD character-slot pill selector (`Auto-Detect`, `Male Lead`, `Female Lead`, `Couples Mode (2 Photos)`).
  - Selecting `Couples Mode (2 Photos)` reveals a side-by-side 2nd selfie dropzone (`selfie2`) alongside the primary selfie dropzone.
  - Smoothly scrolls back to the stepper (`#studio-step-nav`, respecting `prefers-reduced-motion`) on step transitions, gates Step 04 completion on Step 03 upload readiness + Step 04 visit/selection, and renders `clipBadgePosition="bottom-right"` + eager LCP `priority` on above-the-fold Step 2 cards.
  - Clicking **Launch Mission** immediately scrolls to the top (`#studio-progress-hud`, respecting `prefers-reduced-motion`) to reveal the inline process banner and opens the dismissible `<dialog>` **Mission Progress Overlay** (`MissionProgressOverlay`) with instant uploading/queuing feedback, `"Check in Media Vault"` (`/gallery`), and `"Stay in Studio"` / dismiss actions (inverting to primary `"Return to Studio"` on launch failures and formatting timeout errors consistently via `formatJobErrorMessage`).
- **`apps/web/src/components/AssetSlot.tsx` & `apps/web/src/lib/assets.ts`:**
  - Optional `imageSrc` / `videoSrc` slots render the HUD corner-bracket placeholder without firing HTTP 404 requests for unplaced assets, support `clipBadgePosition` (`top-right` | `bottom-right`) to prevent badge collisions, and set `loading="eager"` when `priority` is true.
- **`apps/web/src/components/MissionProgressProvider.tsx`, `MissionProgressOverlay.tsx`, `GlobalMissionIndicator.tsx`:**
  - App-wide Firestore `jobs` subscription mounted in `apps/web/src/app/layout.tsx` tracking active user jobs in real time across routes.
  - Outside `/studio` and `/gallery` (Media Vault), `GlobalMissionIndicator` displays a floating HUD work-in-progress pill (`Mission In Progress` / `N Missions Running` + live percentage) that opens the native top-layer `<dialog>` summary overlay of running tasks with a `"Check in Media Vault"` button.
- **`apps/web/src/app/api/generate/route.ts`:**
  - Validates `characterSlot` (`auto | solo | male_lead | female_lead | duo_both`) and optional `selfie2` (`<= 10 MB`, `image/jpeg | image/png | image/webp`, binary magic bytes).
  - Uploads `selfie2` to R2 at `uploads/raw/{uid}/{jobId}-2.{ext}` (`private, max-age=86400`).
  - Stores `requestedSlot`, `rawSelfieUrl2` (when provided), and `targetAspectRatio` on `jobs/{jobId}` in Firestore (`packages/shared/src/types.ts`).
  - Dispatches `/process-job` with configurable `WORKER_DISPATCH_TIMEOUT_MS` (default `20000`), 1 fast retry on transient non-timeout errors (`502`/`503`/`504` or fast network errors), structured server-side diagnostic logging, sanitized user-facing Firestore error text, and a `queued`-only guard in `refundFailedDispatch` paired with atomic `claimJobForProcessing` in `apps/worker/src/services/firebase.ts` so late worker invocations and rollbacks never race.
  - Preserves atomic credit deduction (including optional `COUPLES_MODE_EXTRA_CREDITS`, default `0`) and `refundFailedDispatch` rollback on upload or dispatch failure.
- **`apps/web/src/app/api/jobs/reconcile-stale/route.ts` & Worker Stale-Job Sweep:**
  - Automatically reconciles orphaned in-progress jobs idle longer than `STALE_JOB_TIMEOUT_MS` (default `600000` ms / 10 minutes), triggered by `MissionProgressProvider` when a user has stale running jobs and on worker startup / every 5 minutes via `reconcileStaleJobs()`, atomically marking them failed and restoring credits once.
- **`apps/web/src/app/api/jobs/[jobId]/download/route.ts`, `GalleryClient.tsx` & `StudioClient.tsx`:**
  - Replaces cross-origin `<a target="_blank" download>` links with authenticated `POST /api/jobs/[jobId]/download` downloads (validating Firebase Auth ownership `userId === decoded.uid`).
  - Supports **Download MP4** / lightbox **Download HD PNG** (`single` 5-minute presigned R2 attachment URL via `ResponseContentDisposition: attachment`), **Download ZIP** (`zip` PKZIP archive built via `createZipBuffer`), and **All 5 PNGs** (`all` staggered multi-file attachment downloads) across Media Vault and Studio.

---

## 9. V2.0 ENVIRONMENT VARIABLES
Root `.env.example` (for local CLI & monorepo tooling), `apps/web/.env.example`, and `apps/worker/.env.example` include:
- `GEMINI_API_KEY` — Google AI Studio API key for `@google/genai`
- `GEMINI_ANNOTATOR_MODEL` — Default `gemini-3.8-flash`
- `GEMINI_DIRECTOR_MODEL` — Default `gemini-3.5-flash-lite`
- `FAL_IMAGE_MODEL` — Default `fal-ai/flux-2-pro/edit`
- `FAL_VIDEO_MODEL` — Default `kling/v4/flash/reference-to-video`
- `FAL_VIDEO_RESOLUTION` — Default `720p`
- `COUPLES_MODE_EXTRA_CREDITS` — Default `0`
- `WORKER_DISPATCH_TIMEOUT_MS` — Default `20000` (clamped `3000`–`60000` ms)
- `STALE_JOB_TIMEOUT_MS` — Default `600000` (10 minutes; clamped `60000`–`3600000` ms)

---

## 10. PHASED EXECUTION PLAN
1. **Phase 2A — Docs, Rules & Env Alignment:** Align `docs/specs/spec-v1.md`, `docs/specs/spec-v2.md`, `docs/spec.md`, `GEMINI.md`, `.antigravityignore`, `assets/templates/`, and `.env.example` files.
2. **Phase 2B — Shared Schemas & Local Template Annotator CLI:** Implement `packages/shared/src/annotations.ts`, empty `packages/shared/src/generated/template-annotations.json`, updated `types.ts`/`templates.ts`, and `scripts/annotate-templates.ts` (`npm run annotate:templates`).
3. **Phase 2C — Worker Media Pipeline:** Install `@google/genai`, `sharp`, `zod` in `apps/worker`; implement `imagePrep.ts`, `directorSystemPrompt.ts`, `promptDirector.ts`, upgraded `fal.ts`, dynamic `ffmpeg.ts`, and `pipeline.ts`.
4. **Phase 2D — Frontend `/studio` Couples Mode & `/api/generate`:** Add HUD role selector + 2nd selfie dropzone in `StudioClient.tsx`, extend `/api/generate` validation/R2 upload/Firestore fields, and run full workspace `typecheck` and `build`.
