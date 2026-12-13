import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import sharp from "sharp";
import { z } from "zod";
import {
  GeminiAnnotationPayloadSchema,
  TemplateAnnotationsManifestSchema,
  TemplateMetaOverrideSchema,
  sanitizeDetectedFaces,
  type TargetAspectRatio,
  type TemplateAnnotationEntry,
  type TemplateAnnotationsManifest,
  type TemplateAssetAnnotation,
  type TemplateMetaOverride,
} from "../packages/shared/src/annotations";

const ROOT_DIR = path.resolve(__dirname, "..");
const TEMPLATES_DIR = path.join(ROOT_DIR, "assets", "templates");
const MANIFEST_PATH = path.join(
  ROOT_DIR,
  "packages",
  "shared",
  "src",
  "generated",
  "template-annotations.json"
);

const IMAGE_EXTENSIONS = [".webp", ".png", ".jpg", ".jpeg"] as const;

dotenv.config({ path: path.join(ROOT_DIR, ".env") });
dotenv.config({ path: path.join(ROOT_DIR, "apps", "worker", ".env") });

interface CliOptions {
  help: boolean;
  dryRun: boolean;
  force: boolean;
  syncR2: boolean;
  templateFilter: string | null;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    help: false,
    dryRun: false,
    force: false,
    syncR2: false,
    templateFilter: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--sync-r2") {
      opts.syncR2 = true;
    } else if (arg === "--template") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing value after --template <template-id>");
      }
      opts.templateFilter = next.trim();
      i++;
    } else if (arg.startsWith("--template=")) {
      opts.templateFilter = arg.slice("--template=".length).trim();
    } else {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }

  return opts;
}

