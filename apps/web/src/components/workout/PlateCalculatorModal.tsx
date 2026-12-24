import { useEffect, useState } from "react";
import { calculatePlates, type WeightUnit } from "@anvil/shared";
import { BAR_PRESETS, PLATE_SIZES, loadPlateSetup, savePlateSetup, type PlateSetup } from "../../lib/plate-setup";
import { Input, Label, Modal, cn } from "../ui/primitives";
import { LoadedBar } from "./LoadedBar";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-11 min-w-12 rounded-lg px-3 text-sm font-semibold tabular-nums cursor-pointer",
        on ? "bg-primary text-on-primary" : "bg-raised text-ink-muted"
      )}
    >
      {children}
    </button>
  );
}

export function PlateCalculatorModal({
  open,
  onOpenChange,
  initialWeight,
  startWeight,
  unit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialWeight: number;
  /** The exercise's saved starting weight, used instead of your usual bar. */
  startWeight?: number;
  unit: WeightUnit;
}) {
  const [target, setTarget] = useState("");
  const [bar, setBar] = useState("");
  const [setup, setSetup] = useState<PlateSetup>(() => loadPlateSetup(unit));

  useEffect(() => {
    if (!open) return;
    const saved = loadPlateSetup(unit);
    setSetup(saved);
    setBar(String(startWeight || saved.bar));
    setTarget(String(initialWeight > 0 ? initialWeight : unit === "lb" ? 135 : 60));
  }, [open, initialWeight, startWeight, unit]);

  const barWeight = Math.max(0, parseFloat(bar) || 0);
  const result = calculatePlates(parseFloat(target) || 0, barWeight, unit, setup.plates);
  const perSide = result.perSide.flatMap((p) => Array.from({ length: p.count }, () => p.plate));

  const update = (next: PlateSetup) => {
    setSetup(next);
    savePlateSetup(unit, next);
  };
  const changeBar = (value: string) => {
    setBar(value);
    const n = parseFloat(value);
    // A machine's starting weight is not your usual bar, so it is not remembered as one.
    if (!startWeight && n >= 0) update({ ...setup, bar: n });
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Plate calculator" maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="rounded-lg bg-well px-3 py-4 text-center">
          <LoadedBar plates={perSide} unit={unit} />
          <div className="mt-2 font-stat text-2xl font-bold text-ink">
            {result.perSide.length
              ? result.perSide.map((p) => (p.count > 1 ? `${p.count} × ${p.plate}` : p.plate)).join(" + ")
              : "No plates"}
          </div>
          <div className="text-sm text-ink-muted tabular-nums">
            {result.perSide.length ? "per side, " : ""}
            {result.achievableWeight} {unit} in total
          </div>
          {result.remainder > 0 && (
            <div className="mt-1 text-sm text-warning tabular-nums">
              {result.remainder} {unit} short of your target with these plates
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Target ({unit})</Label>
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              aria-label="Target weight"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="text-lg font-bold tabular-nums"
            />
          </div>
          <div>
            <Label>{startWeight ? "Starting weight" : "Bar"} ({unit})</Label>
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              aria-label="Bar weight"
              value={bar}
              onChange={(e) => changeBar(e.target.value)}
              className="text-lg font-bold tabular-nums"
            />
          </div>
        </div>
        {!startWeight && (
          <div className="flex gap-1.5">
            {BAR_PRESETS[unit].map((b) => (
              <Chip key={b} on={barWeight === b} onClick={() => changeBar(String(b))}>
                {b} {unit} bar
              </Chip>
            ))}
          </div>
        )}

        <div>
          <Label>Plates you have ({unit})</Label>
          <div className="flex flex-wrap gap-1.5">
            {PLATE_SIZES[unit].map((p) => {
              const on = setup.plates.includes(p);
              return (
                <Chip
                  key={p}
                  on={on}
                  onClick={() => update({ ...setup, plates: on ? setup.plates.filter((x) => x !== p) : [...setup.plates, p] })}
                >
                  {p}
                </Chip>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
