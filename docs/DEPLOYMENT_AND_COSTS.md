# Deployment & Cost Guardrails Guide

This guide covers end-to-end production deployment, environment configuration, lifecycle rules, and cost controls for **Retro Open-World AI Selfie & Video Studio** (`apps/web`, `apps/worker`, `packages/shared`, and optional `services/hostinger-mailer`).

---

## 1. Architecture & Zero-Cost Baseline

| Component | Platform | Cost Tier | Purpose |
| :--- | :--- | :--- | :--- |
| Frontend & API Routes | **Vercel** (`apps/web`) | Hobby ($0/mo) | Next.js App Router UI, Firebase Auth, geo-routed checkout, webhook verification, job dispatch |
| AI & FFmpeg Worker | **Google Cloud Run** (`apps/worker`) | Pay-as-you-go Free Tier | Containerized Node.js + FFmpeg service (`min-instances=0`, `max-instances=3`, `timeout=600s`) |
| Auth & Real-Time DB | **Firebase Auth + Firestore** | Spark / Blaze Free Quota | User profiles, credit balances, idempotent `transactions`, real-time `jobs` (`onSnapshot`) |
| Media Object Storage | **Cloudflare R2** | 10 GB Free + **$0 Egress** | Raw selfies (`uploads/raw/`) and finished HD media (`outputs/`) |
| USD Payments (Global) | **Polar.sh** | Merchant of Record | Handles US sales tax & EU VAT automatically |
| NGN Payments (Nigeria) | **Paystack** | Per-transaction fee | Geo-routed automatically when `x-vercel-ip-country === "NG"` |
| Transactional Email | **Hostinger SMTP / PHP Relay** | Included w/ Hostinger | `nodemailer` SMTP (`smtp.hostinger.com:465`) or `services/hostinger-mailer/send.php` |
| AI Inference | **fal.ai** (`@fal-ai/client`) | Pay-per-use | Face-locked portrait & image-to-video generation (`AI_MOCK_MODE=true` for $0 testing) |

---

## 2. Pre-Deployment: Local Build & Mock Verification

Before deploying, verify all TypeScript workspaces compile cleanly and test the full flow in `$0` mock mode:

```bash
# 1. Install dependencies from monorepo root
npm install

# 2. Type-check all workspaces (packages/shared, apps/worker, apps/web)
npm run typecheck

# 3. Build all workspaces
npm run build

# 4. Run ESLint on apps/web
npm run lint
```

To test end-to-end locally at **$0 AI API cost**:
1. Copy `apps/web/.env.example` to `apps/web/.env.local` and `apps/worker/.env.example` to `apps/worker/.env`.
2. Ensure `AI_MOCK_MODE=true` in `apps/worker/.env` (and `POLAR_ENV=sandbox` in `apps/web/.env.local`).
3. Start both services in separate terminals:
   ```bash
   npm run dev:worker
   npm run dev:web
   ```
4. Verify worker health at `http://localhost:8080/health` (`mockMode: true`).

---

## 3. Firebase Setup (Auth + Firestore)

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).
2. **Authentication:** Enable **Email/Password** and **Google** sign-in providers. Add your Vercel domain and custom domain to **Authorized domains**.
3. **Cloud Firestore:** Create a Firestore database in production mode.
   - Collections used by the app:
     - `users/{userId}` — stores `credits`, `email`, `createdAt`
     - `transactions/{provider}_{transactionId}` — idempotency ledger written by `grantUserCredits`
     - `jobs/{jobId}` — job status (`queued`, `generating_image`, `generating_video`, `post_processing`, `completed`, `failed`), `progress`, `outputUrls`, `thumbnailUrl`, `refunded`
4. **Service Account (Admin SDK):**
   - Go to **Project Settings -> Service accounts -> Generate new private key**.
   - Extract `project_id`, `client_email`, and `private_key` for `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` (used by both `apps/web` and `apps/worker`).
   - Note: When pasting `FIREBASE_PRIVATE_KEY` into Vercel or Cloud Run, preserve `\n` line breaks or wrap in quotes as shown in `.env.example`.

---

## 4. Cloudflare R2 Setup & Lifecycle Rules ($0 Egress)

