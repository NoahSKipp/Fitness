import { useState, useEffect } from "react";
import { calculatePlates, type WeightUnit } from "@anvil/shared";
import { Button, Input, Label, Modal } from "../ui/primitives";

const PLATE_COLORS: Record<number, { bg: string; h: string; text: string }> = {
  25: { bg: "#EF4444", h: "h-24", text: "text-white" },
  20: { bg: "var(--color-accent)", h: "h-24", text: "text-white" },
  15: { bg: "#F59E0B", h: "h-20", text: "text-black" },
  10: { bg: "#10B981", h: "h-16", text: "text-black" },
  5: { bg: "#F3F4F6", h: "h-12", text: "text-black" },
  2.5: { bg: "#a39a91", h: "h-10", text: "text-black" },
  1.25: { bg: "#64748B", h: "h-8", text: "text-white" },
  45: { bg: "var(--color-accent)", h: "h-24", text: "text-white" },
  35: { bg: "#F59E0B", h: "h-20", text: "text-black" },
};

export function PlateCalculatorModal({
  open,
  onOpenChange,
  initialWeight,
  unit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialWeight: number;
  unit: WeightUnit;
}) {
  const defaultBar = unit === "lb" ? 45 : 20;
  const [target, setTarget] = useState(String(initialWeight || (unit === "lb" ? 135 : 60)));
  const [barWeight, setBarWeight] = useState(defaultBar);

  useEffect(() => {
    if (open) {
      setTarget(String(initialWeight > 0 ? initialWeight : unit === "lb" ? 135 : 60));
      setBarWeight(unit === "lb" ? 45 : 20);
    }
  }, [open, initialWeight, unit]);

  const parsedTarget = parseFloat(target) || 0;
  const result = calculatePlates(parsedTarget, barWeight, unit);

  const flatPlates: number[] = [];
  for (const p of result.perSide) {
    for (let i = 0; i < p.count; i++) flatPlates.push(p.plate);
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Barbell Plate Calculator"
      description="Visual plate loading per side for your target total weight."
      maxWidth="max-w-md"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Target Weight ({unit})</Label>
            <Input
              type="number"
              step="any"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="font-mono text-base tabular-nums"
            />
          </div>
          <div>
            <Label>Bar Weight ({unit})</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {(unit === "lb" ? [45, 35] : [20, 15]).map((b) => (
                <Button
                  key={b}
                  type="button"
                  size="md"
                  variant={barWeight === b ? "primary" : "secondary"}
                  onClick={() => setBarWeight(b)}
                  className="font-mono tabular-nums"
                >
                  {b}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Visual Barbell Sleeve */}
        <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.08] px-4 py-6">
          <div className="flex items-center justify-center min-h-[112px]">
            {/* Left collar/bar */}
            <div className="h-3 w-10 bg-gradient-to-b from-[#a39a91] to-[#4B5563] rounded-l-sm" />
            <div className="h-7 w-2.5 bg-[#8a8178] rounded-sm mr-0.5" />
            {/* Plates (heaviest inside) */}
            <div className="flex items-center gap-1">
              {flatPlates.length === 0 ? (
                <span className="text-xs text-[#a39a91] px-3">Empty bar</span>
              ) : (
                flatPlates.map((plate, idx) => {
                  const style = PLATE_COLORS[plate] ?? {
                    bg: "var(--color-accent)",
                    h: "h-14",
                    text: "text-white",
                  };
                  return (
                    <div
                      key={`${plate}-${idx}`}
                      className={`w-7 ${style.h} ${style.text} rounded-[4px] flex items-center justify-center text-xs font-bold shadow-md border border-black/30 tabular-nums`}
                      style={{ backgroundColor: style.bg }}
                    >
                      <span className="-rotate-90 whitespace-nowrap">{plate}</span>
                    </div>
                  );
                })
              )}
            </div>
            {/* Sleeve end */}
            <div className="h-3 w-12 bg-gradient-to-b from-[#a39a91] to-[#4B5563] rounded-r-sm ml-0.5" />
          </div>
          <div className="text-center text-xs text-[#a39a91] mt-3 tabular-nums">
            Showing <span className="text-white font-semibold">one side</span> ({result.perSideTotal} {unit} per side + {barWeight} {unit} bar)
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#a39a91]">
            <span>Achievable Total</span>
            <span className="font-mono text-sm font-semibold text-white tabular-nums">
              {result.achievableWeight} {unit}
            </span>
          </div>
          {result.remainder > 0 && (
            <div className="text-xs text-[#FBBF24] bg-[#F59E0B]/10 border border-[#F59E0B]/20 rounded-lg px-3 py-2">
              Closest load is {result.remainder} {unit} below target with standard plates.
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {result.perSide.map((p) => (
              <div
                key={p.plate}
                className="flex items-center gap-1.5 rounded-lg bg-[#1d1a18] border border-white/8 px-3 py-1.5 text-xs font-mono tabular-nums"
              >
                <span className="text-accent font-bold">{p.count}×</span>
                <span className="text-white">
                  {p.plate} {unit}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
