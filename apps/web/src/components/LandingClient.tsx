"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bell,
  Check,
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
  SHOWCASE_ITEMS,
  getTemplateAssetForTemplate,
  getWorldAsset,
} from "@/lib/assets";
import { useLiveTemplates } from "@/lib/useLiveTemplates";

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
    label: "01. Raw Selfie",
    tag: "INPUT // PORTRAIT",
    caption: "Upload any clear front-facing camera selfie in natural lighting.",
    asset: HERO_ASSETS.beforeSelfie,
    accentClass: "text-muted-soft border-white/15 bg-white/5",
  },
  {
    id: "era_v",
    label: "02. Era V Farewell",
    tag: "CHAPTER V // SQUAD",
    caption:
      "Face-locked beside the iconic West Coast heist crew at golden hour.",
    asset: HERO_ASSETS.afterEraV,
    accentClass: "text-primary-light border-primary-soft/40 bg-primary/15",
  },
  {
    id: "era_vi",
    label: "03. Era VI Dusk",
    tag: "CHAPTER V → VI // 1080P",
    caption:
      "10s or 30s cinematic transition gliding into tropical coastal dusk.",
    asset: HERO_ASSETS.afterEraVI,
    accentClass:
      "text-secondary-light border-secondary-soft/40 bg-secondary/15",
  },
];

const MISSION_STEPS = [
  {
    icon: Upload,
    step: "01",
    code: "UPLOAD",
    title: "Lock In Your Portrait",
    desc: "Drop a clean front-facing selfie (JPEG, PNG, or WebP). Raw uploads purge automatically from Cloudflare R2 after 24 hours.",
  },
  {
    icon: SlidersHorizontal,
    step: "02",
    code: "BRIEFING",
    title: "Select Scene & Transition",
    desc: "Pick any of the 6 Era V Farewell scenes and choose a 5-image HD Selfie Pack or a 5s, 10s, or 30s 1080p transition clip.",
  },
  {
    icon: Download,
    step: "03",
    code: "EXTRACT",
    title: "Track Live & Export 1080p",
    desc: "Monitor real-time rendering telemetry in the Studio, get notified by email, and download watermark-free files from your Media Vault.",
  },
];

const FAQS = [
  {
    q: "How does the credit economy work?",
    a: "Pay strictly per render with zero subscriptions: 2 credits for a 5-image HD Selfie Pack, 4 credits for a 5s clip, 6 credits for a 10s Chapter V → Chapter VI transition, or 18 credits for a 30s stitched cinematic finale. Purchased credits never expire.",
  },
  {
    q: "What happens if an AI render fails?",
    a: "Every worker call runs with automatic retries. If an upstream job fails permanently, our server runs an atomic transaction to refund 100% of your spent credits back to your balance.",
  },
  {
    q: "How long do my selfies and videos remain online?",
    a: "Your source selfie is deleted from private storage after 24 hours. Finished HD portraits and 1080p MP4 clips stay in your private Media Vault for 14 days.",
  },
  {
    q: "Are the Era V Farewell art styles original?",
    a: "Yes. Every world and scene uses original, trademark-compliant West Coast heist, hillside overlook, desert outlaw, and coastal dusk aesthetic prompts crafted specifically for safe creator monetization.",
  },
];

