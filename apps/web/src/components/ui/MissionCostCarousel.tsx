"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { GenerationCostOption } from "@retro-studio/shared";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";

export interface MissionCostRow {
  option: GenerationCostOption;
  delivery: string;
}

export interface MissionCostCarouselProps {
  rows: MissionCostRow[];
  labelledById?: string;
}

function getNearestSlideIndex(track: HTMLDivElement): number {
  const slides = Array.from(track.children) as HTMLElement[];
  if (slides.length === 0) {
    return 0;
  }
  const center = track.scrollLeft + track.clientWidth / 2;
  let bestIdx = 0;
  let bestDist = Infinity;
  slides.forEach((slide, idx) => {
    const slideCenter = slide.offsetLeft + slide.offsetWidth / 2;
    const dist = Math.abs(slideCenter - center);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

/**
 * Mobile horizontal scroll-snap carousel for mission format credit costs.
 */
export function MissionCostCarousel({
  rows,
  labelledById = "credit-costs-heading",
}: MissionCostCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const trackRef = useRef<HTMLDivElement | null>(null);
  const prevBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeIndexRef = useRef(0);
  const pendingTargetRef = useRef<number | null>(null);
  const scrollStartPosRef = useRef(0);
  const lastSettledIndexRef = useRef(0);

  const redirectDisabledFocus = useCallback(
    (index: number) => {
      if (index === 0 && document.activeElement === prevBtnRef.current) {
        nextBtnRef.current?.focus();
      } else if (
        index === rows.length - 1 &&
        document.activeElement === nextBtnRef.current
      ) {
        prevBtnRef.current?.focus();
      }
    },
    [rows.length]
  );

  const scrollToSlide = useCallback(
    (targetIdx: number) => {
      const track = trackRef.current;
      if (!track || rows.length === 0) {
        return;
      }
      const clamped = Math.max(0, Math.min(rows.length - 1, targetIdx));
      const slide = track.children[clamped] as HTMLElement | undefined;
      if (!slide) {
        return;
      }

      redirectDisabledFocus(clamped);

      const maxScrollLeft = Math.max(0, track.scrollWidth - track.clientWidth);
      const rawTargetLeft =
        slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2;
      const targetLeft = Math.max(0, Math.min(maxScrollLeft, rawTargetLeft));

      activeIndexRef.current = clamped;
      setActiveIndex(clamped);

      if (Math.abs(targetLeft - track.scrollLeft) < 1) {
        pendingTargetRef.current = null;
        return;
      }

      pendingTargetRef.current = clamped;
      scrollStartPosRef.current = track.scrollLeft;

      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      track.scrollTo({
        left: targetLeft,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    },
    [redirectDisabledFocus, rows.length]
  );

  useEffect(() => {
    const track = trackRef.current;
    if (!track) {
      return;
    }

    let rafId: number | null = null;
    let settleTimer: number | null = null;
    const supportsScrollEnd = "onscrollend" in window;

    const handleSettled = () => {
      const nearest = getNearestSlideIndex(track);
      if (
        pendingTargetRef.current !== null &&
        Math.abs(track.scrollLeft - scrollStartPosRef.current) < 1 &&
        pendingTargetRef.current !== nearest
      ) {
        return;
      }

      pendingTargetRef.current = null;
      if (activeIndexRef.current !== nearest) {
        activeIndexRef.current = nearest;
        setActiveIndex(nearest);
      }
      redirectDisabledFocus(nearest);

      if (nearest !== lastSettledIndexRef.current && rows[nearest]) {
        lastSettledIndexRef.current = nearest;
        const row = rows[nearest];
        setAnnouncement(
          `Slide ${nearest + 1} of ${rows.length}: ${row.option.label}, ${row.option.credits} credits`
        );
      }
    };

    const handleScroll = () => {
      if (pendingTargetRef.current === null && rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          const nearest = getNearestSlideIndex(track);
          if (nearest !== activeIndexRef.current) {
            activeIndexRef.current = nearest;
            setActiveIndex(nearest);
          }
        });
      }

      if (!supportsScrollEnd) {
        if (settleTimer !== null) {
          window.clearTimeout(settleTimer);
        }
        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          handleSettled();
        }, 140);
      }
    };

    track.addEventListener("scroll", handleScroll, { passive: true });
    if (supportsScrollEnd) {
      track.addEventListener("scrollend", handleSettled);
    }

    return () => {
      track.removeEventListener("scroll", handleScroll);
      if (supportsScrollEnd) {
        track.removeEventListener("scrollend", handleSettled);
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
    };
  }, [redirectDisabledFocus, rows]);

  const handleStep = (delta: -1 | 1) => {
    const base = pendingTargetRef.current ?? activeIndexRef.current;
    scrollToSlide(base + delta);
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-labelledby={labelledById}
      className="w-full min-w-0 md:hidden"
    >
      {/* Controls bar positioned before the track in DOM order */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs font-bold text-primary-light">
            {String(activeIndex + 1).padStart(2, "0")} /{" "}
            {String(rows.length).padStart(2, "0")}
          </span>
          <span className="font-mono text-[10px] tracking-wider text-muted uppercase">
            Swipe or use arrows
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            ref={prevBtnRef}
            variant="icon"
            size="icon-md"
            disabled={activeIndex === 0}
            onClick={() => handleStep(-1)}
            aria-label="Previous mission format"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            ref={nextBtnRef}
            variant="icon"
            size="icon-md"
            disabled={activeIndex === rows.length - 1}
            onClick={() => handleStep(1)}
            aria-label="Next mission format"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Horizontal scroll-snap track */}
      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Mission credit cost formats"
        className="mission-carousel-track flex w-full flex-nowrap gap-3 overflow-x-auto snap-x snap-mandatory overscroll-x-contain py-1 [scrollbar-width:none] [touch-action:manipulation] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
      >
        {rows.map(({ option, delivery }, idx) => (
          <div
            key={option.type}
            role="group"
            aria-roledescription="slide"
            aria-label={`${idx + 1} of ${rows.length}`}
            className="mission-carousel-slide flex w-[88%] shrink-0 grow-0 basis-[88%] snap-center"
          >
            <Card
              variant={option.recommended ? "active" : "solid"}
              padding="md"
              className="flex w-full flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {option.label}
                  </h3>
                  {option.recommended ? (
                    <Badge variant="primary" size="xs" className="mt-1.5">
                      Recommended
                    </Badge>
                  ) : null}
                </div>
                <Badge
                  variant="primary-outline"
                  size="md"
                  rounded="md"
                  className="shrink-0 font-bold"
                >
                  {option.credits} CR
                </Badge>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-background/75 px-3.5 py-2.5">
                  <span className="font-mono text-[10px] tracking-widest text-muted uppercase">
                    Delivery
                  </span>
                  <span className="text-right font-mono text-xs font-semibold text-muted-soft">
                    {delivery}
                  </span>
                </div>

                <div>
                  <p className="font-mono text-[10px] tracking-widest text-muted uppercase">
                    Included Details
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-soft">
                    {option.description}
                  </p>
                </div>
              </div>
            </Card>
          </div>
        ))}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>

      {/* Slide markers */}
      <nav
        aria-label="Choose a mission format"
        className="mt-4 flex items-center justify-center gap-1"
      >
        {rows.map(({ option }, idx) => {
          const isCurrent = idx === activeIndex;
          return (
            <button
              key={option.type}
              type="button"
              onClick={() => scrollToSlide(idx)}
              aria-label={`Go to slide ${idx + 1}: ${option.label}`}
              aria-current={isCurrent ? "true" : undefined}
              className="inline-flex h-8 min-w-8 cursor-pointer [touch-action:manipulation] items-center justify-center rounded-full"
            >
              <span
                className={`block h-2 rounded-full transition-all ${
                  isCurrent ? "bg-brand-gradient w-6" : "w-2 bg-subtle"
                }`}
              />
            </button>
          );
        })}
      </nav>
    </div>
  );
}
