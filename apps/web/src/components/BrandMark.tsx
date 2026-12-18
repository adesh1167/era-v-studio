interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "h-9 w-9" }: BrandMarkProps) {
  return (
    <img
      src="/icons/brand-icon.png"
      alt=""
      aria-hidden="true"
      width={64}
      height={64}
      decoding="async"
      className={`block shrink-0 select-none object-contain ${className}`}
    />
  );
}
