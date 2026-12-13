import { BRAND } from "@bsc/backend/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The official BSC logo. Size it with a height class (e.g. "h-10"); the width
 * follows the artwork's proportions, so it is never stretched or cropped.
 * The artwork has navy lettering, so in dark mode it sits on a white plate
 * (see .brand-logo in globals.css).
 */
export function BrandLogo({ className, priority = false }: { className?: string; priority?: boolean }) {
  return (
    <picture>
      <source srcSet={BRAND.logoWeb} type="image/webp" />
      <img
        src={BRAND.logoWebPng}
        alt="BSC — Since 1938"
        width={600}
        height={331}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className={cn("brand-logo block h-10 w-auto max-w-full object-contain", className)}
        style={{ aspectRatio: `${BRAND.aspect}` }}
      />
    </picture>
  );
}
