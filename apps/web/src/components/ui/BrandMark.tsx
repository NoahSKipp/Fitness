import { cn } from "./primitives";

/** Anvil mark: ember tile, forged anvil, one spark. Source of truth: /brand/anvil-mark.svg */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      aria-hidden="true"
      className={cn("shrink-0 select-none", className)}
    >
      <rect width="512" height="512" rx="116" fill="#FF6B2C" />
      <g transform="translate(256 262) scale(1.04) translate(-251 -263)">
        <path
          d="M192 178 H382 C387 178 390 181 390 186 V202 H178 L187 183 C188 180 189.5 178 192 178 Z"
          fill="#1A0A02"
        />
        <path
          d="M178 212 H390 V236 C390 241 387 244 382 246 L346 254 C336 256 330 264 332 274 C335 292 346 310 368 320 C372 322 374 326 374 330 V342 C374 345 371 348 368 348 H306 C303 348 301 346 300 343 C296 330 284 321 269 321 C254 321 242 330 238 343 C237 346 235 348 232 348 H170 C167 348 164 345 164 342 V330 C164 326 166 322 170 320 C192 310 203 292 206 274 C208 262 201 255 189 253 C158 249 128 241 112 232 C108 229.5 109 223 114 221.5 L178 212 Z"
          fill="#1A0A02"
        />
        <path
          d="M330 118 L338 143 L363 151 L338 159 L330 184 L322 159 L297 151 L322 143 Z"
          fill="#FFE9DA"
          transform="translate(0 -26)"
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