1. In the Cloudflare Dashboard, open **R2 Object Storage** and create a bucket (e.g., `retro-studio-media`).
2. **Public Access / Custom Domain:** Connect a custom domain (e.g., `media.yourdomain.com`) or enable the `r2.dev` public URL and set it as `R2_PUBLIC_URL` (no trailing slash).
3. **API Tokens:** Create an R2 API Token with **Object Read & Write** permissions on your bucket. Save:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME`
4. **CORS Policy (if using direct browser uploads):** Allow `PUT`/`GET` from `https://yourdomain.com` and `http://localhost:3000`.
5. **Mandatory Lifecycle Rules (Storage Cost Control):**
   In **Bucket -> Settings -> Object lifecycle rules**, add two rules:
   - **Rule 1 — Delete Raw Selfies after 24 hours:**
     - Prefix: `uploads/raw/`
     - Action: **Delete objects** after **1 day (24 hours)**.
   - **Rule 2 — Delete Finished Outputs after 14 days:**
     - Prefix: `outputs/`
     - Action: **Delete objects** after **14 days**.

### 4.1 Security Hardening (Private Bucket Model)
- **Why Public `.r2.dev` URLs Are Not Access-Controlled:** Enabling the public `pub-*.r2.dev` development URL exposes every key in that bucket without authentication or signed tokens. Because keys use predictable `{uid}/{jobId}` prefixes and sequential names (`selfie-1.png`–`selfie-5.png`), anyone holding one URL can guess sibling output frames or raw upload paths (`uploads/raw/{uid}/{jobId}.jpg`) during the 24h TTL (`Cache-Control: private` only controls CDN caching, not R2 read authorization).
- **Recommended Production Lockdown (Preserving `$0` Egress):**
  1. **Disable Public Access / `.r2.dev`** on the user-media bucket (or split into a **private** user-media bucket for `uploads/raw/` and `outputs/` and a separate public bucket for static `templates/`).
  2. **Serve Downloads & Previews via Short-Lived Presigned URLs:** Keep `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` server-only; verify Firebase Auth (`decoded.uid === job.userId`) and issue short-lived S3 presigned `GetObjectCommand` URLs (as `POST /api/jobs/[jobId]/download` already does for single, multi-file, and ZIP attachment downloads).
  3. **Use Independent Random Keys for `uploads/raw/`:** Generate a separate random UUID for raw selfie object keys so raw upload paths cannot be derived from `{jobId}`.

---

## 5. Google Cloud Run Worker (`apps/worker`) + Billing Alerts

`apps/worker/Dockerfile` builds from the **monorepo root** so it can bundle `@retro-studio/shared` alongside `apps/worker` and `ffmpeg`.

### 5.1 Verify Docker Build Locally (Optional)

```bash
# From the monorepo root
docker build -f apps/worker/Dockerfile -t retro-worker:local .
docker run --rm -p 8080:8080 --env-file apps/worker/.env retro-worker:local
```

### 5.2 Deploy to Google Cloud Run

#### One-Command Automated Deploy (Recommended)
Run from the monorepo root to bundle non-secret vars from `apps/worker/.env`, sync secrets to Secret Manager, build via `scripts/cloudbuild.worker.yaml`, and deploy `retro-worker` in a single command ([scripts/deploy-worker.ps1](../scripts/deploy-worker.ps1)):

```powershell
# Preview bundled env vars & secret names (no GCP changes, secrets redacted)
npm run deploy:worker:dry

# Build & deploy to Cloud Run (uses AI_MOCK_MODE from apps/worker/.env)
npm run deploy:worker

# Sync secrets/env vars only without rebuilding container
npm run deploy:worker:env

# Force live AI mode (validates GEMINI_API_KEY and FAL_KEY are present)
powershell -ExecutionPolicy Bypass -File scripts/deploy-worker.ps1 -LiveMode
```

#### Manual `gcloud` Steps
1. Authenticate and set your GCP project:
   ```bash
   gcloud auth login
   gcloud config set project YOUR_GCP_PROJECT_ID
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
   ```
2. Create an Artifact Registry repository (one-time):
   ```bash
   gcloud artifacts repositories create retro-studio \
     --repository-format=docker \
     --location=us-central1 \
     --description="Retro Open-World Studio Worker"
   ```
3. Build and push the container image using Cloud Build (from the **monorepo root**):
   ```bash
   # Use cloudbuild or submit directly with Dockerfile path
   gcloud builds submit . \
     --tag us-central1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/retro-studio/worker:latest \
     --dockerfile=apps/worker/Dockerfile
   ```
   *(If your `gcloud` version does not support `--dockerfile` on `builds submit`, build locally with `docker build -f apps/worker/Dockerfile -t us-central1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/retro-studio/worker:latest .` and run `docker push` after `gcloud auth configure-docker us-central1-docker.pkg.dev`.)*

