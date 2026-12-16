import type {
  CharacterPlacementAction,
  CharacterSlot,
  ResolvedCharacterSlot,
  TargetAspectRatio,
  TemplateAnnotationEntry,
  TemplatePlacementSupport,
} from "./annotations";

export type OutputType = "selfie_pack" | "video_5s" | "video_10s" | "video_30s";

export type JobStatus =
  | "queued"
  | "generating_image"
  | "generating_video"
  | "post_processing"
  | "completed"
  | "failed";

export type CurrencyCode = "USD" | "NGN";

export type PaymentProvider = "polar" | "paystack";

export type GameWorldId =
  | "west-coast-heist"
  | "frontier-outlaws"
  | "midnight-drift"
  | "post-apocalyptic-wasteland";

export interface GameWorld {
  id: GameWorldId;
  title: string;
  subtitle: string;
  eraTag: string;
  description: string;
  status: "live" | "coming_soon";
  accentFrom: string;
  accentTo: string;
  assetSlotId: string;
}

export type TemplateCategory =
  | "squad"
  | "transition"
  | "portrait"
  | "mansion"
  | "getaway"
  | "desert";

export type TemplateFormatTag =
  | "Selfie Flagship"
  | "Video Transition"
  | "HD Portrait"
  | "Selfie & Video";

export type TemplatePublishStatus = "draft" | "live" | "archived";

export interface RetroTemplate {
  id: string;
  worldId: GameWorldId;
  name: string;
  tagline: string;
  description: string;
  category: TemplateCategory;
  badge: string;
  eraTag: string;
  formatTag: TemplateFormatTag;
  recommendedOutput: OutputType;
  assetSlotId: string;
  gradientFrom: string;
  gradientTo: string;
  accentHex: string;
  imagePrompt: string;
  videoMotionPrompt: string;
  negativePrompt: string;
  defaultAspectRatio?: TargetAspectRatio;
  supportsCouplesMode?: boolean;
  placementSupport?: TemplatePlacementSupport;
  defaultPlacementAction?: CharacterPlacementAction;
  annotations?: TemplateAnnotationEntry;
  status?: TemplatePublishStatus;
  sortOrder?: number;
  previewImageUrl?: string | null;
  previewVideoUrl?: string | null;
  updatedAt?: string;
}

export interface CreditPack {
  id: "starter" | "creator" | "legend";
  name: string;
  credits: number;
  usdPrice: number;
  usdCents: number;
  ngnPrice: number;
  ngnKobo: number;
  popular?: boolean;
  description: string;
  features: string[];
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  credits: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobDryRunResult {
  selectedImageModel: string;
  resolvedSlot: ResolvedCharacterSlot;
  prompts: string[];
  adaptedPrompts: string[];
  klingPrompt: string | null;
  klingPrompts?: string[];
}

export interface GenerationJob {
  id: string;
  userId: string;
  userEmail: string;
  templateId: string;
  outputType: OutputType;
  creditsCharged: number;
  status: JobStatus;
  progress: number;
  rawImageKey: string;
  rawImageUrl?: string;
  requestedSlot?: CharacterSlot;
  resolvedSlot?: ResolvedCharacterSlot;
  placementAction?: CharacterPlacementAction;
  selectedFaceIds?: string[];
  rawSelfieKey2?: string;
  rawSelfieUrl2?: string;
  targetAspectRatio?: TargetAspectRatio;
  dryRun?: boolean;
  dryRunResult?: JobDryRunResult;
  outputUrls: string[];
  thumbnailUrl?: string;
  errorMessage?: string;
  warningMessage?: string;
  refunded: boolean;
  creditsRefunded?: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type TransactionStatus = "pending" | "completed" | "failed" | "expired";

export interface CreditTransaction {
  id: string;
  userId: string;
  provider: PaymentProvider;
  transactionId: string;
  checkoutId?: string | null;
  packId?: string;
  credits: number;
  amount: number;
  currency: CurrencyCode;
  status: TransactionStatus;
  statusReason?: string | null;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string | null;
  expiresAt?: string | null;
}
