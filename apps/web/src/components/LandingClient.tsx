"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bell,
  Check,
  Clapperboard,
  Compass,
  Download,
  Flame,
  Image as ImageIcon,
  Lock,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  CREDIT_PACKS,
  GAME_WORLDS,
  GENERATION_COSTS,
} from "@retro-studio/shared";
import { AssetSlot } from "@/components/AssetSlot";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CreditPackCard,
  SectionHeading,
} from "@/components/ui";
import {
  HERO_ASSETS,
  getTemplateAssetForTemplate,
  getWorldAsset,
} from "@/lib/assets";
import { useLiveShowcase } from "@/lib/useLiveShowcase";
import { useLiveTemplates } from "@/lib/useLiveTemplates";
import { getClientCouplesExtraCredits } from "@/lib/couplesPricing";

type HeroPreviewMode = "raw" | "era_v" | "era_vi";

const PREVIEW_MODES: Array<{
  id: HeroPreviewMode;
  label: string;
  tag: string;
  caption: string;
  asset: (typeof HERO_ASSETS)[keyof typeof HERO_ASSETS];
  accentClass: string;
}> = [
  {
    id: "raw",
    label: "1. Your selfie",
    tag: "YOUR PHOTO",
    caption: "Upload a clear selfie facing the camera.",
    asset: HERO_ASSETS.beforeSelfie,
    accentClass: "text-muted-soft border-foreground/15 bg-surface/85",
  },
  {
    id: "era_v",
    label: "2. Era V Farewell",
    tag: "CHAPTER V",
    caption: "You, standing with the West Coast crew at golden hour.",
    asset: HERO_ASSETS.afterEraV,
    accentClass: "text-primary-light border-primary-soft/40 bg-surface/85",
  },
  {
    id: "era_vi",
    label: "3. Era VI Dusk",
    tag: "CHAPTER VI · 1080P",
    caption: "A 10 or 30 second clip that drifts into a coastal sunset.",
    asset: HERO_ASSETS.afterEraVI,
    accentClass:
      "text-secondary-light border-secondary-soft/40 bg-surface/85",
  },
];

const MISSION_STEPS = [
  {
    icon: Upload,
    step: "01",
    code: "UPLOAD",
    title: "Upload your selfie",
    desc: "Use a clear photo of your face (JPEG, PNG or WebP). We delete your original after 24 hours.",
  },
  {
    icon: SlidersHorizontal,
    step: "02",
    code: "CHOOSE",
    title: "Pick a scene",
    desc: "Choose one of 6 Era V scenes, then get 3 HD photos or a 5, 10 or 30 second video.",
  },
  {
    icon: Download,
    step: "03",
    code: "DOWNLOAD",
    title: "Watch it come together",
    desc: "Follow progress in the Studio, get an email when it's ready, and download your files with no watermark.",
  },
];

const FAQS = [
  {
    q: "How do credits work?",
    a: "You pay per creation, with no subscription. A 3-photo pack costs 2 credits, a 5 second clip 4, a 10 second clip 6 and a 30 second clip 18. Credits never expire.",
  },
  {
    q: "What if my creation fails?",
    a: "We retry automatically. If it still fails, your credits go straight back to your balance.",
  },
  {
    q: "How long do you keep my files?",
    a: "Your original selfie is deleted after 24 hours. Your finished photos and videos stay in your private vault for 14 days.",
  },
  {
    q: "Are the scenes original?",
    a: "Yes. Every scene is an original tribute design, made to be safe to post and share.",
  },
];

export interface LandingClientProps {
  couplesExtraCredits?: number;
}