4. Deploy to Cloud Run with strict **scale-to-zero** and **concurrency/timeout** guardrails:
   ```bash
   gcloud run deploy retro-worker \
     --image us-central1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/retro-studio/worker:latest \
     --region us-central1 \
     --platform managed \
     --allow-unauthenticated \
     --port 8080 \
     --memory 2Gi \
     --cpu 2 \
     --min-instances 0 \
     --max-instances 3 \
     --timeout 600 \
     --no-cpu-throttling \
     --set-env-vars "NODE_ENV=production,AI_MOCK_MODE=false,EMAIL_TRANSPORT=smtp,SMTP_HOST=smtp.hostinger.com,SMTP_PORT=465,FAL_IMAGE_MODEL=fal-ai/flux-pulid,FAL_VIDEO_MODEL=fal-ai/kling-video/v1.6/standard/image-to-video"
   ```
   > **Why these flags matter:**
   > - `--min-instances 0`: Scales to zero when idle ($0 idle cost).
   > - `--max-instances 3`: Prevents runaway billing from traffic spikes.
   > - `--timeout 600`: Allows 30s multi-clip FFmpeg stitching + AI polling to finish cleanly.
   > - `--no-cpu-throttling`: Keeps CPU allocated during background async job processing after `202 Accepted` (or set `WORKER_ASYNC_RESPONSE=false` if awaiting synchronously).
   > - Security: `POST /process-job` enforces `X-Worker-Secret` via constant-time comparison (`crypto.timingSafeEqual`). Store `WORKER_SHARED_SECRET`, `FAL_KEY`, `FIREBASE_PRIVATE_KEY`, `R2_SECRET_ACCESS_KEY`, and `SMTP_PASS` in **Secret Manager** or Cloud Run env vars.

5. Copy the resulting Cloud Run URL (e.g., `https://retro-worker-xxxxxx-uc.a.run.app`) and set it as `WORKER_URL` in Vercel.

### 5.3 Set Up $5 & $10 Google Cloud Billing Alerts

1. Open **Google Cloud Console -> Billing -> Budgets & alerts**.
2. Click **Create budget**, select your project, and set the target amount to **$10.00**.
3. Configure threshold rules at:
   - **50% ($5.00)** — Actual spend email alert
   - **90% ($9.00)** — Actual spend email alert
   - **100% ($10.00)** — Actual + Forecasted spend email alert
4. Optionally add a **$5.00** hard-alert budget for early warning during initial launch.

---

## 6. Vercel Deployment (`apps/web`)

1. Install and authenticate the Vercel CLI:
   ```bash
   npm i -g vercel
   vercel login
   ```
2. Link and deploy from the monorepo root (or configure Root Directory as `apps/web` in the Vercel Dashboard with Build Command `cd ../.. && npm run build:shared && npm run build:web`):
   ```bash
   # Recommended: link project via Vercel Dashboard with Root Directory = apps/web
   # and Install Command = npm install (from repo root)
   vercel --prod
   ```
3. Configure **all environment variables** from `apps/web/.env.example` in **Vercel Project Settings -> Environment Variables**:
   - `NEXT_PUBLIC_APP_URL` (e.g., `https://yourdomain.com`)
   - `NEXT_PUBLIC_SUPPORT_EMAIL` (e.g., `support@yourdomain.com`)
   - `INITIAL_FREE_CREDITS=0`
   - All `NEXT_PUBLIC_FIREBASE_*` and `FIREBASE_*` variables
   - All `R2_*` variables
   - `WORKER_URL` (your Cloud Run URL) & `WORKER_SHARED_SECRET` (must match `apps/worker`)
   - Polar.sh & Paystack keys (see Sections 7 & 8)

---

## 7. Polar.sh Setup (USD / Global Checkout)

