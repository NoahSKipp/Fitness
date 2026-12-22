import { cn } from "./primitives";

/** Anvil mark: accent tile, weight-plate ring and a minimal anvil. Source of truth: /brand/anvil-mark.svg */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      aria-hidden="true"
      className={cn("shrink-0 select-none", className)}
    >
      <rect width="512" height="512" rx="116" style={{ fill: "var(--color-accent)" }} />
      <g transform="translate(256 256) scale(0.93) translate(-256 -256)" style={{ fill: "none", stroke: "var(--color-on-accent)" }}>
        <circle cx="256" cy="256" r="200" strokeWidth="30" />
        <circle cx="256" cy="256" r="166" strokeWidth="8" />
        <path
          transform="translate(256 256) scale(0.68) translate(-254 -259.5)"
          d="M64 170 Q64 164 70 163 L172 148 Q178 147 184 147 H430 Q444 147 444 161 V196 Q444 208 432 210 L400 214 C384 216 372 224 366 238 C360 256 360 276 372 296 C380 308 400 318 420 326 Q432 332 432 346 V360 Q432 372 420 372 H160 Q148 372 148 360 V346 Q148 332 160 326 C180 318 200 308 208 296 C220 276 220 256 214 238 C208 222 196 214 180 213 C140 210 90 196 68 180 Q64 176 64 170 Z"
          stroke="none"
          style={{ fill: "var(--color-on-accent)" }}
        />
      </g>
    </svg>
  );
}

export function BrandWordmark({
  size = "md",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-display font-bold uppercase tracking-[0.14em] text-white leading-none select-none",
        size === "sm" && "text-lg",
        size === "md" && "text-xl",
        size === "lg" && "text-3xl tracking-[0.16em]",
        className
      )}
    >
      ANVIL
    </span>
  );
}
