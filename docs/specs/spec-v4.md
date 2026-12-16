# Architecture Upgrade: Universal Prompt Director, Spatial Anchors, Nano Banana Syntax Adapter & Master-First Selfie Pack

Before editing any code, inspect these files so every change matches our exact existing types, schemas, and conventions:
- `packages/shared/src/annotations.ts`
- `apps/worker/src/services/annotator.ts`
- `apps/worker/src/prompts/directorSystemPrompt.ts`
- `apps/worker/src/services/promptDirector.ts`
- `apps/worker/src/providers/fal.ts`
- `apps/worker/src/services/pipeline.ts`
- `apps/worker/src/config.ts`

### Strict Guardrails
- Do **NOT** touch `apps/web` auth, payments, Firestore rules, or HUD styling.
- Keep all new annotation fields **optional** in Zod schemas so already-annotated templates in Firestore/R2 continue working without breaking.
- Keep `AI_MOCK_MODE=true` fully functional end-to-end.
- Follow all legal/compliance rules in `GEMINI.md` (zero prohibited franchise/character names, zero weapon/crime trigger words).

---

## 1. Upgrade `packages/shared/src/annotations.ts` & `apps/worker/src/services/annotator.ts`
Add lightweight geometric and wardrobe fields to `GeminiAnnotationPayloadSchema` (optional for backwards compatibility with existing records):
- `cameraGeometry`: `{ shotType: "close_up" | "medium_bust" | "waist_up" | "three_quarter" | "full_body"; lensFeel: string; cameraAngle: string; lightingDirection: string }`
- `insertionZones`: `Array<{ zoneId: "left" | "right" | "foreground_left" | "foreground_right" | "center_foreground"; depthPlane: "foreground" | "midground"; availableWidthPct: number; referenceFaceId: string | null; recommendedPose: string }>`
- `canFitCoupleAddition`: `boolean`
- `wardrobeStyle`: `string` (e.g., `"modern casual coastal"`, `"1899 western frontier"`, `"cyberpunk streetwear"`, `"tactical urban"`)

Update `ANNOTATOR_SYSTEM_PROMPT` in `apps/worker/src/services/annotator.ts` to populate these fields for `role = "base"` (and return empty/null defaults for `role = "destination"`), and update `buildMockPayload` accordingly.

---

## 2. Refactor `apps/worker/src/prompts/directorSystemPrompt.ts` (Universal, Pixel-First, Concise)
Replace the current hillside-villa-biased prompt with a universal, template-agnostic Director system prompt:
1. **Remove all hardcoded template bias:** Delete all references to hillside villas, pools, sports coupes, helicopters, and hardcoded West Coast linen shirts. Instruct Gemini to derive setting, visual medium (`baseAnnotation.style`), and added-character outfits strictly from `baseAnnotation.sceneSummary`, `baseAnnotation.wardrobeStyle`, and visual inspection of `@image1`.
2. **Pixel-First Identity Lock (Fixes Face Drift):** Because `pipeline.ts` already crops selfies tightly to the head/neck via `cropHeadPortraitForAddition`, **forbid** Gemini from writing prose descriptions of the customer's nose, eyes, lips, or facial hair. Instruct Gemini to let `@image2` / `@image3` pixels carry 100% of the identity (`"preserving the exact face, facial structure, hairstyle, and natural skin tone of @image2"`), mentioning a physical trait **only** when removing a conflicting feature from `@image1` (e.g., removing original sunglasses, beard, or neck tattoo).
3. **Mandatory Scale & Geometry Anchor (Fixes Broken Proportions):** Require every Addition prompt to anchor `@image2` (and `@image3`) to a specific `insertionZone` from `contextPayload` and explicitly match their head height, eye-line, and shoulder scale to the nearest existing character (`referenceFaceId` + computed `headHeightPct` / `eyeLinePct`).
4. **Positive Spatial Language Only:** Ban negative-token phrasing (`zero duplication`, `zero replacement`, `tattoo-free`, `uncovered eyes`, `do not`). Use positive phrasing (`"natural open eyes"`, `"smooth clear neck"`, `"all subjects clearly separated side-by-side"`).
5. **Single Canonical Edit Prompt (Eliminates 5-Shot Drift):** Instead of asking Gemini to repeat 5 full 180-word prompts, have Gemini output:
   - `baseEditPrompt`: ONE surgical, locked prompt (**80–115 words max**) for Shot 1 (Daylight Match / Base Match) with zero lighting-override or sunglasses clauses baked in.
   - `sunglassesTargetClause`: short visual target phrase for Shot 3 (e.g., `"the replaced person on the right"` or `"both newly added people"`).
   - `klingPrompt`: timed video prompt (only for video jobs, else `null`).
6. **Concise Diverse Few-Shot Examples:** Replace the 3 bloated ~200-word hillside examples with 3 tight **85–110 word** gold examples covering: (a) Solo Replacement on a single stylized game character, (b) Solo Addition on a multi-person photorealistic group selfie, and (c) Couple Replacement/Addition.

---

