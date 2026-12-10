# Era V Studio — Visual Assets Guide (`apps/web/public/assets/`)

All artwork and preview clips in `apps/web` are wired through [`apps/web/src/lib/assets.ts`](../apps/web/src/lib/assets.ts) and rendered by [`AssetSlot.tsx`](../apps/web/src/components/AssetSlot.tsx).

If a file is not yet present on disk, `AssetSlot` automatically renders a styled dark Obsidian/Gold/Coral photographic fallback without broken-image icons. Drop your real `.webp` images and `.mp4` loops into the paths below and Next.js will display them immediately.

---

## 1. Hero & Before/After Preview Slots

| Public Path | Type | Aspect Ratio | Target Dimensions | Where Used |
| :--- | :--- | :--- | :--- | :--- |
| `/assets/hero-bg.webp` | Image (WebP) | `16:9` | `1920 x 1080` | Full-bleed atmospheric backdrop behind the `/` landing hero (`priority` LCP image) |
| `/assets/hero-before-selfie.webp` | Image (WebP) | `4:5` | `1080 x 1350` | Hero preview tab `01. Raw Selfie` |
| `/assets/hero-after-era-v.webp` | Image (WebP) | `4:5` | `1080 x 1350` | Hero preview tab `02. Era V Farewell` (golden-hour squad selfie output) |
| `/assets/hero-after-era-vi.webp` | Image (WebP) | `4:5` | `1080 x 1350` | Hero preview tab `03. Era VI Dusk` poster frame |
| `/assets/hero-transition-preview.mp4` | Video (MP4, muted loop) | `4:5` | `1080 x 1350` | Plays on hover in hero preview tab `03. Era VI Dusk` |

---

## 2. Era V Farewell Template Slots (`/assets/templates/`)

Used on the `/` landing page grid (`4:3` crop) and `/studio` Character/Scene Select cards (`16:10` crop). Supply `4:5` (`1080 x 1350`) or `4:3` (`1440 x 1080`) WebP artwork with the subject centered in the upper-middle third.

| Template ID | Image Path | Optional Hover Clip (`.mp4`) | Aspect Ratio | Target Dimensions |
| :--- | :--- | :--- | :--- | :--- |
| `final-squad-selfie` | `/assets/templates/farewell-trio.webp` | `/assets/templates/farewell-trio.mp4` | `4:5` | `1080 x 1350` |
| `era-v-to-vi-transition` | `/assets/templates/era-transition.webp` | `/assets/templates/era-transition.mp4` | `4:5` | `1080 x 1350` |
| `loading-screen-portrait` | `/assets/templates/loading-screen.webp` | — | `4:5` | `1080 x 1350` |
| `hillside-mansion-farewell` | `/assets/templates/hillside-mansion.webp` | — | `4:5` | `1080 x 1350` |
| `getaway-car-sunset` | `/assets/templates/getaway-car.webp` | `/assets/templates/getaway-car.mp4` | `4:5` | `1080 x 1350` |
| `desert-outlaw-campfire` | `/assets/templates/desert-outlaw.webp` | — | `4:5` | `1080 x 1350` |

---

## 3. Game Worlds Selector Slots (`/assets/worlds/`)

Used in the "Select Your Game World" section on `/` and Step 01 in `/studio`.

| World ID | Status | Image Path | Aspect Ratio | Target Dimensions |
| :--- | :--- | :--- | :--- | :--- |
| `west-coast-heist` | Live | `/assets/worlds/west-coast-heist.webp` | `16:10` | `1600 x 1000` |
| `frontier-outlaws` | Coming Soon | `/assets/worlds/frontier-outlaws.webp` | `16:10` | `1600 x 1000` |
| `midnight-drift` | Coming Soon | `/assets/worlds/midnight-drift.webp` | `16:10` | `1600 x 1000` |
| `post-apocalyptic-wasteland` | Coming Soon | `/assets/worlds/post-apocalyptic-wasteland.webp` | `16:10` | `1600 x 1000` |

---

## 4. Creator Showcase Strip (`/assets/showcase/`)

Vertical Shorts/TikTok-style tribute cards displayed on the `/` landing page (`aspect-[9/14]` container).

| Slot | Image Path | Optional Hover Clip (`.mp4`) | Aspect Ratio | Target Dimensions |
| :--- | :--- | :--- | :--- | :--- |
| `@kai.renders` (HD Selfie Pack) | `/assets/showcase/creator-1.webp` | — | `9:16` | `1080 x 1920` |
| `@marcus.gg` (10s Transition) | `/assets/showcase/creator-2.webp` | `/assets/showcase/creator-2.mp4` | `9:16` | `1080 x 1920` |
| `@elena.streams` (30s Finale) | `/assets/showcase/creator-3.webp` | `/assets/showcase/creator-3.mp4` | `9:16` | `1080 x 1920` |
| `@dre.clips` (HD Selfie Pack) | `/assets/showcase/creator-4.webp` | — | `9:16` | `1080 x 1920` |

---

## Optimization & Compliance Checklist
- Keep `.webp` posters under `350 KB` and hover `.mp4` loops (`H.264`, muted, `3–6s`) under `2.5 MB`.
- Ensure all sample artwork depicts **original** West Coast heist, desert outlaw, coastal dusk, or street-drift characters and vehicles with zero trademarked logos or likenesses.