export function LandingClient() {
  const { templates: liveTemplates } = useLiveTemplates();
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
      <section className="relative isolate border-b border-white/10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-20 opacity-40"
        >
          <AssetSlot
            src={HERO_ASSETS.background.imageSrc}
            alt={HERO_ASSETS.background.alt}
            accentFrom={HERO_ASSETS.background.accentFrom}
            accentTo={HERO_ASSETS.background.accentTo}
            priority
            className="h-full w-full"
          />
        </div>
        <div
          aria-hidden="true"
          className="hud-hero-backdrop pointer-events-none absolute inset-0 -z-10"
        />

        <div className="mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 lg:pt-20 lg:pb-24">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Hero Copy */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="space-y-6 lg:col-span-7"
            >
              <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-primary-soft/35 bg-primary/10 px-3.5 py-1.5 backdrop-blur-sm">
                <span className="hud-live-dot h-2 w-2 rounded-full bg-primary" />
                <span className="text-trim font-mono text-[11px] font-semibold tracking-[0.16em] text-primary-pale uppercase">
                  West Coast Heist • Era V Farewell
                </span>
                <Badge variant="secondary" size="xs">
                  CH. V → VI
                </Badge>
              </div>

              <h1 className="font-display text-5xl leading-[0.95] tracking-wide text-foreground sm:text-6xl lg:text-7xl">
                ONE LAST SELFIE{" "}
                <span className="text-brand-gradient">BEFORE THE NEXT ERA</span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-soft sm:text-lg">
                Built for gamers, streamers, and TikTok creators saying goodbye
                to a 13-year West Coast heist legacy. Drop one selfie to pose
                with the outgoing hillside crew or render a seamless 1080p{" "}
                <span className="font-semibold text-foreground">
                  Chapter V → Chapter VI
                </span>{" "}
                transition clip.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <ButtonLink href="/studio" variant="primary-rich" size="xl">
                  <Flame className="h-4 w-4" aria-hidden="true" />
                  <span>Create Your Farewell Tribute</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink
                  href="/pricing"
                  variant="surface"
                  size="xl"
                  className="px-5 font-semibold normal-case tracking-normal"
                >
                  View Credit Packs
                </ButtonLink>
              </div>

              {/* HUD Telemetry Strip */}
              <div className="grid max-w-xl grid-cols-3 gap-3 border-t border-white/10 pt-5">
                <div>
                  <p className="font-mono text-xs font-bold text-primary-light">
                    2 CREDITS
                  </p>
                  <p className="text-xs text-muted">5 HD Farewell Selfies</p>
                </div>
                <div>
                  <p className="font-mono text-xs font-bold text-secondary-light">
                    00:10 / 00:30
                  </p>
                  <p className="text-xs text-muted">1080p Era Transitions</p>
                </div>
                <div className="flex items-start gap-1.5">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-success"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-mono text-xs font-bold text-foreground">
                      AUTO-REFUND
                    </p>
                    <p className="text-xs text-muted">On failed renders</p>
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
                    TRIBUTE_PREVIEW.HUD
                  </span>
                  <Badge variant="neutral" size="xs">
                    FACE-LOCKED AI
                  </Badge>
                </div>

                {/* Mode Switcher Tabs */}
                <div
                  role="tablist"
                  aria-label="Preview transformation stage"
                  className="mb-3 grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-background p-1"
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
                      className="aspect-[4/5] w-full rounded-xl border border-white/10"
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
      </section>

      {/* Creator Showcase Strip (YouTube / TikTok Tribute Cards) */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHeading
          eyebrow="Creator Feed"
          title="BUILT FOR TIKTOK, SHORTS & STREAM OUTROS"
          className="mb-8"
          action={
            <Link
              href="/studio"
              className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-primary-light uppercase hover:text-primary-pale"
            >
              <span>Open Tribute Studio</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SHOWCASE_ITEMS.map((item, idx) => (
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
                  src={item.asset.imageSrc}
                  videoSrc={item.asset.videoSrc}
                  alt={item.asset.alt}
                  accentFrom={item.asset.accentFrom}
                  accentTo={item.asset.accentTo}
                  slotTag={item.asset.slotTag}
                  hoverPlayVideo
                  className="aspect-[9/14] w-full"
                  overlay={
                    <div className="absolute inset-x-0 bottom-0 z-10 space-y-1.5 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant="overlay"
                          size="xs"
                          icon={
                            item.formatBadge.includes("Clip") ? (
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
                        <span className="font-mono text-[10px] font-semibold text-muted-soft">
                          {item.durationOrCount}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-xs font-semibold text-foreground">
                        {item.title}
                      </p>
                      <div className="flex items-center justify-between font-mono text-[10px] text-muted">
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
      <section className="border-y border-white/10 bg-background-alt py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Chapter V Tribute Catalog"
            eyebrowTone="secondary"
            title="6 ICONIC ERA V FAREWELL SCENES"
            description="Every scene pairs face-locked Flux/PuLID illustration with dedicated camera motion prompts for 5s, 10s, and 30s transitions."
            className="mb-10"
            action={
              <ButtonLink
                href="/studio"
                variant="accent-outline"
                size="xs"
                className="min-h-9 px-4 py-2 font-mono font-semibold"
              >
                <span>Launch Character Select</span>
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

                    <div className="border-t border-white/10 px-5 py-3.5">
                      <Link
                        href={`/studio?template=${tpl.id}`}
                        className="inline-flex w-full items-center justify-between text-xs font-semibold tracking-wide text-muted-soft uppercase transition group-hover:text-primary-light"
                      >
                        <span>Select Scene in Studio</span>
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
          eyebrow="Multi-World Architecture"
          title="SELECT YOUR GAME WORLD"
          description="Your Era V Studio credits work across upcoming tribute worlds as each new era unlocks."
          className="mb-8"
          action={
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted">
              <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>1 LIVE • 3 IN PRODUCTION</span>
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

                <div className="border-t border-white/10 p-4">
                  {isLive ? (
                    <ButtonLink
                      href="/studio"
                      variant="primary"
                      size="sm"
                      fullWidth
                      className="shadow-none"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Enter World</span>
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
                          <span>Alert Queued</span>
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
      <section className="border-y border-white/10 bg-background-alt py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Mission Briefing"
            title="FROM RAW SELFIE TO ERA FINALE IN 3 STEPS"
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
                    {`${item.step} // ${item.code}`}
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
            eyebrow="Pay-As-You-Create"
            eyebrowTone="secondary"
            title="SIMPLE CREDIT PACKS — NO SUBSCRIPTIONS"
            align="center"
          />
          <p className="mt-2 font-mono text-xs text-muted">
            SELFIE PACK: {GENERATION_COSTS.selfie_pack.credits} CR • 10S
            TRANSITION: {GENERATION_COSTS.video_10s.credits} CR • 30S FINALE:{" "}
            {GENERATION_COSTS.video_30s.credits} CR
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
