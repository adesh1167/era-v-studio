# Master Build Specification: Era V Studio — Multi-World Tribute & Video Generator

We are building a production-ready, 95%+ automated AI web application (**Era V Studio**) styled like a modern AAA game launcher and mission briefing console, built for gamers, YouTubers, TikTokers, and streamers celebrating the cultural transition from a decade-long West Coast heist era ("Chapter V") to the incoming coastal era ("Chapter VI").

Users upload a selfie, select a Game World and tribute scene, and spend purchased credits to generate either:
1. **HD AI Selfie Pack (5 stylized Era V Farewell portraits)**
2. **AI-Generated Transition Video (5s / 10s default clip for TikTok/Reels/Shorts, or a 30s stitched multi-clip cinematic finale)**

---

## 1. NON-NEGOTIABLE LEGAL & COMPLIANCE RULES (CRITICAL)
To protect payment processor approval (Polar.sh & Paystack) and prevent DMCA takedowns:
- **NEVER** use prohibited third-party franchise, studio, city, or trademarked character names anywhere in UI copy, URLs, SEO metadata, code comments, sample galleries, asset filenames, or prompt templates.
- Frame all branding, worlds, and scenes as original **"West Coast Heist — Era V Farewell"**, **"Chapter V → Chapter VI Transition"**, and **"Multi-World Tribute Aesthetics"** (*The Final Squad Selfie*, *Era V → Era VI Cinematic Transition*, *Iconic Loading Screen Portrait*, *Hillside Mansion Farewell*, *Getaway Car Sunset*, *Desert Outlaw Campfire*).
- Multi-Game World Architecture (`GAME_WORLDS` in `packages/shared/src/templates.ts`):
  - **Live:** `West Coast Heist — Era V Farewell` (`west-coast-heist`)
  - **Coming Soon (Locked / Notify Me):** `Frontier Outlaws — Wild West Tribute` (`frontier-outlaws`), `Midnight Drift Syndicate` (`midnight-drift`), `Post-Apocalyptic Wasteland` (`post-apocalyptic-wasteland`)
- Maintain dedicated compliance pages for **Terms of Service** (`/terms`), **Privacy Policy** (`/privacy`), **Refund Policy** (`/refunds`), and **Pricing** (`/pricing`), plus display `NEXT_PUBLIC_SUPPORT_EMAIL` in the footer (`SiteFooter.tsx`).

---

## 2. TARGET ARCHITECTURE & ZERO-COST INFRASTRUCTURE
Clean TypeScript monorepo using npm workspaces (`node >= 22.0.0`):

```text
/
├── apps/
│   ├── web/                     # Next.js 16.4 (App Router, React 19, Tailwind CSS v4, Framer Motion, Lucide) -> Firebase App Hosting / Vercel
│   └── worker/                  # Node.js 20 + Express + FFmpeg Docker service -> Google Cloud Run
├── packages/
│   └── shared/                  # Shared types, GAME_WORLDS, 6 Era V templates, prompt builders, credit packs
├── services/
│   └── hostinger-mailer/        # Optional secure PHP email relay (send.php) for Hostinger Premium hosting
├── docs/
│   ├── spec.md                  # Master specification
│   ├── ASSETS_GUIDE.md          # Image/video asset slot guide for public/assets/
│   └── DEPLOYMENT_AND_COSTS.md  # Step-by-step deployment, Firebase, R2, Polar, Paystack & Hostinger setup
├── apphosting.yaml              # Firebase App Hosting runtime & secret configuration (era-v-web)
├── firebase.json                # Firebase App Hosting, Firestore rules/indexes, and Auth provider config
├── firestore.rules              # Strict Cloud Firestore security rules (Standard edition)
├── firestore.indexes.json       # Firestore index definitions
├── GEMINI.md                    # Project compliance, design system, and architecture rules
└── package.json                 # Root workspace scripts (dev, build, apphosting:build, typecheck, lint)
```

