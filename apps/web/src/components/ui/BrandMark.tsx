import { cn } from "./primitives";

export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      aria-hidden="true"
      className={cn("shrink-0 select-none rounded-full", className)}
    >
      <circle cx="256" cy="256" r="246" fill="#1780EA" />
      <circle cx="256" cy="256" r="200" fill="#000000" />
      {/* Symmetrical white barbell with crisp black gaps and Hevy-blue center grip */}
      <rect x="130" y="236.5" width="252" height="39" fill="#FFFFFF" />
      <rect x="228.5" y="246.75" width="55" height="18.5" rx="4" fill="#1780EA" />
      <rect x="143.5" y="174.75" width="7" height="162.5" fill="#000000" />
      <rect x="361.5" y="174.75" width="7" height="162.5" fill="#000000" />
      <rect x="114.5" y="242.25" width="9.5" height="27.5" fill="#FFFFFF" />
      <rect x="388" y="242.25" width="9.5" height="27.5" fill="#FFFFFF" />
      <rect x="124" y="201" width="19.5" height="110" fill="#FFFFFF" />
      <rect x="368.5" y="201" width="19.5" height="110" fill="#FFFFFF" />
      <rect x="150.5" y="174.75" width="34.5" height="162.5" fill="#FFFFFF" />
      <rect x="327" y="174.75" width="34.5" height="162.5" fill="#FFFFFF" />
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
        "font-display font-bold uppercase tracking-[0.09em] text-white leading-none select-none",
        size === "sm" && "text-[15px]",
        size === "md" && "text-[19px]",
        size === "lg" && "text-3xl tracking-[0.11em]",
        className
      )}
    >
      IRONSPARK
    </span>
  );
}
