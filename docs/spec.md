# Era V Studio — Master Specification Index

This directory tracks the versioned build specifications and operational guides for **Era V Studio**.

## Active & Archived Specifications
- **[v3.0 Upgrade Specification (Active — Phase 1 & Phase 2)](./specs/spec-v3.md)** — Role-based `/admin` dashboard (`super_admin`, `support`, `content_editor`), Firebase Custom Claims & immutable audit logs: **Phase 1** (Customer Support Lookup, Job Inspector, 1-Click Refunds/Retries, Stuck Jobs, Kill Switches) and **Phase 2** (Dynamic Template CMS, R2 `templates/manifest.json` with 5-min cache + bundled fallback, single-template Worker Gemini Vision annotation, and manual Zod-validated annotation editor).
- **[v2.0 Upgrade Specification (Active)](./specs/spec-v2.md)** — Two-stage `@google/genai` architecture (Offline Template Annotator CLI + Runtime Prompt Director), `sharp` `<= 1 MP` cost guardrails, `fal-ai/flux-2-pro/edit`, `kling/v4/flash/reference-to-video` (`720p`), dynamic aspect-ratio FFmpeg post-processing with native stereo audio preservation, `/studio` Couples Mode, Live Mission Progress Overlay, and Global Work-In-Progress Indicator.
- **[v1.0 Baseline Specification (Archived)](./specs/spec-v1.md)** — Core monorepo foundation, Firebase Auth & `firestore.rules`, Polar.sh + Paystack geo-routed checkout with 72-hour verification window, Cloudflare R2 TTL storage, Hostinger email delivery, and Obsidian/Gold/Coral AAA HUD design system.

## Operational & Agent References
- **[GEMINI.md](../GEMINI.md)** — Non-negotiable legal/brand compliance, architecture boundaries, and v2.0 AI/cost guardrails.
- **[ASSETS_GUIDE.md](./ASSETS_GUIDE.md)** — Public showcase image/video asset slots (`apps/web/public/assets/`).
- **[DEPLOYMENT_AND_COSTS.md](./DEPLOYMENT_AND_COSTS.md)** — Deployment, secrets, Firebase App Hosting, Cloud Run, Cloudflare R2, Polar.sh, Paystack, and Hostinger setup.
