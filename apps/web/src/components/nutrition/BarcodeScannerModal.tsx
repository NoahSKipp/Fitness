import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Html5Qrcode } from "html5-qrcode";
import { Plus, ScanBarcode } from "lucide-react";
import type { MealSlot } from "@ironspark/shared";
import { apiGet, apiPost } from "../../lib/api";
import type { FoodItem } from "../../lib/types";
import { Button, Input, Label, Modal, useToast } from "../ui/primitives";

export function BarcodeScannerModal({
  open,
  onOpenChange,
  mealSlot,
  loggedDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mealSlot: MealSlot;
  loggedDate: string;
}) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [foundFood, setFoundFood] = useState<FoodItem | null>(null);
  const [looking, setLooking] = useState(false);
  const [qty, setQty] = useState("1");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const stopScanner = async () => {
    const s = scannerRef.current;
    scannerRef.current = null;
    if (s) {
      try {
        if (s.isScanning) await s.stop();
        s.clear();
      } catch {
        // ignore stop errors
      }
    }
  };

  const lookupBarcode = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setLooking(true);
    setFoundFood(null);
    try {
      const res = await apiGet<{ food: FoodItem }>(`/api/v1/foods/barcode/${encodeURIComponent(clean)}`);
      setFoundFood(res.food);
      await stopScanner();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Product not found", "error");
    } finally {
      setLooking(false);
    }
  };

  useEffect(() => {
    if (!open) {
      void stopScanner();
      setFoundFood(null);
      setCameraError(null);
      setManualCode("");
      setQty("1");
      return;
    }

    const elemId = "ironspark-barcode-reader";
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || !document.getElementById(elemId)) return;
      try {
        const html5 = new Html5Qrcode(elemId);
        scannerRef.current = html5;
        await html5.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 140 } },
          (decoded) => {
            void lookupBarcode(decoded);
          },
          () => {}
        );
      } catch {
        setCameraError("Camera unavailable on this device. Enter a barcode manually below.");
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      void stopScanner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const logProduct = async () => {
    if (!foundFood) return;
    const mult = Math.max(0.1, parseFloat(qty) || 1);
    try {
      await apiPost("/api/v1/nutrition/logs", {
        logged_date: loggedDate,
        meal_slot: mealSlot,
        entry_type: "food",
        food_id: foundFood.id,
        name: foundFood.name,
        brand: foundFood.brand,
        quantity: mult,
        serving_size: foundFood.serving_size,
        serving_unit: foundFood.serving_unit,
        calories_kcal: Math.round(foundFood.calories_kcal * mult * 100) / 100,
        protein_g: Math.round(foundFood.protein_g * mult * 100) / 100,
        carbs_g: Math.round(foundFood.carbs_g * mult * 100) / 100,
        fat_g: Math.round(foundFood.fat_g * mult * 100) / 100,
        fiber_g: Math.round(foundFood.fiber_g * mult * 100) / 100,
        sugar_g: Math.round(foundFood.sugar_g * mult * 100) / 100,
        sodium_mg: Math.round(foundFood.sodium_mg * mult * 100) / 100,
      });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Logged ${foundFood.name}`, "success");
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to log food", "error");
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Scan Barcode"
      description="Look up products instantly via local cache or OpenFoodFacts."
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        {!foundFood && (
          <div className="rounded-xl overflow-hidden bg-[#0B0E14] border border-white/[0.08]">
            <div id="ironspark-barcode-reader" className="w-full min-h-[180px]" />
            {cameraError && (
              <div className="p-4 text-xs text-[#9CA3AF] text-center flex items-center justify-center gap-2">
                <ScanBarcode className="w-4 h-4 shrink-0" />
                {cameraError}
              </div>
            )}
          </div>
        )}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void lookupBarcode(manualCode);
          }}
        >
          <Input
            placeholder="Manual EAN / UPC (e.g. 5449000000996)"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            className="font-mono text-xs"
          />
          <Button type="submit" disabled={looking}>
            {looking ? "..." : "Lookup"}
          </Button>
        </form>

        {foundFood && (
          <div className="rounded-xl bg-[#0B0E14] border border-[#10B981]/30 p-4 space-y-3">
            <div>
              <div className="text-sm font-semibold text-white">{foundFood.name}</div>
              <div className="text-xs text-[#9CA3AF]">
                {foundFood.brand ?? "OpenFoodFacts"} · {foundFood.serving_size}
                {foundFood.serving_unit}
              </div>
              <div className="mt-2 font-mono text-xs text-[#D1D5DB] tabular-nums">
                {Math.round(foundFood.calories_kcal)} kcal · P {Math.round(foundFood.protein_g)}g · C{" "}
                {Math.round(foundFood.carbs_g)}g · F {Math.round(foundFood.fat_g)}g
              </div>
            </div>
            <div>
              <Label>Servings</Label>
              <Input
                type="number"
                step="0.25"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="font-mono"
              />
            </div>
            <Button className="w-full" onClick={logProduct}>
              <Plus className="w-4 h-4" /> Log to {mealSlot}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