export function LandingClient({
  couplesExtraCredits,
}: LandingClientProps = {}) {
  const extraCouplesCredits = getClientCouplesExtraCredits(couplesExtraCredits);
  const { templates: liveTemplates } = useLiveTemplates();
  const { items: liveShowcaseItems } = useLiveShowcase();
  const heroVideoRef = useRef<HTMLVideoElement>(null);
  const [heroMuted, setHeroMuted] = useState(true);
  const [previewMode, setPreviewMode] = useState<HeroPreviewMode>("era_v");
  const [notifiedWorlds, setNotifiedWorlds] = useState<Record<string, boolean>>(
    {}
  );

  const activePreview =
    PREVIEW_MODES.find((m) => m.id === previewMode) ?? PREVIEW_MODES[1];

  function toggleNotify(worldId: string) {
    setNotifiedWorlds((prev) => ({
      ...prev,
      [worldId]: !prev[worldId],
    }));
  }

  return (
    <div className="relative overflow-hidden">
      {/* Cinematic Full-Bleed Hero */}
      <section className="relative isolate border-b border-foreground/10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-30 overflow-hidden"
        >
          <video
            ref={heroVideoRef}
            className="h-full w-full object-cover"
            src="/assets/hero-transition-preview.mp4"
            poster={HERO_ASSETS.background.imageSrc}
            autoPlay
            muted={heroMuted}
            loop
            playsInline
            preload="auto"
          />
        </div>
        <div
          aria-hidden="true"
          className="hero-trailer-grade pointer-events-none absolute inset-0 -z-20"
        />
        <div
          aria-hidden="true"
          className="hero-scanlines pointer-events-none absolute inset-0 -z-10"
        />
        <span aria-hidden="true" className="hero-corner top-4 left-4 border-t-2 border-l-2" />
        <span aria-hidden="true" className="hero-corner top-4 right-4 border-t-2 border-r-2" />
        <span aria-hidden="true" className="hero-corner bottom-14 left-4 border-b-2 border-l-2" />
        <span aria-hidden="true" className="hero-corner right-4 bottom-14 border-r-2 border-b-2" />

        <div className="absolute top-5 right-10 z-10 flex items-center gap-3">
          <span className="hidden items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.2em] text-foreground/80 uppercase sm:inline-flex">
            <span className="hud-live-dot h-2 w-2 rounded-full bg-secondary" />
            REC · Chapter VI
          </span>
          <button
            type="button"
            onClick={() => setHeroMuted((m) => !m)}
            aria-label={heroMuted ? "Unmute background video" : "Mute background video"}
            aria-pressed={!heroMuted}
            className="rounded-full border border-foreground/15 bg-surface/75 p-2 text-foreground backdrop-blur-md transition hover:border-primary-soft hover:text-primary-light"
          >
            {heroMuted ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="mx-auto max-w-6xl px-4 pt-20 pb-28 sm:px-6 lg:pt-28 lg:pb-36">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Hero Copy */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="space-y-6 lg:col-span-7"
            >
              {/* <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-primary-soft/35 bg-primary/10 px-3.5 py-1.5 backdrop-blur-sm">
                <span className="hud-live-dot h-2 w-2 rounded-full bg-primary" />
                <span className="text-trim font-mono text-[11px] font-semibold tracking-[0.16em] text-primary-pale uppercase">
                  West Coast Heist · Era V Farewell
                </span>
                <Badge variant="secondary" size="xs">
                  CH. V TO VI
                </Badge>
              </div> */}

              <p className="font-mono text-xs font-semibold tracking-[0.35em] text-primary-light uppercase">
                Era V Studio presents
              </p>
              <h1 className="hero-title-glow font-display text-6xl leading-[0.9] tracking-wide text-foreground uppercase sm:text-7xl lg:text-8xl">
                ONE LAST SELFIE{" "}
                <span className="text-brand-gradient">BEFORE THE NEXT ERA</span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed font-medium text-foreground/90 sm:text-lg">
                Say goodbye to 13 years of the West Coast story. Upload one selfie
                to join the crew, or make a 1080p clip that takes you from{" "}
                <span className="font-semibold text-foreground">
                  Chapter V to Chapter VI
                </span>
                .
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <ButtonLink href="/studio" variant="primary-rich" size="xl">
                  <Clapperboard className="h-4 w-4" aria-hidden="true" />
                  <span>Make your farewell selfie</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink
                  href="/pricing"
                  variant="surface"
                  size="xl"
                  className="px-5 font-semibold normal-case tracking-normal"
                >
                  See pricing
                </ButtonLink>
              </div>

              {/* HUD Telemetry Strip */}
              <div className="grid max-w-xl grid-cols-3 gap-3 border-t border-foreground/15 pt-5">
                <div>
                  <p className="font-mono text-xs font-bold text-primary-pale">
                    FROM 2 CREDITS
                  </p>
                  <p className="text-xs font-medium text-foreground/85">
                    3 HD photos
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xs font-bold text-secondary-pale">
                    00:10 / 00:30
                  </p>
                  <p className="text-xs font-medium text-foreground/85">
                    1080p video clips
                  </p>
                </div>
                <div className="flex items-start gap-1.5">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-success-pale"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-mono text-xs font-bold text-foreground">
                      INSTANT REFUND
                    </p>
                    <p className="text-xs font-medium text-foreground/85">
                      If a creation fails
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Interactive Before -> Era V -> Era VI Preview HUD */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.08 }}
              className="lg:col-span-5"
            >
              <Card variant="panel" padding="sm" className="shadow-2xl sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold tracking-widest text-muted uppercase">
                    PREVIEW
                  </span>
                  <Badge variant="neutral" size="xs">
                    YOUR FACE, YOUR SCENE
                  </Badge>
                </div>

                {/* Mode Switcher Tabs */}
                <div
                  role="tablist"
                  aria-label="Preview transformation stage"
                  className="mb-3 grid grid-cols-3 gap-1.5 rounded-xl border border-foreground/10 bg-background p-1"
                >
                  {PREVIEW_MODES.map((mode) => {
                    const selected = mode.id === previewMode;
                    return (
                      <button
                        key={mode.id}
                        role="tab"
                        aria-selected={selected}
                        type="button"
                        onClick={() => setPreviewMode(mode.id)}
                        className={`relative rounded-lg px-2 py-2 font-mono text-[10px] font-semibold tracking-wide uppercase transition-colors sm:text-[11px] ${
                          selected
                            ? "text-primary-foreground"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        {selected ? (
                          <motion.span
                            layoutId="hero-preview-tab"
                            transition={{
                              type: "spring",
                              stiffness: 420,
                              damping: 34,
                            }}
                            className="bg-brand-gradient absolute inset-0 rounded-lg"
                          />
                        ) : null}
                        <span className="relative z-10">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Animated Preview Viewport */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activePreview.id}
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-3"
                  >
                    <AssetSlot
                      src={activePreview.asset.imageSrc}
                      videoSrc={
                        "videoSrc" in activePreview.asset
                          ? activePreview.asset.videoSrc
                          : undefined
                      }
                      alt={activePreview.asset.alt}
                      accentFrom={activePreview.asset.accentFrom}
                      accentTo={activePreview.asset.accentTo}
                      slotTag={activePreview.asset.slotTag}
                      hoverPlayVideo
                      className="aspect-[4/5] w-full rounded-xl border border-foreground/10"
                      overlay={
                        <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-2 p-3.5">
                          <span
                            className={`text-trim rounded-md border px-2 py-1 font-mono text-[10px] font-bold tracking-wider uppercase backdrop-blur-md ${activePreview.accentClass}`}
                          >
                            {activePreview.tag}
                          </span>
                          <Badge variant="overlay-muted" size="xs" rounded="md">
                            1080P READY
                          </Badge>
                        </div>
                      }
                    />
                    <p className="text-xs leading-relaxed text-muted-soft">
                      {activePreview.caption}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </Card>
            </motion.div>
          </div>
        </div>

        {/* Trailer ticker banner */}
        {/* <div className="absolute inset-x-0 bottom-0 overflow-hidden border-t border-white/15 bg-black/60 py-2.5 backdrop-blur-md">
          <div className="hero-ticker-track" aria-hidden="true">
            {[0, 1].map((dup) => (
              <div key={dup} className="flex shrink-0 items-center gap-8 pr-8">
                {[
                  "WEST COAST HEIST",
                  "ERA V FAREWELL",
                  "CHAPTER V → CHAPTER VI",
                  "YOUR FACE, YOUR SCENE",
                  "1080P CLIPS",
                  "NO WATERMARK",
                  "INSTANT REFUND",
                ].map((t) => (
                  <span
                    key={t}
                    className="flex items-center gap-8 font-mono text-[11px] font-bold tracking-[0.25em] whitespace-nowrap text-white/85"
                  >
                    {t}
                    <span className="text-secondary">◆</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
          <span className="sr-only">
            West Coast Heist, Era V Farewell, Chapter V to Chapter VI
          </span>
        </div> */}
      </section>

      {/* Creator Showcase Strip (YouTube / TikTok Tribute Cards) */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHeading
          eyebrow="Made to share"
          title="BUILT FOR TIKTOK, SHORTS AND STREAMS"
          className="mb-8"
          action={
            <Link
              href="/studio"
              className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-primary-light uppercase hover:text-primary-pale"
            >
              <span>Open the Studio</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {liveShowcaseItems.map((item, idx) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.35, delay: idx * 0.05 }}
              whileHover={{ y: -4, transition: { duration: 0.2 } }}
              className="h-full"
            >
              <Card
                variant="panel"
                padding="none"
                interactive
                className="group flex h-full flex-col overflow-hidden"
              >
                <AssetSlot
                  src={item.imageSrc ?? undefined}
                  videoSrc={item.videoSrc ?? undefined}
                  alt={item.alt}
                  accentFrom={item.accentFrom}
                  accentTo={item.accentTo}
                  slotTag={item.slotTag}
                  hoverPlayVideo
                  className="aspect-[9/14] w-full"
                  overlay={
                    <div className="absolute inset-x-0 bottom-0 z-10 space-y-1.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-3.5 pt-10">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant="overlay"
                          size="xs"
                          icon={
                            item.formatBadge.includes("Video") ? (
                              <Play className="h-2.5 w-2.5" aria-hidden="true" />
                            ) : (
                              <ImageIcon
                                className="h-2.5 w-2.5"
                                aria-hidden="true"
                              />
                            )
                          }
                        >
                          {item.formatBadge}
                        </Badge>
                        <span className="font-mono text-[10px] font-semibold text-white/90">
                          {item.durationOrCount}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-xs font-semibold text-white">
                        {item.title}
                      </p>
                      <div className="flex items-center justify-between font-mono text-[10px] text-white/75">
                        <span>{item.creatorHandle}</span>
                        <span>{item.viewsLabel}</span>
                      </div>
                    </div>
                  }
                />
              </Card>
            </motion.div>
          ))}
        </div>
      </section>

      {/* 6 Era V Farewell Templates */}
      <section className="border-y border-foreground/10 bg-background-alt py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="The scenes"
            eyebrowTone="secondary"
            title="6 ERA V FAREWELL SCENES"
            description="Pick a scene and your face goes right into it. Get photos, or a 5, 10 or 30 second video."
            className="mb-10"
            action={
              <ButtonLink
                href="/studio"
                variant="accent-outline"
                size="xs"
                className="min-h-9 px-4 py-2 font-mono font-semibold"
              >
                <span>Choose your character</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </ButtonLink>
            }
          />

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {liveTemplates.map((tpl, idx) => {
              const asset = getTemplateAssetForTemplate(tpl);
              return (
                <motion.div
                  key={tpl.id}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.35, delay: idx * 0.04 }}
                  className="h-full"
                >
                  <Card
                    variant="panel"
                    padding="none"
                    className="group flex h-full flex-col justify-between overflow-hidden transition-colors hover:border-primary-soft/45"
                  >
                    <div>
                      <AssetSlot
                        src={asset.imageSrc}
                        videoSrc={asset.videoSrc}
                        alt={asset.alt}
                        accentFrom={tpl.gradientFrom}
                        accentTo={tpl.gradientTo}
                        slotTag={asset.slotTag}
                        hoverPlayVideo
                        clipBadgePosition="bottom-right"
                        className="aspect-[4/3] w-full"
                        imageClassName="group-hover:scale-105"
                        overlay={
                          <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 p-3">
                            <Badge variant="overlay" size="sm">
                              {tpl.badge}
                            </Badge>
                            <Badge variant="overlay-muted" size="xs">
                              {tpl.formatTag}
                            </Badge>
                          </div>
                        }
                      />

                      <div className="p-5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-semibold tracking-widest text-secondary-soft uppercase">
                            {tpl.eraTag}
                          </span>
                          <span className="font-mono text-[10px] text-muted">
                            {GENERATION_COSTS[tpl.recommendedOutput].shortLabel}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-lg font-bold text-foreground">
                          {tpl.name}
                        </h3>
                        <p className="mt-1 text-xs font-medium text-primary-light">
                          {tpl.tagline}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-muted">
                          {tpl.description}
                        </p>
                      </div>
                    </div>

                    <div className="border-t border-foreground/10 px-5 py-3.5">
                      <Link
                        href={`/studio?template=${tpl.id}`}
                        className="inline-flex w-full items-center justify-between text-xs font-semibold tracking-wide text-muted-soft uppercase transition group-hover:text-primary-light"
                      >
                        <span>Choose this scene</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Selectable Game Worlds Roadmap */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHeading
          eyebrow="More worlds"
          title="CHOOSE YOUR WORLD"
          description="Your credits will work in new worlds as they open."
          className="mb-8"
          action={
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted">
              <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>1 LIVE, 3 COMING SOON</span>
            </span>
          }
        />

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {GAME_WORLDS.map((world) => {
            const isLive = world.status === "live";
            const worldAsset = getWorldAsset(world.assetSlotId);
            const isNotified = Boolean(notifiedWorlds[world.id]);

            return (
              <Card
                key={world.id}
                variant={isLive ? "active" : "panel"}
                padding="none"
                className={`flex flex-col justify-between overflow-hidden transition ${
                  isLive ? "" : "opacity-85"
                }`}
              >
                <div>
                  <AssetSlot
                    src={worldAsset.imageSrc}
                    alt={worldAsset.alt}
                    accentFrom={world.accentFrom}
                    accentTo={world.accentTo}
                    slotTag={worldAsset.slotTag}
                    className={`aspect-[16/10] w-full ${
                      isLive ? "" : "grayscale-[45%]"
                    }`}
                    overlay={
                      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-3">
                        <Badge
                          variant={isLive ? "primary-solid" : "overlay-muted"}
                          size="xs"
                          icon={
                            !isLive ? (
                              <Lock
                                className="h-2.5 w-2.5"
                                aria-hidden="true"
                              />
                            ) : undefined
                          }
                        >
                          {world.eraTag}
                        </Badge>
                      </div>
                    }
                  />

                  <div className="p-4">
                    <h3 className="text-base font-bold text-foreground">
                      {world.title}
                    </h3>
                    <p className="mt-1 text-[11px] font-semibold text-primary-light/90">
                      {world.subtitle}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      {world.description}
                    </p>
                  </div>
                </div>

                <div className="border-t border-foreground/10 p-4">
                  {isLive ? (
                    <ButtonLink
                      href="/studio"
                      variant="primary"
                      size="sm"
                      fullWidth
                      className="shadow-none"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Enter</span>
                    </ButtonLink>
                  ) : (
                    <Button
                      variant={isNotified ? "accent-outline" : "secondary"}
                      size="sm"
                      fullWidth
                      onClick={() => toggleNotify(world.id)}
                      aria-pressed={isNotified}
                      className="font-mono font-semibold"
                    >
                      {isNotified ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>We'll tell you</span>
                        </>
                      ) : (
                        <>
                          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Notify Me</span>
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {/* How It Works (3-Step Mission Briefing) */}
      <section className="border-y border-foreground/10 bg-background-alt py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="How it works"
            title="FROM SELFIE TO FINALE IN 3 STEPS"
            align="center"
          />

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {MISSION_STEPS.map((item) => (
              <Card key={item.step} variant="panel">
                <div className="mb-4 flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary-soft/35 bg-primary/10 text-primary-light">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-xs font-bold tracking-widest text-muted">
                    {`${item.step}. ${item.code}`}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-foreground">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {item.desc}
                </p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Preview */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <SectionHeading
            eyebrow="Pay as you go"
            eyebrowTone="secondary"
            title="SIMPLE CREDIT PACKS, NO SUBSCRIPTIONS"
            align="center"
          />
          <p className="mt-2 font-mono text-xs text-muted">
            SELFIE PACK: {GENERATION_COSTS.selfie_pack.credits} CR, 10S
            VIDEO: {GENERATION_COSTS.video_10s.credits} CR, 30S VIDEO:{" "}
            {GENERATION_COSTS.video_30s.credits} CR
            {extraCouplesCredits > 0
              ? `, COUPLES MODE: +${extraCouplesCredits} CR`
              : ""}
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {CREDIT_PACKS.map((pack) => (
            <CreditPackCard
              key={pack.id}
              pack={pack}
              priceDisplay={`$${pack.usdPrice.toFixed(2)}`}
              priceSubtext={`/ ₦${pack.ngnPrice.toLocaleString("en-NG")}`}
              action={
                <ButtonLink
                  href="/pricing"
                  variant={pack.popular ? "primary" : "secondary"}
                  size="md"
                  fullWidth
                  className={pack.popular ? "shadow-none" : ""}
                >
                  Choose {pack.name}
                </ButtonLink>
              }
            />
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        <SectionHeading
          eyebrow="Intel & Safety"
          title="FREQUENTLY ASKED QUESTIONS"
          align="center"
        />

        <div className="mt-8 space-y-4">
          {FAQS.map((item) => (
            <Card key={item.q} variant="panel" padding="md">
              <h3 className="text-base font-semibold text-foreground">
                {item.q}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {item.a}
              </p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