1. **Sandbox First:** Create an account at [sandbox.polar.sh](https://sandbox.polar.sh/) while `POLAR_ENV=sandbox`.
2. Create **3 one-time digital products** matching `packages/shared/src/pricing.ts`:
   - **Starter Pack (6 Credits):** `$4.99` -> copy Product ID to `POLAR_PRODUCT_ID_STARTER`
   - **Creator Pack (18 Credits):** `$12.99` -> copy Product ID to `POLAR_PRODUCT_ID_CREATOR`
   - **Legend Pack (45 Credits):** `$29.99` -> copy Product ID to `POLAR_PRODUCT_ID_LEGEND`
3. Create an Organization Access Token (`POLAR_ACCESS_TOKEN`).
4. **Webhook Configuration:**
   - Endpoint URL: `https://yourdomain.com/api/webhooks/polar`
   - Event: `order.paid`
   - Copy the signing secret to `POLAR_WEBHOOK_SECRET`.
5. **Going Live:**
   - Ensure `/terms`, `/privacy`, `/refunds`, `/pricing`, and `NEXT_PUBLIC_SUPPORT_EMAIL` are live on your production domain for Polar compliance review.
   - Recreate the 3 products on [polar.sh](https://polar.sh/), update the `POLAR_PRODUCT_ID_*`, `POLAR_ACCESS_TOKEN`, and `POLAR_WEBHOOK_SECRET` env vars, and set `POLAR_ENV=production`.

---

## 8. Paystack Setup (NGN / Nigeria Checkout)

1. Sign in to the [Paystack Dashboard](https://dashboard.paystack.com/).
2. Use **Test Mode** keys first (`sk_test_...` / `pk_test_...`), then switch to **Live Mode** (`sk_live_...` / `pk_live_...`) after business verification:
   - `PAYSTACK_SECRET_KEY`
   - `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`
3. **Webhook Configuration:**
   - In **Settings -> API Keys & Webhooks**, set the **Webhook URL** to:
     `https://yourdomain.com/api/webhooks/paystack`
   - `apps/web/src/app/api/webhooks/paystack/route.ts` reads the raw request body (`await req.text()`), verifies `x-paystack-signature` using `HMAC-SHA512`, and calls `grantUserCredits` on `charge.success`.
4. **Geo-Routing:** Requests from Nigeria (`x-vercel-ip-country === "NG"`) automatically default to NGN (₦7,500 / ₦19,500 / ₦45,000) via Paystack, while users in all regions can switch manually using the `USD ($) | NGN (₦)` toggle on `/pricing`.

---

## 9. Hostinger DNS, SMTP & Optional PHP Mail Relay

### 9.1 DNS & Custom Domain
1. Point your root domain (`yourdomain.com`) and `www` to Vercel (`A` record `76.76.21.21` / `CNAME` `cname.vercel-dns.com`).
2. Point `media.yourdomain.com` to Cloudflare R2 via Cloudflare DNS.
3. Ensure Hostinger email DNS records (**MX**, **SPF**, **DKIM**, **DMARC**) remain intact so transactional emails do not land in spam.

### 9.2 Option A — Direct Hostinger SMTP (`EMAIL_TRANSPORT=smtp`, Default)
In `apps/worker`:
```env
EMAIL_TRANSPORT=smtp
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=noreply@yourdomain.com
SMTP_PASS=your-hostinger-mailbox-password
EMAIL_FROM_NAME=Neon Coast Studio
EMAIL_FROM_ADDRESS=noreply@yourdomain.com
```

### 9.3 Option B — Hostinger PHP Relay (`EMAIL_TRANSPORT=hostinger_php`)
Use this if Cloud Run outbound SMTP ports are restricted or you prefer sending via Hostinger's local web server:
1. See [services/hostinger-mailer/README.md](../services/hostinger-mailer/README.md) for full instructions.
2. Optionally run `composer install --no-dev --optimize-autoloader` inside `services/hostinger-mailer/`.
3. Upload `send.php`, `.env`, `.htaccess`, and `vendor/` to `public_html/mailer/`.
4. Set in `apps/worker`:
   ```env
   EMAIL_TRANSPORT=hostinger_php
   HOSTINGER_MAILER_URL=https://yourdomain.com/mailer/send.php
   HOSTINGER_MAILER_SECRET=your-long-random-secret
   ```

---

## 10. Unit Economics & Cost Guardrails Summary

- **Credits are never unlimited:** Every generation deducts credits atomically before queuing (`apps/web/src/app/api/generate/route.ts`).
- **Automatic Refund Safety:** Permanent worker failures after retries refund credits exactly once (`refunded: true` guard in `apps/worker/src/services/pipeline.ts`).
- **Pack Pricing Reference (`packages/shared/src/pricing.ts`):**
  - **Selfie Pack (5 images):** 2 credits
  - **5s Video (1080p):** 4 credits
  - **10s Video (1080p, Recommended):** 6 credits
  - **30s Cinematic Video (3x10s stitched):** 18 credits
  - **Starter (6 credits):** `$4.99` / `₦7,500`
  - **Creator (18 credits):** `$12.99` / `₦19,500`
  - **Legend (45 credits):** `$29.99` / `₦45,000`
