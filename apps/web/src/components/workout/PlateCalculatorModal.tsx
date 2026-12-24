import { useState, useEffect } from "react";
import { calculatePlates, type WeightUnit } from "@anvil/shared";
import { LoadedBar } from "./LoadedBar";
import { Button, Input, Label, Modal } from "../ui/primitives";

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

        <div className="rounded-lg bg-well px-3 py-4">
          <LoadedBar weight={parsedTarget} bar={barWeight} unit={unit} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Achievable Total</span>
            <span className="font-mono text-sm font-semibold text-ink tabular-nums">
              {result.achievableWeight} {unit}
            </span>
          </div>
          {result.remainder > 0 && (
            <div className="text-xs text-warning bg-warning/10 border border-warning/20 rounded-lg px-3 py-2">
              Closest load is {result.remainder} {unit} below target with standard plates.
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {result.perSide.map((p) => (
              <div
                key={p.plate}
                className="flex items-center gap-1.5 rounded-lg bg-raised border border-ink/8 px-3 py-1.5 text-xs font-mono tabular-nums"
              >
                <span className="text-ink font-bold">{p.count}×</span>
                <span className="text-ink">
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
