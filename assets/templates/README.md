# Local Master Template Assets

Place high-resolution source template images here by `<template-id>` for offline Gemini Vision annotation and optional Cloudflare R2 sync. Raw media binaries under `assets/templates/**` are ignored by `.antigravityignore` and should stay out of AI context.

## Folder Convention

```text
assets/
└── templates/
    └── <template-id>/
        ├── base.{jpg,png,webp}         # Required primary scene/character template
        ├── destination.{jpg,png,webp}  # Optional second world for world-transition videos
        └── meta.json                   # Optional overrides (worldId, title, supportedOutputTypes, defaultAspectRatio)
```

## Example `meta.json`

```json
{
  "worldId": "west-coast-heist",
  "title": "The Final Squad Selfie",
  "supportedOutputTypes": ["selfie_pack", "video_5s", "video_10s"],
  "defaultAspectRatio": "4:5"
}
```

## Usage (Phase 2B)

- `npm run annotate:templates` — Scans `assets/templates/`, resizes images to `<= 1 MP` with `sharp`, annotates slots via `@google/genai` (`GEMINI_ANNOTATOR_MODEL`), and writes `packages/shared/src/generated/template-annotations.json`.
- `npm run annotate:templates -- --sync-r2` — Also uploads `<= 1 MP` WebP masters to Cloudflare R2 at `templates/{templateId}/{role}.webp` and records `r2Url`.
