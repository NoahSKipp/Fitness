import { createPortal } from "react-dom";
import { Check, Trash2 } from "lucide-react";
import type { SetType } from "@anvil/shared";
import { useBackHandler } from "../../lib/back-navigation";
import { cn } from "../ui/primitives";

const OPTIONS: Array<{ id: SetType; short: string | null; label: string; hint: string; tint: string }> = [
  { id: "warmup", short: "W", label: "Warm-up set", hint: "Not counted in volume", tint: "bg-[#F59E0B]/20 text-[#FBBF24]" },
  { id: "normal", short: null, label: "Normal set", hint: "Your working sets", tint: "bg-white/[0.08] text-[#f6f3ef]" },
  { id: "failure", short: "F", label: "Failure set", hint: "Taken to failure", tint: "bg-[#EF4444]/20 text-[#F87171]" },
  { id: "dropset", short: "D", label: "Drop set", hint: "Reduce weight, keep going", tint: "bg-[#06B6D4]/20 text-[#22D3EE]" },
];

/** Bottom sheet (same motion as Quick Actions) for choosing a set's type or removing it. */
export function SetTypeSheet({
  open,
  current,
  workingNumber,
  canRemove,
  onSelect,
  onRemove,
  onClose,
}: {
  open: boolean;
  current: SetType;
  workingNumber: number;
  canRemove: boolean;
  onSelect: (t: SetType) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useBackHandler(open, () => {
    onClose();
    return true;
  });
  if (!open) return null;

  return createPortal(
    // Radix dialogs make everything outside inert; opt this sheet back in.
    <div className="fixed inset-0 z-[90] flex items-end justify-center" style={{ pointerEvents: "auto" }}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="qa-backdrop absolute inset-0 bg-black/65 backdrop-blur-[2px] cursor-pointer"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Set type"
        className="qa-sheet relative w-full max-w-md rounded-t-[28px] bg-[#151311] border-t border-x border-white/[0.10] shadow-2xl shadow-black/80 px-4 pt-2.5 pb-4 safe-pb"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <h2 className="px-1 mb-3 text-xl font-bold tracking-tight text-white">Set type</h2>

        <div className="rounded-2xl bg-[#0d0c0a] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
          {OPTIONS.map((o, i) => (
            <button
              key={o.id}
              type="button"
              style={{ "--i": i } as React.CSSProperties}
              onClick={() => {
                onSelect(o.id);
                onClose();
              }}
              className={cn(
                "qa-item w-full flex items-center gap-3 px-3.5 py-3 text-left cursor-pointer transition-colors hover:bg-white/[0.04] active:bg-white/[0.06]",
                current === o.id && "bg-white/[0.04]"
              )}
            >
              <span className={cn("w-9 h-9 rounded-xl flex items-center justify-center font-bold tabular-nums shrink-0", o.tint)}>
                {o.short ?? workingNumber}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-white">{o.label}</span>
                <span className="block text-xs text-[#8a8178]">{o.hint}</span>
              </span>
              {current === o.id && <Check className="w-4 h-4 text-[#34D399] shrink-0" />}
            </button>
          ))}
        </div>

        {canRemove && (
          <button
            type="button"
            style={{ "--i": 5 } as React.CSSProperties}
            onClick={() => {
              onRemove();
              onClose();
            }}
            className="qa-item mt-3 w-full h-11 rounded-2xl bg-[#EF4444]/12 hover:bg-[#EF4444]/22 text-[#F87171] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-colors"
          >
            <Trash2 className="w-4 h-4" /> Remove set
          </button>
        )}
      </div>
    </div>,
    document.body
  );
}
