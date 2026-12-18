import { z } from "zod";
import { TemplatePublishStatusSchema } from "./admin";

export const ShowcaseIdSlugSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Showcase ID must be lowercase kebab-case (e.g. creator-clip-05)."
  );

const ShowcaseHexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color like #F59E0B.");

const OptionalMediaUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    return val;
  });

export const ShowcaseItemStatusSchema = TemplatePublishStatusSchema;
export type ShowcaseItemStatus = z.infer<typeof ShowcaseItemStatusSchema>;

export interface ShowcaseItemRecord {
  id: string;
  creatorHandle: string;
  title: string;
  formatBadge: string;
  durationOrCount: string;
  viewsLabel: string;
  imageSrc: string | null;
  videoSrc: string | null;
  alt: string;
  accentFrom: string;
  accentTo: string;
  slotTag: string;
  sortOrder: number;
  status: ShowcaseItemStatus;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const AdminShowcaseCreateSchema = z.object({
  id: ShowcaseIdSlugSchema.optional(),
  creatorHandle: z.string().trim().min(1).max(60),
  title: z.string().trim().min(2).max(200),
  formatBadge: z.string().trim().min(1).max(40).default("10s Video"),
  durationOrCount: z.string().trim().min(1).max(32).default("00:10 MP4"),
  viewsLabel: z.string().trim().min(1).max(32).default("100K VIEWS"),
  imageSrc: OptionalMediaUrlSchema,
  videoSrc: OptionalMediaUrlSchema,
  alt: z.string().trim().min(2).max(200).optional(),
  accentFrom: ShowcaseHexColorSchema.default("#F59E0B"),
  accentTo: ShowcaseHexColorSchema.default("#F43F5E"),
  slotTag: z.string().trim().min(1).max(40).optional(),
  sortOrder: z.number().int().min(0).max(9999).default(100),
  status: ShowcaseItemStatusSchema.default("live"),
  reason: z.string().trim().min(3).max(300).default("Create TikTok showcase item"),
});
export type AdminShowcaseCreatePayload = z.infer<
  typeof AdminShowcaseCreateSchema
>;

export const AdminShowcaseUpdateSchema = z.object({
  creatorHandle: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(2).max(200).optional(),
  formatBadge: z.string().trim().min(1).max(40).optional(),
  durationOrCount: z.string().trim().min(1).max(32).optional(),
  viewsLabel: z.string().trim().min(1).max(32).optional(),
  imageSrc: OptionalMediaUrlSchema,
  videoSrc: OptionalMediaUrlSchema,
  alt: z.string().trim().min(2).max(200).optional(),
  accentFrom: ShowcaseHexColorSchema.optional(),
  accentTo: ShowcaseHexColorSchema.optional(),
  slotTag: z.string().trim().min(1).max(40).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  status: ShowcaseItemStatusSchema.optional(),
  reason: z.string().trim().min(3).max(300).default("Update TikTok showcase item"),
});
export type AdminShowcaseUpdatePayload = z.infer<
  typeof AdminShowcaseUpdateSchema
>;

export const AdminShowcaseUploadSlotSchema = z.enum(["video", "poster"]);
export type AdminShowcaseUploadSlot = z.infer<
  typeof AdminShowcaseUploadSlotSchema
>;

export const AdminShowcaseUploadUrlSchema = z.object({
  slot: AdminShowcaseUploadSlotSchema,
  contentType: z.string().trim().min(3).max(100),
  fileSize: z.number().int().positive(),
});
export type AdminShowcaseUploadUrlPayload = z.infer<
  typeof AdminShowcaseUploadUrlSchema
>;

export const DEFAULT_SHOWCASE_ITEMS: ShowcaseItemRecord[] = [
  {
    id: "showcase-1",
    creatorHandle: "@kai.renders",
    title: "Saying goodbye to the hillside trio after 13 years",
    formatBadge: "HD Selfie Pack",
    durationOrCount: "3 PHOTOS",
    viewsLabel: "1.4M VIEWS",
    imageSrc: null,
    videoSrc: null,
    alt: "Creator farewell squad selfie tribute example",
    accentFrom: "#F59E0B",
    accentTo: "#B45309",
    slotTag: "CREATOR_CLIP_01",
    sortOrder: 10,
    status: "live",
    isBuiltIn: true,
  },
  {
    id: "showcase-2",
    creatorHandle: "@marcus.gg",
    title: "Chapter V to Chapter VI, ending at coastal dusk",
    formatBadge: "10s Video",
    durationOrCount: "00:10 MP4",
    viewsLabel: "890K VIEWS",
    imageSrc: null,
    videoSrc: null,
    alt: "Creator Chapter V to Chapter VI transition clip preview",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: "CREATOR_CLIP_02",
    sortOrder: 20,
    status: "live",
    isBuiltIn: true,
  },
  {
    id: "showcase-3",
    creatorHandle: "@elena.streams",
    title: "30 second stream outro from the hillside to the coast",
    formatBadge: "30s Video",
    durationOrCount: "00:30 MP4",
    viewsLabel: "620K VIEWS",
    imageSrc: null,
    videoSrc: null,
    alt: "Creator 30 second stitched stream outro tribute",
    accentFrom: "#FBBF24",
    accentTo: "#E11D48",
    slotTag: "CREATOR_CLIP_03",
    sortOrder: 30,
    status: "live",
    isBuiltIn: true,
  },
  {
    id: "showcase-4",
    creatorHandle: "@dre.clips",
    title: "Hand-inked loading screen avatar pack for YouTube",
    formatBadge: "HD Selfie Pack",
    durationOrCount: "3 PHOTOS",
    viewsLabel: "410K VIEWS",
    imageSrc: null,
    videoSrc: null,
    alt: "Creator hand-inked loading screen portrait example",
    accentFrom: "#D97706",
    accentTo: "#27272A",
    slotTag: "CREATOR_CLIP_04",
    sortOrder: 40,
    status: "live",
    isBuiltIn: true,
  },
];