function printHelp(): void {
  console.log(`Era V Studio — Local Template Annotator CLI

Usage:
  npm run annotate:templates -- [options]

Options:
  --help, -h             Show this help message and exit
  --dry-run              Inspect assets and report planned actions without writing manifest or uploading to R2
  --force                Re-annotate unchanged templates (still respects "locked": true entries)
  --sync-r2              Upload <= 1 MP WebP masters to R2 at templates/{templateId}/{role}.webp
  --template <id>        Process only a single template folder under assets/templates/<id>

Environment Variables:
  GEMINI_API_KEY               Required for live Gemini Vision annotation
  GEMINI_ANNOTATOR_MODEL       Default: gemini-3.8-flash
  R2_ACCOUNT_ID                Required when using --sync-r2
  R2_ACCESS_KEY_ID             Required when using --sync-r2
  R2_SECRET_ACCESS_KEY         Required when using --sync-r2
  R2_BUCKET_NAME               Default: retro-studio-media
  R2_PUBLIC_URL                Public base URL for R2 objects
`);
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function findAssetFile(
  dirPath: string,
  role: "base" | "destination"
): Promise<string | null> {
  for (const ext of IMAGE_EXTENSIONS) {
    const candidate = path.join(dirPath, `${role}${ext}`);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function readMetaOverride(
  dirPath: string
): Promise<TemplateMetaOverride | null> {
  const metaPath = path.join(dirPath, "meta.json");
  if (!(await fileExists(metaPath))) {
    return null;
  }
  const raw = await fs.readFile(metaPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return TemplateMetaOverrideSchema.parse(parsed);
}

async function loadExistingManifest(): Promise<TemplateAnnotationsManifest> {
  if (!(await fileExists(MANIFEST_PATH))) {
    return {
      version: 1,
      generatedAt: new Date().toISOString(),
      templates: {},
    };
  }
  const raw = await fs.readFile(MANIFEST_PATH, "utf8");
  const parsed = TemplateAnnotationsManifestSchema.safeParse(JSON.parse(raw));
  if (parsed.success) {
    return parsed.data;
  }
  console.warn(
    "[annotate] Existing template-annotations.json failed schema validation; starting fresh."
  );
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    templates: {},
  };
}

function inferAspectRatio(width: number, height: number): TargetAspectRatio {
  const ratio = width / height;
  const targets: Array<{ label: TargetAspectRatio; value: number }> = [
    { label: "4:5", value: 4 / 5 },
    { label: "9:16", value: 9 / 16 },
    { label: "16:9", value: 16 / 9 },
  ];

  let best = targets[0];
  let smallestDiff = Math.abs(ratio - best.value);
  for (const candidate of targets.slice(1)) {
    const diff = Math.abs(ratio - candidate.value);
    if (diff < smallestDiff) {
      best = candidate;
      smallestDiff = diff;
    }
  }
  return best.label;
}

async function computeFileSha256(filePath: string): Promise<string> {
  const bytes = await fs.readFile(filePath);
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function prepareCompactWebp(filePath: string): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
}> {
  const { data, info } = await sharp(filePath)
    .rotate()
    .resize({
      width: 1024,
      height: 1024,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 88 })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    width: info.width,
    height: info.height,
  };
}

const ANNOTATOR_SYSTEM_PROMPT = `You are a visual scene cataloger for Era V Studio (an original West Coast cinema & multi-world tribute art platform).
Analyze the provided template image and return a strict JSON description matching the requested schema.

CRITICAL RULES:
1. ZERO PROHIBITED IP NAMES: Never mention any real-world video game franchise, publisher, studio, trademarked character name, or trademarked/fictional city name (never transcribe hillside landmark letters verbatim; describe them generically as "white hillside landmark lettering"). Describe everything purely by visual appearance, clothing, lighting, and setting.
2. SAFE CONTENT HYGIENE: Never emit weapon, crime, robbery, or violence trigger words. If a prop looks questionable, flag complianceFlags.hasVisibleWeapon = true and describe the pose neutrally without naming weapons.
3. VISUAL STYLE ACCURACY ("photorealistic" vs "stylized_game_art"):
   - Set style = "photorealistic" whenever the image looks like a real photograph, live-action cinema frame, or hyper-realistic render with natural human skin pores, real fabric weave, and optical lighting.
   - Set style = "stylized_game_art" ONLY when the image visibly has 2D painted brushwork, cel-shading, or drawn ink outlines.
4. SLOT & MODE IDENTIFICATION (CHARACTER-COUNT FLEXIBLE: 0, 1, 2, 3, 4, 5+):
   - A scene may contain ANY number of people (0, 1, 2, 3, 4, 5, or more)—never assume a fixed 3-person composition.
   - "solo_swap": One primary replaceable foreground lead (or a group composition of 3, 4, 5+ people where one primary foreground lead holds the camera—set that primary camera-holder as slotId "solo", and list all other companions in fixedElements with their exact appearance and clothing!).
   - "duo_swap": Two replaceable foreground leads ("male_lead" and "female_lead") in a genuine two-lead duo/couple composition. NEVER assign "female_lead" to a male crew companion just to create two slots.
   - "group_insert": Use ONLY when there is an intentionally empty/open foreground space meant to insert a new person beside fixed crew members without replacing anyone.
   - "world_destination": Pure destination scenery/environment with no replaceable foreground character (or destination scenery with background figures).
   - For each replaceable slot, describe exact position, exact clothing, poseAndExpression (explicitly noting if they wear dark sunglasses!), genderPresentation ("male" | "female" | "neutral"), and EVERY disconnected exposed skin part in visibleSkinAreas (e.g. ["face and ears", "open-collar neck", "extended bottom-left forearm from rolled suit sleeve", "raised ringed hand making shaka/thumbs-up gesture"]).
5. FIXED ELEMENTS: Explicitly list every non-replaced background/companion character (position, build, hair, outfit, gesture), vehicles, architecture, pools, helicopters, skyline landmarks, and hillside signs that image editors must preserve 100% untouched.
6. COMPLIANCE FLAGS: Report visible logos/text overlays, watermarks, or weapon-like props honestly in complianceFlags.
7. FACE BOUNDING BOXES (detectedFaces):
   - When role = "base": Detect EVERY clearly visible human face in the image (whether 1, 2, 3, 4, 5, or more), ordered left-to-right ("face_1", "face_2", "face_3", ...). For each face, return:
     - faceId: "face_1", "face_2", ...
     - label: Short, human-friendly label (e.g. "Left man in grey suit", "Center woman in leather jacket", "Right man in beige tee") with zero prohibited IP names.
     - position: Exact position in frame.
     - clothing: Exact clothing worn by that character.
     - poseAndExpression: Exact pose, expression, and whether they wear sunglasses.
     - visibleSkinAreas: Every disconnected exposed skin region for that character (face, neck, forearms, hands, etc.).
     - genderPresentation: "male" | "female" | "neutral".
     - box: Tight normalized face bounding box on a 0..1000 scale { ymin, xmin, ymax, xmax } where 0 is top/left and 1000 is bottom/right, tightly framing the head/face.
   - When role = "destination": Return detectedFaces = [] (face bounding boxes are only required on the base image).`;

async function annotateWithGemini(params: {
  ai: GoogleGenAI;
  model: string;
  templateId: string;
  role: "base" | "destination";
  webpBuffer: Buffer;
  meta: TemplateMetaOverride | null;
}) {
  const metaHint = params.meta
    ? `\nOptional template metadata override: ${JSON.stringify(params.meta)}`
    : "";

  const response = await params.ai.models.generateContent({
    model: params.model,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "image/webp",
              data: params.webpBuffer.toString("base64"),
            },
          },
          {
            text:
              params.role === "base"
                ? `Annotate base template "${params.templateId}" (role: "base"). Detect and return tight 0..1000 face bounding boxes in detectedFaces for EVERY clearly visible face (1, 2, 3, 4, 5, or more) ordered left-to-right.${metaHint}`
                : `Annotate destination template "${params.templateId}" (role: "destination"). Return detectedFaces as an empty array [].${metaHint}`,
          },
        ],
      },
    ],
    config: {
      systemInstruction: ANNOTATOR_SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(GeminiAnnotationPayloadSchema),
      temperature: 0.2,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error(
      `Gemini returned an empty response for ${params.templateId}/${params.role}`
    );
  }

  const parsedPayload = GeminiAnnotationPayloadSchema.parse(JSON.parse(text));
  return {
    ...parsedPayload,
    detectedFaces:
      params.role === "base"
        ? sanitizeDetectedFaces(parsedPayload.detectedFaces)
        : [],
  };
}

