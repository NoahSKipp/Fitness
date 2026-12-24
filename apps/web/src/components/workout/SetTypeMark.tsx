import { ArrowDown, Flame, X } from "lucide-react";
import type { SetType } from "@anvil/shared";
import { cn } from "../ui/primitives";

const MARKS = {
  warmup: { icon: Flame, label: "Warm-up set", text: "text-warning", tint: "bg-warning/20", fill: true },
  failure: { icon: X, label: "Failure set", text: "text-danger", tint: "bg-danger/20", fill: false },
  dropset: { icon: ArrowDown, label: "Drop set", text: "text-water", tint: "bg-water/20", fill: false },
} as const;

const markOf = (type: string) => (type in MARKS ? MARKS[type as Exclude<SetType, "normal">] : null);

/** Background and text colour of a set's badge. */
export function setTypeCls(type: string, normal = "bg-raised text-ink"): string {
  const m = markOf(type);
  return m ? `${m.tint} ${m.text}` : normal;
}

/** Flame, cross or arrow for special sets; the set number for normal ones. */
export function SetTypeMark({ type, number, className }: { type: string; number: number; className?: string }) {
  const m = markOf(type);
  if (!m) return <>{number}</>;
  const Icon = m.icon;
  return (
    <span role="img" aria-label={m.label} title={m.label} className={cn("inline-flex align-middle", m.text)}>
      <Icon className={cn("h-4 w-4", className)} strokeWidth={2.75} fill={m.fill ? "currentColor" : "none"} aria-hidden="true" />
    </span>
  );
}