### Platform Responsibilities & Cost Guardrails
1. **Firebase App Hosting / Vercel (`apps/web`):** Next.js App Router frontend (`cacheComponents: true`, `partialPrefetching: true`, `@tailwindcss/turbopack`), dynamic Open Graph card (`opengraph-image.tsx`), Firebase Auth UI, real-time Firestore `onSnapshot` listeners, and serverless API routes (`/api/*`) for checkout initialization, transaction verification, webhooks, and job dispatch. Supports both `ADMIN_FIREBASE_*` (for Firebase App Hosting where `FIREBASE_` is reserved) and `FIREBASE_*` Admin SDK environment variables. Never run FFmpeg or long AI waits in Next.js routes.
2. **Google Cloud Run (`apps/worker`):** Containerized Node.js 20-slim worker with `ffmpeg` installed in `apps/worker/Dockerfile`. Handles AI Image (`@fal-ai/client`), AI Video (`@fal-ai/client`), 30s clip stitching with last-frame extraction, audio/watermark overlays, Cloudflare R2 uploads, atomic failure refunds, and email notifications (`min-instances=0`, `max-instances=3`).
3. **Firebase Auth + Cloud Firestore:** Google Sign-In + Email/Password auth (`firebase.json`). Firestore stores user profiles (`users/{userId}`), payment transaction logs (`transactions/{provider}_{txId}`), and generation jobs (`jobs/{jobId}`), protected by strict `firestore.rules`:
   - `users/{userId}`: Client can `get` own doc and `create` once with strictly `credits == 0`; `list`, `update`, and `delete` are denied to clients (all credit mutations run via Admin SDK).
   - `jobs/{jobId}`: Client can `read` (`get` and `list`) own jobs (`resource.data.userId == request.auth.uid`); all writes run via Admin SDK.
   - `transactions/{transactionId}`: Completely denied (`read, write: false`) to clients; managed exclusively via Admin SDK.
