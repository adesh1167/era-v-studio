"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { Film } from "lucide-react";
import { Badge } from "@/components/ui";

interface AssetSlotProps {
  src?: string;
  videoSrc?: string;
  alt: string;
  accentFrom?: string;
  accentTo?: string;
  slotTag?: string;
  priority?: boolean;
  hoverPlayVideo?: boolean;
  clipBadgePosition?: "top-right" | "bottom-right";
  className?: string;
  imageClassName?: string;
  overlay?: ReactNode;
}

export function AssetSlot({
  src,
  videoSrc,
  alt,
  accentFrom = "var(--primary)",
  accentTo = "var(--secondary)",
  slotTag,
  priority = false,
  hoverPlayVideo = false,
  clipBadgePosition = "top-right",
  className = "",
  imageClassName = "",
  overlay,
}: AssetSlotProps) {
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const [failedVideoSrc, setFailedVideoSrc] = useState<string | null>(null);
  const [isHovering, setIsHovering] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const imageFailed = Boolean(src && failedImageSrc === src);
  const videoFailed = Boolean(videoSrc && failedVideoSrc === videoSrc);
  const showVideo = Boolean(videoSrc && !videoFailed && hoverPlayVideo);
  const videoOnly = Boolean(showVideo && (!src || imageFailed));
  const showPlaceholder = (!src || imageFailed) && !videoOnly;
  const clipPositionClass =
    clipBadgePosition === "bottom-right"
      ? "right-2.5 bottom-2.5"
      : "top-2.5 right-2.5";

  function handleMouseEnter() {
    if (!showVideo || !videoRef.current) {
      return;
    }
    setIsHovering(true);
    videoRef.current.play().catch(() => {});
  }

  function handleMouseLeave() {
    if (!showVideo || !videoRef.current) {
      return;
    }
    setIsHovering(false);
    videoRef.current.pause();
    videoRef.current.currentTime = 0;
  }

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`relative overflow-hidden bg-surface ${className}`}
    >
      {/* Atmospheric photographic fallback backdrop (visible when asset file is not yet placed) */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(circle at 78% 22%, color-mix(in srgb, ${accentFrom} 23%, transparent) 0%, transparent 56%), radial-gradient(circle at 18% 82%, color-mix(in srgb, ${accentTo} 22%, transparent) 0%, transparent 58%), linear-gradient(155deg, var(--surface-elevated) 0%, var(--background) 68%, var(--surface) 100%)`,
        }}
      />

      {/* Subtle architectural horizon grid lines inside empty slot */}
      {showPlaceholder ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex flex-col justify-between p-3"
        >
          <div className="flex items-center justify-between">
            <span className="h-2.5 w-2.5 border-t border-l border-primary-soft/50" />
            <span className="h-2.5 w-2.5 border-t border-r border-secondary-soft/50" />
          </div>
          <div className="flex items-center justify-between gap-2">
            {slotTag ? (
              <Badge variant="overlay-muted" size="xs" className="text-muted">
                {slotTag}
              </Badge>
            ) : (
              <span />
            )}
            <span className="h-2.5 w-2.5 border-r border-b border-primary-soft/50" />
          </div>
        </div>
      ) : src && !imageFailed ? (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          priority={priority}
          fetchPriority={priority ? "high" : undefined}
          loading={priority ? "eager" : "lazy"}
          onError={() => setFailedImageSrc(src)}
          className={`object-cover transition duration-500 ${
            isHovering && showVideo ? "opacity-0" : "opacity-100"
          } ${imageClassName}`}
        />
      ) : null}

      {showVideo ? (
        <video
          ref={videoRef}
          src={videoSrc}
          muted
          loop
          playsInline
          preload={videoOnly ? "metadata" : "none"}
          onError={() => setFailedVideoSrc(videoSrc ?? null)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            isHovering || videoOnly ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}

      {videoSrc && !videoFailed ? (
        <Badge
          variant="overlay"
          size="xs"
          icon={<Film className="h-2.5 w-2.5" aria-hidden="true" />}
          className={`pointer-events-none absolute z-10 text-[9px] ${clipPositionClass}`}
        >
          CLIP
        </Badge>
      ) : null}

      {/* Adaptive edge vignette for HUD legibility */}
      <div
        aria-hidden="true"
        className="asset-slot-vignette pointer-events-none absolute inset-0"
      />

      {overlay}
    </div>
  );
}
