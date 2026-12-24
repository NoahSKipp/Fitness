import { Trophy } from "lucide-react";
import { formatWeight, type PrRecordType } from "@anvil/shared";
import { cn } from "../ui/primitives";

export interface PrMark {
  record_type: PrRecordType;
  value: number;
}

const ORDER: PrRecordType[] = ["best_1rm", "heaviest_weight", "best_set_volume", "best_session_volume"];

function prText(pr: PrMark, unit: "kg" | "lb"): string {
  const value = `${(Math.round(formatWeight(pr.value, unit) * 10) / 10).toLocaleString()} ${unit}`;
  switch (pr.record_type) {
    case "best_1rm":
      return `1RM ${value}`;
    case "heaviest_weight":
      return "Heaviest"; // the weight itself is already on the line
    case "best_set_volume":
      return `Set volume ${value}`;
    default:
      return `Total volume ${value}`;
  }
}

/** Small trophy line naming the records a set or an exercise broke. */
export function PrLine({ prs, unit, className }: { prs?: PrMark[] | null; unit: "kg" | "lb"; className?: string }) {
  if (!prs?.length) return null;
  const sorted = [...prs].sort((a, b) => ORDER.indexOf(a.record_type) - ORDER.indexOf(b.record_type));
  return (
    <div className={cn("flex items-start gap-1.5 text-xs font-medium text-warning tabular-nums", className)}>
      <Trophy className="mt-px h-3.5 w-3.5 shrink-0" role="img" aria-label="Personal record" />
      <span>{sorted.map((p) => prText(p, unit)).join(" · ")}</span>
    </div>
  );
}
