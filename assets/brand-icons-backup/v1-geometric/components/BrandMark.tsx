import { useId } from "react";

interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "h-9 w-9" }: BrandMarkProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `ev-bg-${uid}`;
  const amberId = `ev-amber-${uid}`;
  const roseId = `ev-rose-${uid}`;
  const borderId = `ev-border-${uid}`;
  const vGradId = `ev-v-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={bgId}
          x1="0"
          y1="0"
          x2="64"
          y2="64"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#181820" />
          <stop offset="55%" stopColor="#0d0d11" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <radialGradient id={amberId} cx="18%" cy="18%" r="65%">
          <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={roseId} cx="85%" cy="85%" r="65%">
          <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={borderId}
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.75" />
          <stop offset="50%" stopColor="#f97316" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient
          id={vGradId}
          x1="14"
          y1="14"
          x2="50"
          y2="52"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="38%" stopColor="#f59e0b" />
          <stop offset="72%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#f43f5e" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${bgId})`} />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill={`url(#${amberId})`}
      />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill={`url(#${roseId})`}
      />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="13.25"
        stroke={`url(#${borderId})`}
        strokeWidth="1.5"
      />

      <path
        d="M12 18V12H18"
        stroke="#f59e0b"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M52 46V52H46"
        stroke="#f43f5e"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <path
        d="M16 17H25.4L32 38.2L38.6 17H48L36.7 49H27.3L16 17Z"
        fill={`url(#${vGradId})`}
      />
      <circle cx="50.5" cy="13.5" r="2.3" fill="#f43f5e" />
    </svg>
  );
}
