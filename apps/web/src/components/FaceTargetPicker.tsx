"use client";

/* eslint-disable @next/next/no-img-element */

import { ArrowLeftRight, Crosshair } from "lucide-react";
import type { DetectedFaceAnnotation } from "@retro-studio/shared";

interface FaceTargetPickerProps {
  imageUrl: string;
  imageAlt: string;
  faces: DetectedFaceAnnotation[];
  maxSelections: 1 | 2;
  selectedFaceIds: string[];
  onChange?: (nextIds: string[]) => void;
  readOnly?: boolean;
}

export function FaceTargetPicker({
  imageUrl,
  imageAlt,
  faces,
  maxSelections,
  selectedFaceIds,
  onChange,
  readOnly = false,
}: FaceTargetPickerProps) {
  const faceMap = new Map(faces.map((face) => [face.faceId, face]));

  function handleSelectFace(faceId: string) {
    if (readOnly || !onChange) {
      return;
    }

    if (maxSelections === 1) {
      onChange([faceId]);
      return;
    }

    if (selectedFaceIds.includes(faceId)) {
      onChange(selectedFaceIds.filter((id) => id !== faceId));
      return;
    }

    if (selectedFaceIds.length < 2) {
      onChange([...selectedFaceIds, faceId]);
      return;
    }

    onChange([selectedFaceIds[0], faceId]);
  }

  function handleSwapCoupleOrder() {
    if (readOnly || !onChange || selectedFaceIds.length !== 2) {
      return;
    }
    onChange([selectedFaceIds[1], selectedFaceIds[0]]);
  }

  const slot1Face = selectedFaceIds[0]
    ? faceMap.get(selectedFaceIds[0])
    : undefined;
  const slot2Face =
    maxSelections === 2 && selectedFaceIds[1]
      ? faceMap.get(selectedFaceIds[1])
      : undefined;

  return (
    <div className="space-y-3">
      {!readOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-primary-light uppercase">
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {maxSelections === 2
                ? "Tap 2 faces to replace (first, then second)"
                : "Tap the face you want to replace"}
            </span>
          </span>
          <span className="font-mono text-[10px] text-muted">
            {selectedFaceIds.length}/{maxSelections} SELECTED
          </span>
        </div>
      ) : null}

      <div className="relative overflow-hidden rounded-xl border border-foreground/15 bg-black">
        <img
          src={imageUrl}
          alt={imageAlt}
          className="block h-auto w-full select-none rounded-xl"
        />

        {faces.map((face, index) => {
          const selectionIndex = selectedFaceIds.indexOf(face.faceId);
          const isSelected = selectionIndex !== -1;
          const isPrimary = selectionIndex === 0;
          const isSecondary = selectionIndex === 1;

          const topPct = face.box.ymin / 10;
          const leftPct = face.box.xmin / 10;
          const widthPct = Math.max(1, (face.box.xmax - face.box.xmin) / 10);
          const heightPct = Math.max(1, (face.box.ymax - face.box.ymin) / 10);

          const badgeLabel = readOnly
            ? `#${index + 1}`
            : maxSelections === 1
              ? isPrimary
                ? "YOU"
                : `${index + 1}`
              : isPrimary
                ? "1"
                : isSecondary
                  ? "2"
                  : `${index + 1}`;

          const boxStyle = {
            top: `${topPct}%`,
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
          };

          const stateClasses = isPrimary
            ? "border-2 border-primary-soft bg-primary/20 shadow-[0_0_16px_rgba(245,158,11,0.45)]"
            : isSecondary
              ? "border-2 border-secondary-soft bg-secondary/20 shadow-[0_0_16px_rgba(244,63,94,0.45)]"
              : readOnly
                ? "border border-primary-soft/70 bg-primary/10"
                : "border-2 border-dashed border-white/75 bg-black/15 hover:border-primary-light hover:bg-primary/15";

          const badgeClasses = isPrimary
            ? "bg-primary-soft text-background"
            : isSecondary
              ? "bg-secondary-soft text-white"
              : "bg-black/80 text-white border border-white/30";

          if (readOnly) {
            return (
              <div
                key={face.faceId}
                style={boxStyle}
                className={`pointer-events-none absolute rounded-lg ${stateClasses}`}
              >
                <span
                  className={`absolute -top-2.5 left-1 rounded px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold shadow ${badgeClasses}`}
                >
                  {badgeLabel}
                </span>
              </div>
            );
          }

          return (
            <button
              key={face.faceId}
              type="button"
              aria-pressed={isSelected}
              aria-label={`Select ${face.label} (${face.position})`}
              onClick={() => handleSelectFace(face.faceId)}
              style={boxStyle}
              className={`group absolute min-h-[24px] min-w-[24px] cursor-pointer rounded-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-light ${stateClasses}`}
            >
              <span
                className={`absolute -top-2.5 left-1 rounded px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold shadow ${badgeClasses}`}
              >
                {badgeLabel}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {readOnly ? (
            faces.map((face, idx) => (
              <span
                key={face.faceId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-foreground/10 bg-surface/80 px-2.5 py-1 font-mono text-[11px] text-muted-soft"
              >
                <span className="font-bold text-primary-light">
                  #{idx + 1}
                </span>
                <span>{face.label}</span>
              </span>
            ))
          ) : (
            <>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                  slot1Face
                    ? "border-primary-soft/45 bg-primary/10 text-primary-pale"
                    : "border-foreground/10 bg-surface/80 text-muted"
                }`}
              >
                <span className="font-bold">Person 1</span>
                <span>→</span>
                <span>{slot1Face ? slot1Face.label : "Tap a face above"}</span>
              </span>

              {maxSelections === 2 ? (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                    slot2Face
                      ? "border-secondary-soft/45 bg-secondary/10 text-secondary-pale"
                      : "border-foreground/10 bg-surface/80 text-muted"
                  }`}
                >
                  <span className="font-bold">Person 2</span>
                  <span>→</span>
                  <span>
                    {slot2Face ? slot2Face.label : "Tap a second face above"}
                  </span>
                </span>
              ) : null}
            </>
          )}
        </div>

        {!readOnly && maxSelections === 2 && selectedFaceIds.length === 2 ? (
          <button
            type="button"
            onClick={handleSwapCoupleOrder}
            className="inline-flex items-center gap-1.5 rounded-lg border border-foreground/15 bg-surface px-2.5 py-1 font-mono text-[11px] font-semibold text-muted-soft transition hover:border-primary-soft/40 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-light"
          >
            <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
            <span>Swap order</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