function createR2Uploader(): {
  uploadWebp: (
    key: string,
    body: Buffer,
    cacheBustHash?: string
  ) => Promise<string>;
  uploadManifest: (manifest: TemplateAnnotationsManifest) => Promise<string>;
} {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const bucketName = process.env.R2_BUCKET_NAME?.trim() || "retro-studio-media";
  const publicUrl = (process.env.R2_PUBLIC_URL?.trim() || "").replace(/\/+$/, "");

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "--sync-r2 requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY."
    );
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  const buildPublicUrl = (key: string, cacheBustHash?: string) => {
    const cleanKey = key.replace(/^\/+/, "");
    const base = publicUrl ? `${publicUrl}/${cleanKey}` : `/${cleanKey}`;
    return cacheBustHash ? `${base}?v=${cacheBustHash.slice(0, 8)}` : base;
  };

  return {
    async uploadWebp(
      key: string,
      body: Buffer,
      cacheBustHash?: string
    ): Promise<string> {
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: body,
          ContentType: "image/webp",
          CacheControl: "public, max-age=31536000, immutable",
        })
      );
      return buildPublicUrl(key, cacheBustHash);
    },
    async uploadManifest(manifest: TemplateAnnotationsManifest): Promise<string> {
      const key = "templates/manifest.json";
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8"),
          ContentType: "application/json",
          CacheControl: "public, max-age=60",
        })
      );
      return buildPublicUrl(key);
    },
  };
}

