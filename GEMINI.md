# Project Rules: Era V Studio (v2.0)

## 1. Strict Legal, Brand & Moderation Compliance
- NEVER mention prohibited third-party franchise, studio, city, or trademarked character names anywhere in UI copy, URLs, SEO metadata, code comments, filenames, JSON annotations, or AI prompts.
- Frame everything strictly as original **"Era V Studio"**, **"West Coast Heist — Era V Farewell"**, **"Chapter V → Chapter VI Transition"**, and **"Multi-World Tribute Aesthetics"** so Polar.sh and Paystack compliance reviews pass.
- NEVER emit weapon, crime, or violence trigger words inside image or video prompts.

## 2. Spec Versioning & Architecture Boundaries
- `docs/spec.md` is the version index; `docs/specs/spec-v1.md` is the archived baseline; `docs/specs/spec-v2.md` is the active upgrade specification.
- Monorepo layout: `apps/web` (Next.js 16.4 App Router on Firebase App Hosting / Vercel), `apps/worker` (Node.js 20 + Express + FFmpeg + Sharp Docker service on Google Cloud Run), `packages/shared` (types, annotations schema/JSON, templates, pricing), `scripts/` (local CLI tools), `services/hostinger-mailer` (optional PHP relay).
- **Web (`apps/web`)** handles UI, Firebase Auth, real-time Firestore `onSnapshot`, checkout/webhooks/verification, and job dispatch ONLY. Never place FFmpeg, `sharp` heavy media pipelines, or long AI waits inside Next.js API routes. Support both `ADMIN_FIREBASE_*` and `FIREBASE_*` Admin SDK env vars.
- **Worker (`apps/worker`)** handles `sharp` resizing, Gemini Prompt Director (`@google/genai`), `fal.ai` image/video calls (`@fal-ai/client`), FFmpeg aspect-ratio/audio post-processing, Cloudflare R2 uploads, atomic failure refunds, and Hostinger email delivery.
- **Storage:** Store all raw uploads (`uploads/raw/`, 24h TTL), finished outputs (`outputs/`, 14d TTL), and synced master templates (`templates/`) in Cloudflare R2 for `$0` egress.

## 3. v2.0 AI Pipeline & Cost Guardrails
- **Two-Stage Gemini (`@google/genai` + `GEMINI_API_KEY`):**
  - Offline CLI (`scripts/annotate-templates.ts`, `GEMINI_ANNOTATOR_MODEL=gemini-3.8-flash`) catalogs local `assets/templates/` into `packages/shared/src/generated/template-annotations.json` (types/Zod schemas in `packages/shared/src/annotations.ts`).
  - Runtime Prompt Director (`apps/worker/src/services/promptDirector.ts`, `GEMINI_DIRECTOR_MODEL=gemini-3.5-flash-lite`) validates customer selfies BEFORE calling `fal.ai`, routes gender/character slots deterministically (including **Couples Mode `duo_both`**), and outputs strict Zod JSON (`PromptDirectorResult`) with zero conditional `if/else` phrasing.
- **`sharp` Cost Guardrail:** Always resize customer selfies and template inputs to `<= 1 MP` (max `1024px` longest edge, `.rotate()`) before calling Gemini or `fal.ai`.
- **Image Model (`FAL_IMAGE_MODEL`):** Default `fal-ai/flux-2-pro/edit` using ordered `image_urls` (`@image1` template, `@image2` selfie 1, `@image3` selfie 2) and under-1-MP output dimensions (`896x1120` for 4:5, `720x1280` for 9:16, `1280x720` for 16:9).
- **Video Model (`FAL_VIDEO_MODEL`):** Default `kling/v4/flash/reference-to-video` with explicit `resolution: "720p"` (`FAL_VIDEO_RESOLUTION`), `start_image_url` = Step 1 hero image, and `image_urls` = `[heroUrl, destinationUrl?, resizedSelfie1Url, resizedSelfie2Url?]`. NEVER pass a destination scene into `end_image_url`, and NEVER attach video clips as reference elements.
- **FFmpeg:** Preserve each template's target aspect ratio (`4:5`, `9:16`, `16:9`) and preserve Kling's native stereo audio (mix `RETRO_AUDIO_URL` underneath only if set; use `anullsrc` only if input has no audio stream).

## 4. Payments, Credits & Safety Rules (v1.0 Preserved)
- Strictly credit-based model (no unlimited plans).
- Dual checkout: `x-vercel-ip-country === "NG"` -> Paystack (NGN), else Polar.sh (USD), with manual `USD | NGN` toggle, 72-hour pending transaction TTL, hybrid webhook + `/api/checkout/verify` confirmation, and shared idempotent `grantUserCredits` Firestore transaction.
- Job creation atomically deducts credits before queuing; upload gatekeeper rejections, moderation rejections, dispatch failures, and permanent worker failures atomically refund credits once (`refunded: true` guard).
- Always keep `AI_MOCK_MODE=true` working end-to-end at `$0` AI cost.

## 5. Coding & Quota Discipline
- Stay strictly within the active Phase requested; do NOT perform unrequested refactors or alter working v1 auth, payment, Firestore rules, or HUD styling.
- Always run `npx tsc --noEmit` (or workspace `typecheck`) after finishing a phase and fix all errors before stopping.
- Present destructive shell commands (`rm -rf`, database wipes, live deploys) for confirmation before running.