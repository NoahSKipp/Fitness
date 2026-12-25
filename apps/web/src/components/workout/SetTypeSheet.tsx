import { createPortal } from "react-dom";
import { Check, Trash2 } from "lucide-react";
import type { SetType } from "@anvil/shared";
import { useBackHandler } from "../../lib/back-navigation";
import { useScrollLock } from "../../lib/scroll-lock";
import { cn } from "../ui/primitives";
import { SetTypeMark, setTypeCls } from "./SetTypeMark";

const OPTIONS: Array<{ id: SetType; label: string; hint: string }> = [
  { id: "warmup", label: "Warm-up set", hint: "Not counted in volume" },
  { id: "normal", label: "Normal set", hint: "Your working sets" },
  { id: "failure", label: "Failure set", hint: "Taken to failure" },
  { id: "dropset", label: "Drop set", hint: "Reduce weight, keep going" },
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
  useScrollLock(open);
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
        className="qa-sheet relative w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface border-t border-x border-ink/[0.10] shadow-2xl shadow-black/80 px-4 pt-2.5 pb-4 safe-pb"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/20" />
        <h2 className="px-1 mb-3 text-xl font-bold tracking-tight text-ink">Set type</h2>

        <div className="rounded-2xl bg-well border border-ink/[0.06] divide-y divide-ink/[0.06] overflow-hidden">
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
                "qa-item w-full flex items-center gap-3 px-3.5 py-3 text-left cursor-pointer transition-colors hover:bg-ink/[0.04] active:bg-ink/[0.06]",
                current === o.id && "bg-ink/[0.04]"
              )}
            >
              <span className={cn("w-9 h-9 rounded-xl flex items-center justify-center font-bold tabular-nums shrink-0", setTypeCls(o.id, "bg-ink/[0.08] text-ink"))}>
                <SetTypeMark type={o.id} number={workingNumber} className="h-5 w-5" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-ink">{o.label}</span>
                <span className="block text-xs text-ink-faint">{o.hint}</span>
              </span>
              {current === o.id && <Check className="w-4 h-4 text-success shrink-0" />}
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
            className="qa-item mt-3 w-full h-11 rounded-2xl bg-danger/12 hover:bg-danger/22 text-danger text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-colors"
          >
            <Trash2 className="w-4 h-4" /> Remove set
          </button>
        )}
      </div>
    </div>,
    document.body
  );
}