function warnIfComplianceFlagged(
  templateId: string,
  role: "base" | "destination",
  annotation: TemplateAssetAnnotation
): void {
  const flags = annotation.complianceFlags;
  if (flags.hasVisibleLogoOrText || flags.hasWatermark || flags.hasVisibleWeapon) {
    const reasons: string[] = [];
    if (flags.hasVisibleLogoOrText) reasons.push("visibleLogoOrText");
    if (flags.hasWatermark) reasons.push("watermark");
    if (flags.hasVisibleWeapon) reasons.push("visibleWeapon");
    console.warn(
      `[COMPLIANCE WARNING] ${templateId}/${role} flagged: ${reasons.join(", ")}${
        flags.notes ? ` — ${flags.notes}` : ""
      }`
    );
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!(await fileExists(TEMPLATES_DIR))) {
    console.log(
      `[annotate] No templates directory found at ${TEMPLATES_DIR}. Nothing to annotate.`
    );
    return;
  }

  const dirEntries = await fs.readdir(TEMPLATES_DIR, { withFileTypes: true });
  let templateIds = dirEntries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  if (opts.templateFilter) {
    templateIds = templateIds.filter((id) => id === opts.templateFilter);
    if (templateIds.length === 0) {
      throw new Error(
        `Template folder "${opts.templateFilter}" was not found under ${TEMPLATES_DIR}.`
      );
    }
  }

  if (templateIds.length === 0) {
    console.log(
      `[annotate] No template subdirectories found under ${path.relative(ROOT_DIR, TEMPLATES_DIR)}. Add <template-id>/base.{jpg,png,webp} folders and re-run.`
    );
    return;
  }

  const manifest = await loadExistingManifest();
  const annotatorModel =
    process.env.GEMINI_ANNOTATOR_MODEL?.trim() || "gemini-3.8-flash";
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || "";

  let ai: GoogleGenAI | null = null;
  if (geminiApiKey) {
    ai = new GoogleGenAI({ apiKey: geminiApiKey });
  } else if (!opts.dryRun) {
    throw new Error(
      "GEMINI_API_KEY is required for live template annotation. Set it in .env or pass --dry-run."
    );
  }

  const r2Uploader = opts.syncR2 && !opts.dryRun ? createR2Uploader() : null;

  let annotatedCount = 0;
  let skippedUnchanged = 0;
  let skippedLocked = 0;
  let syncedR2Count = 0;

  for (const templateId of templateIds) {
    const templateDir = path.join(TEMPLATES_DIR, templateId);
    const basePath = await findAssetFile(templateDir, "base");
    if (!basePath) {
      console.warn(
        `[annotate] Skipping "${templateId}": missing required base.{webp,png,jpg,jpeg}.`
      );
      continue;
    }

    const destinationPath = await findAssetFile(templateDir, "destination");
    const meta = await readMetaOverride(templateDir);
    const existingEntry: TemplateAnnotationEntry =
      manifest.templates[templateId] ?? {};
    const updatedEntry: TemplateAnnotationEntry = { ...existingEntry };

    const roles: Array<{ role: "base" | "destination"; filePath: string }> = [
      { role: "base", filePath: basePath },
    ];
    if (destinationPath) {
      roles.push({ role: "destination", filePath: destinationPath });
    }

    for (const { role, filePath } of roles) {
      const existingRole = existingEntry[role];
      const relativePath = path
        .relative(ROOT_DIR, filePath)
        .replace(/\\/g, "/");
      const sha256 = await computeFileSha256(filePath);

      if (existingRole?.locked) {
        console.log(
          `[LOCKED] ${templateId}/${role} is locked; skipping annotation overwrite.`
        );
        skippedLocked++;
        if (opts.syncR2 && !existingRole.r2Url) {
          if (opts.dryRun) {
            console.log(
              `[DRY-RUN] Would upload locked ${templateId}/${role} master to R2 templates/${templateId}/${role}.webp`
            );
          } else if (r2Uploader) {
            const prepared = await prepareCompactWebp(filePath);
            const r2Url = await r2Uploader.uploadWebp(
              `templates/${templateId}/${role}.webp`,
              prepared.buffer,
              sha256
            );
            updatedEntry[role] = { ...existingRole, r2Url };
            syncedR2Count++;
          }
        }
        continue;
      }

      const hashMatches = existingRole?.sha256 === sha256;
      if (hashMatches && !opts.force) {
        if (opts.syncR2 && !existingRole.r2Url) {
          if (opts.dryRun) {
            console.log(
              `[DRY-RUN] Would sync unchanged ${templateId}/${role} to R2 templates/${templateId}/${role}.webp`
            );
          } else if (r2Uploader) {
            const prepared = await prepareCompactWebp(filePath);
            const r2Url = await r2Uploader.uploadWebp(
              `templates/${templateId}/${role}.webp`,
              prepared.buffer,
              sha256
            );
            updatedEntry[role] = { ...existingRole, r2Url };
            syncedR2Count++;
            console.log(`[R2-SYNC] ${templateId}/${role} -> ${r2Url}`);
          }
        } else {
          console.log(`[SKIP] ${templateId}/${role} unchanged (sha256 match).`);
        }
        skippedUnchanged++;
        continue;
      }

      const prepared = await prepareCompactWebp(filePath);
      const inferredRatio =
        role === "base" && meta?.defaultAspectRatio
          ? meta.defaultAspectRatio
          : inferAspectRatio(prepared.width, prepared.height);

      if (opts.dryRun) {
        console.log(
          `[DRY-RUN] Would annotate ${templateId}/${role} (${prepared.width}x${prepared.height}, ${inferredRatio}) using ${annotatorModel}${
            opts.syncR2 ? ` and upload to templates/${templateId}/${role}.webp` : ""
          }`
        );
        annotatedCount++;
        continue;
      }

      if (!ai) {
        throw new Error("Gemini client was not initialized.");
      }

      console.log(
        `[GEMINI] Annotating ${templateId}/${role} (${prepared.width}x${prepared.height}) with ${annotatorModel}...`
      );

      const payload = await annotateWithGemini({
        ai,
        model: annotatorModel,
        templateId,
        role,
        webpBuffer: prepared.buffer,
        meta,
      });

      let r2Url = existingRole?.r2Url;
      if (r2Uploader) {
        r2Url = await r2Uploader.uploadWebp(
          `templates/${templateId}/${role}.webp`,
          prepared.buffer,
          sha256
        );
        syncedR2Count++;
        console.log(`[R2-SYNC] ${templateId}/${role} -> ${r2Url}`);
      }

      const assetAnnotation: TemplateAssetAnnotation = {
        ...payload,
        templateId,
        role,
        localPath: relativePath,
        sha256,
        ...(r2Url ? { r2Url } : {}),
        width: prepared.width,
        height: prepared.height,
        aspectRatio: inferredRatio,
        annotatedAt: new Date().toISOString(),
      };

      warnIfComplianceFlagged(templateId, role, assetAnnotation);
      updatedEntry[role] = assetAnnotation;
      annotatedCount++;
    }

    manifest.templates[templateId] = updatedEntry;
  }

  if (opts.dryRun) {
    console.log(
      `[DRY-RUN] Complete. Planned annotations: ${annotatedCount}, skipped unchanged: ${skippedUnchanged}, locked: ${skippedLocked}.`
    );
    return;
  }

  manifest.generatedAt = new Date().toISOString();
  await fs.mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
  await fs.writeFile(
    MANIFEST_PATH,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );

  if (r2Uploader) {
    const manifestUrl = await r2Uploader.uploadManifest(manifest);
    console.log(`[R2-SYNC] Uploaded manifest -> ${manifestUrl}`);
  }

  console.log(
    `[annotate] Wrote ${path.relative(ROOT_DIR, MANIFEST_PATH)} (annotated=${annotatedCount}, unchanged=${skippedUnchanged}, locked=${skippedLocked}, r2Synced=${syncedR2Count}).`
  );
}

main().catch((err) => {
  console.error("[annotate] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