4. **Cloudflare R2 (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`):** Stores raw uploaded selfies and intermediate continuity frames (`uploads/raw/`, 24h lifecycle auto-delete) and finished HD media (`outputs/`, 14d lifecycle auto-delete) for $0 egress.
5. **Hostinger Premium:** Branded SMTP (`smtp.hostinger.com:465`) via `nodemailer` in `apps/worker`, plus optional `services/hostinger-mailer/send.php` HTTPS relay toggleable via `EMAIL_TRANSPORT=smtp|hostinger_php`.

---

## 3. PRICING, CREDITS & DUAL PAYMENT GATEWAYS (US/EU + NIGERIA)
Strictly credit-based model (no unlimited subscriptions):

### Credit Costs & Packs (`packages/shared/src/pricing.ts`)
- **Generation Costs (`GENERATION_COSTS`):**
  - HD Selfie Pack (5 Images — `selfie_pack`): `2` credits (`5X HD`)
  - 5s Tribute Clip (1080p — `video_5s`): `4` credits (`00:05`)
  - 10s Era Transition (1080p — Recommended — `video_10s`): `6` credits (`00:10`)
  - 30s Cinematic Finale (1080p, 3x 10s stitched — `video_30s`): `18` credits (`00:30`)
- **Credit Packs (`CREDIT_PACKS`, Dual Currency):**
  - **Starter Pack (`starter`, 6 Credits):** `\$4.99` USD (`499` cents) / `₦7,500` NGN (`750000` kobo)
  - **Creator Pack (`creator`, 18 Credits — Most Popular):** `\$12.99` USD (`1299` cents) / `₦19,500` NGN (`1950000` kobo)
  - **Legend Pack (`legend`, 45 Credits):** `\$29.99` USD (`2999` cents) / `₦45,000` NGN (`4500000` kobo)

### Geo-Routed Dual Checkout, Pending Window & Verification
1. **Geo-Routing:** `x-vercel-ip-country === "NG"` defaults to **NGN (₦)** via **Paystack**; all other countries default to **USD (\$)** via **Polar.sh**, with a manual `USD | NGN` toggle on `/pricing`.
2. **Checkout Initialization (`POST /api/checkout/polar`, `POST /api/checkout/paystack`):**
   - Verifies Firebase ID token, ensures user profile exists, creates the gateway checkout session (`@polar-sh/sdk/2026-10` or Paystack `/transaction/initialize`), and records a `pending` transaction in Firestore (`createPendingTransaction`) with a **72-hour verification window** (`PENDING_TRANSACTION_TTL_HOURS = 72`, `expiresAt`).
3. **Webhooks (`POST /api/webhooks/polar`, `POST /api/webhooks/paystack`):**
   - Polar uses `@polar-sh/nextjs` `Webhooks` (`onOrderPaid`); Paystack verifies raw `x-paystack-signature` (HMAC-SHA512 with `timingSafeEqual`) on `charge.success` and validates currency (`NGN`) and minimum amount (`pack.ngnKobo`).
   - Both call the shared idempotent `grantUserCredits` Firestore transaction, which atomically increments `users/{userId}.credits` and promotes an existing `pending` transaction (matching `transactionId` or `checkoutId`) to `completed` (or creates a `completed` record).
4. **Return Verification & Transaction Ledger (`POST /api/checkout/verify`, `GET /api/transactions`):**
   - `POST /api/checkout/verify`: Called automatically on checkout return (`CheckoutReturnBanner` on `/pricing`) and manually via "Confirm Status" in the user's transaction history. Enforces ownership and the 72-hour TTL (marking expired records via `markTransactionStatus`), queries Paystack `/transaction/verify/{reference}` or Polar `polar.checkouts.get({ id })` directly, and grants credits idempotently if paid.
   - `GET /api/transactions`: Returns up to 50 transactions for the authenticated user, lazily marking any overdue `pending` transactions (>72h) as `expired`.

---

## 4. END-TO-END AI PIPELINE & MEDIA WORKER (`apps/worker`)
1. **Job Dispatch (`POST /api/generate` in `apps/web`):**
   - Authenticates Firebase ID token, validates `templateId`, `outputType`, file size (`<= 10 MB`), MIME type (`image/jpeg`, `image/png`, `image/webp`), and binary magic bytes.
   - Runs a Firestore transaction to atomically deduct `creditsCharged` and create `jobs/{jobId}` (`status: "queued"`, `progress: 5`, `refunded: false`).
   - Uploads raw selfie to R2 (`uploads/raw/{uid}/{jobId}.{ext}`, `private, max-age=86400`), and dispatches `POST ${WORKER_URL}/process-job` signed with `X-Worker-Secret` (10s timeout).
   - If R2 upload or worker dispatch fails, `refundFailedDispatch` atomically marks the job `failed` and refunds credits (`refunded: true` guard), returning `502`.
2. **Worker Endpoints (`apps/worker/src/index.ts`):**
   - `GET /health`: Returns `{ status: "ok", service: "retro-openworld-worker", sharedVersion, mockMode }`.
   - `POST /process-job`: Verifies `X-Worker-Secret` with `crypto.timingSafeEqual`. Responds `202 Accepted` immediately and executes `processJob(jobId)` asynchronously by default (`WORKER_ASYNC_RESPONSE !== "false"`), or awaits completion synchronously when `?sync=true` or `WORKER_ASYNC_RESPONSE=false`. An in-memory `activeJobs` Set prevents duplicate concurrent runs of the same `jobId` within an instance.
3. **Pipeline Execution (`apps/worker/src/services/pipeline.ts`):**
   - Progressively updates Firestore (`queued` → `generating_image` → `generating_video` → `post_processing` → `completed`).
   - **Providers (`providers/fal.ts`, `providers/mock.ts`):**
     - `AI_MOCK_MODE=true` uses `MockImageProvider` and `MockVideoProvider` (real FFmpeg `lavfi` 1080x1350 PNG and 1080x1920 30fps H.264 MP4 generation) for $0 end-to-end testing.
     - Production uses `FalImageProvider` (`FAL_IMAGE_MODEL`, default `fal-ai/flux-pulid`, supporting both `reference_image_url` and `/edit` `image_urls` payloads at `1024x1280`) and `FalVideoProvider` (`FAL_VIDEO_MODEL`, default `fal-ai/kling-video/v1.6/standard/image-to-video`).
     - Each upstream AI call is wrapped in `withRetry` (2 retries = 3 attempts, exponential backoff + jitter).
   - **Selfie Pack (`selfie_pack`):** Generates 5 variations (`buildImagePrompt(template.id, i)`), uploads to `outputs/{userId}/{jobId}/selfie-{1..5}.png` (progress `10 → 25 → 40 → 55 → 70 → 85 → 100`).
   - **Video Clips (`video_5s`, `video_10s`, `video_30s`):**
     - Generates 1 hero image (`seed: 42424`) uploaded to `outputs/{userId}/{jobId}/hero.png` (progress `30`).
     - Generates 1 clip (`[5]` or `[10]`) or 3 chained clips (`[10, 10, 10]` for `30s`), calling `extractLastFrame` between `30s` clips and uploading to `uploads/raw/{userId}/{jobId}-frame-{i+1}.jpg` for seamless continuity (progress `35 → 45..75`).
     - **FFmpeg Post-Processing (`services/ffmpeg.ts`):** Normalizes clips to `1080x1920`, `30fps`, `yuv420p`, concatenates multi-clip sequences, attaches looped `RETRO_AUDIO_URL` or silent `anullsrc` AAC (`192k`), optionally renders `ENABLE_PREVIEW_WATERMARK` drawbox badge, encodes `libx264 -preset fast -crf 20 -movflags +faststart`, extracts `thumbnail.jpg` via `extractPosterThumbnail`, and uploads `final.mp4` and `thumbnail.jpg` to R2 (progress `80 → 92 → 100`).
   - **Failure Refund & Email (`services/firebase.ts`, `services/email.ts`):**
     - On permanent failure after retries, `markJobFailedAndRefund` atomically sets `status: "failed"` and refunds `creditsCharged` once (`refunded: true` guard).
     - On completion, `EmailService` sends a notification via `smtp` (`nodemailer` to `smtp.hostinger.com`) or `hostinger_php` (`HOSTINGER_MAILER_URL`), safely catching email errors so completed jobs are never marked failed.

---

## 5. FRONTEND UX & DESIGN SYSTEM (`apps/web`)
- **Theme & Palette (`apps/web/src/app/globals.css`):** Single-source CSS variables for Obsidian (`#09090b`), Asphalt (`#121217`), Elevated Surface (`#181820`), Era V Sun-Bleached Gold (`#f59e0b`), Era VI Sunset Coral (`#f43f5e`), Gradient Via (`#f97316`), and Success Emerald (`#10b981`) with derived tints via `color-mix()`, subtle CSS film-grain overlay (`hud-grain`), glassmorphic HUD panels, and gold-to-coral active borders.
- **Typography (`next/font/google` in `layout.tsx`):** `Bebas Neue` (`--font-bebas-neue`) display headings, `Space Grotesk` (`--font-space-grotesk`) body copy, `JetBrains Mono` (`--font-jetbrains-mono`) telemetry/credits/timers.
- **Icons & Animation:** `lucide-react` exclusively (zero inline `<svg>` illustrations/icons) + `framer-motion` wrapped in `<MotionConfig reducedMotion="user">` (`MotionProvider.tsx`).
- **Reusable UI Kit (`apps/web/src/components/ui/`):** `Alert`, `AuthGate`, `Badge`, `Button`/`ButtonLink`, `Card`, `CreditPackCard`, `LegalDocument`, `MissionCostCarousel`, `SectionHeading`.
- **Asset Slots (`apps/web/src/lib/assets.ts` + `AssetSlot.tsx`):** References `public/assets/` with graceful dark gradient fallbacks (see `docs/ASSETS_GUIDE.md`).
- **Pages:**
  - `/` (`LandingClient.tsx`) — Cinematic Hero with interactive `Raw Selfie → Era V Farewell → Era VI Dusk` preview switcher, Creator Showcase strip, 6 Era V Farewell scene cards, Selectable Game Worlds (`1 Live + 3 Coming Soon` with Notify Me toggles), 3-Step Mission Briefing, Pricing Preview, and FAQ.
  - `/studio` (`StudioClient.tsx`) — Interactive 4-step Mission Briefing console (`01 Select World`, `02 Tribute Scene`, `03 Upload Selfie`, `04 Format & Duration`), persistent loadout summary, and real-time `onSnapshot` 5-stage progress HUD.
  - `/gallery` (`GalleryClient.tsx`) — Era V Media Vault with filter tabs (`All`, `Selfie Packs`, `Videos`, `In Progress`), hover-to-play video previews, native `<dialog>` lightbox, one-click downloads, share links, and monospace 14-day expiry countdown (`getJobExpiryInfo`).
  - `/pricing` (`PricingClient.tsx`) — Geo-routed `USD | NGN` credit pack checkout, `MissionCostCarousel`, automatic `CheckoutReturnBanner` verification, and Transaction History ledger with manual "Confirm Status" re-verification.
  - `/login`, `/signup`, `/terms`, `/privacy`, `/refunds` — Restyled in Obsidian/Gold/Coral HUD aesthetic using `AuthForm` and `LegalDocument`.