## 3. Upgrade `apps/worker/src/services/promptDirector.ts`
1. **Deterministic Scale Math:** Before calling Gemini, compute `headHeightPct` and `eyeLinePct` from each `detectedFaces[].box` (`0..1000` scale) and include them in `contextPayload` alongside `cameraGeometry`, `insertionZones`, and `wardrobeStyle`.
2. **Deterministic 5-Shot Assembly:**
   - Parse Gemini's structured JSON (`baseEditPrompt`, `sunglassesTargetClause`, `selfie1FaceBox`, `selfie2FaceBox`, `resolvedSlot`, `validUpload`, `rejectionReason`, `klingPrompt`).
   - Keep the exported `PromptDirectorResult` interface backwards-compatible by still returning `fluxPrompts: string[]` (length 5 for `selfie_pack`, length 1 for video) plus a new `styleEditPrompts?: string[]` (4 short lighting/grade/sunglasses edit prompts for Shots 2–5 designed to edit **Shot 1's finished output** as `@image1`):
     - Shot 2: Golden-hour warm sunset lighting + amber rim highlights + joyful grin.
     - Shot 3: Bright afternoon sun + thin gold-wire lightly-tinted translucent sunglasses on `sunglassesTargetClause` (with real eyes visible through lenses) + cool confident smirk, keeping all other characters' existing dark opaque sunglasses untouched.
     - Shot 4: Coastal/cinematic twilight magic-hour dusk lighting + warm ambient glow + relaxed charismatic smile.
     - Shot 5: Punchy 35mm analog cinema film color grade + fine organic film grain + celebratory expression.
   - Ensure every shot preserves 100% of the faces, outfits, poses, and proportions from Shot 1.
3. **Template-Agnostic QA (`verifyAddedCastOutput`):**
   - Accept `sceneSummary?: string` in `verifyAddedCastOutput` params.
   - Replace the hardcoded `"outdoor hillside/city/terrace backdrop"` check with a comparison against `sceneSummary` (checking that the original template's setting and lighting were preserved rather than replaced by an unrelated background).

---

## 4. Fix Model Syntax & Guardrails in `apps/worker/src/providers/fal.ts`
1. **Nano Banana Reference Syntax Adapter:** Add a helper `adaptPromptForModel(prompt: string, isNanoBanana: boolean)`:
   - When `isNanoBanana` is true, convert `@image1` → `Image 1`, `@image2` → `Image 2`, `@image3` → `Image 3` cleanly (case-insensitive) so Nano Banana binds every reference image accurately.
2. **Clean Up `enforceFluxEditGuardrails`:**
   - Do **NOT** run FLUX `@image` guardrails on Nano Banana endpoints.
   - Delete the hardcoded `"across every exposed face, neck, forearm, wrist, and hand"` fallback in Replace Mode—it causes FLUX to hallucinate arms/hands on close-up or long-sleeved templates. Only rely on the annotation's `visibleSkinAreas` already baked into `baseEditPrompt`.
3. **Aspect Ratio Lock:** In `getFluxImageDimensions`, when `isEditEndpoint` is true and `baseDimensions` are provided, use `computeUnder1MpDimensions(baseDimensions.width, baseDimensions.height)` whenever `aspectRatio` is `"auto"` or unset so Fal never stretches or crops the base template.

---

## 5. Master-First `selfie_pack` & Optional 2-Pass Couple Addition in `apps/worker/src/services/pipeline.ts`
1. **Master-First `selfie_pack` Flow:**
   - **Step A (Shot 1 Master):** Generate **Shot 1** first using `orderedFluxUrls` (`[baseTemplate, croppedSelfie1, croppedSelfie2?]`) and `directorResult.fluxPrompts[0]`. Run the existing Addition Mode QA check (passing `baseAnnotation?.sceneSummary`) on Shot 1, then upload `selfie-1.png` to R2.
   - **Step B (Shots 2–5 Parallel Style Edits):** Run Shots 2–5 in parallel (`Promise.allSettled`) passing `[shot1UploadedUrl, fluxSelfie1Url, ...(duo ? [fluxSelfie2Url] : [])]` with the lightweight `styleEditPrompts` (keeping Shot 1's exact faces, outfits, and proportions 100% locked while changing only lighting, color grade, expression, and Shot 3's sunglasses).
   - Keep the existing partial-success credit policy (5/5, 4/5, 3/5 partial refund) and `JobDebugTracer` logging intact.
2. **Optional 2-Pass Couple Addition (`ENABLE_TWO_PASS_COUPLE_ADDITION=true`):**
   - When `placementAction === "add"` and `directorResult.resolvedSlot === "duo_both"` and `process.env.ENABLE_TWO_PASS_COUPLE_ADDITION === "true"`, generate Shot 1 in two sequential 2-image passes:
     - **Pass 1:** `[baseTemplateUrl, fluxSelfie1Url]` adding Subject 1 to the left/first `insertionZone`, uploaded to a temp R2 key.
     - **Pass 2:** `[pass1Url, fluxSelfie2Url]` adding Subject 2 to the right/second `insertionZone` to produce the final Shot 1 master.
   - Default this flag to `false` (or document it in `apps/worker/.env.example`) so we can A/B test 1-pass vs 2-pass Couple Addition cleanly.

---

## 6. Verification
- Run `npx tsc --noEmit` across the entire monorepo (`packages/shared`, `apps/worker`, `apps/web`) and fix all TypeScript errors.
- Verify `AI_MOCK_MODE=true` compiles and runs cleanly.
- Stop after verification and summarize the exact files modified and any new env vars added.