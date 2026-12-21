import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Pencil, Plus, Star, Utensils } from "lucide-react";
import type { MealSlot } from "@anvil/shared";
import { apiGet, apiPost, apiPut } from "../../lib/api";
import { maybeAutoWriteNutrition } from "../../lib/health-connect";
import type { FoodItem } from "../../lib/types";
import { Badge, Button, Input, Label, Modal, SelectNative, cn, useToast } from "../ui/primitives";

const NUTRISCORE_BG: Record<string, string> = {
  a: "bg-[#038141] text-white",
  b: "bg-[#85BB2F] text-black",
  c: "bg-[#FECB02] text-black",
  d: "bg-[#EE8100] text-white",
  e: "bg-[#E63E11] text-white",
};

export function FoodDetailModal({
  foodId,
  initialFood,
  onClose,
  mealSlot = "lunch",
  loggedDate,
  mode = "log",
  onPickFood,
}: {
  foodId: string | null;
  initialFood?: FoodItem | null;
  onClose: () => void;
  mealSlot?: MealSlot;
  loggedDate?: string;
  mode?: "log" | "pick";
  onPickFood?: (food: FoodItem, servings: number) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [slot, setSlot] = useState<MealSlot>(mealSlot);
  const [measureMode, setMeasureMode] = useState<"servings" | "grams">("servings");
  const [qty, setQty] = useState("1");
  const [gramsVal, setGramsVal] = useState("100");
  const [showIngredients, setShowIngredients] = useState(false);
  const [logging, setLogging] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const effectiveId = foodId ?? initialFood?.id ?? null;

  const { data } = useQuery({
    queryKey: ["food-detail", effectiveId],
    queryFn: () =>
      apiGet<{ food: FoodItem; usage_count: number; last_logged_at: string | null }>(
        `/api/v1/foods/${effectiveId}`
      ),
    enabled: Boolean(effectiveId),
  });

  const [corrected, setCorrected] = useState<FoodItem | null>(null);
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState({ size: "", unit: "g", kcal: "", p: "", c: "", f: "" });
  const [savingFix, setSavingFix] = useState(false);
  const food = corrected ?? data?.food ?? initialFood ?? null;

  useEffect(() => {
    setCorrected(null);
    setFixing(false);
  }, [effectiveId]);

  const openFix = () => {
    if (!food) return;
    setFix({
      size: String(food.serving_size),
      unit: food.serving_unit,
      kcal: String(Math.round(food.calories_kcal * 10) / 10),
      p: String(Math.round(food.protein_g * 10) / 10),
      c: String(Math.round(food.carbs_g * 10) / 10),
      f: String(Math.round(food.fat_g * 10) / 10),
    });
    setFixing(true);
  };

  const saveFix = async () => {
    if (!food) return;
    const size = parseFloat(fix.size);
    if (!(size > 0)) {
      toast("Enter a serving size above 0.", "error");
      return;
    }
    setSavingFix(true);
    try {
      const res = await apiPost<{ food: FoodItem }>(`/api/v1/foods/${food.id}/correct`, {
        serving_size: size,
        serving_unit: fix.unit.trim() || "g",
        calories_kcal: parseFloat(fix.kcal) || 0,
        protein_g: parseFloat(fix.p) || 0,
        carbs_g: parseFloat(fix.c) || 0,
        fat_g: parseFloat(fix.f) || 0,
      });
      setCorrected(res.food);
      setFixing(false);
      setQty("1");
      setMeasureMode("servings");
      setGramsVal(String(res.food.serving_size));
      queryClient.invalidateQueries({ queryKey: ["foods-search"] });
      toast("Saved. Your corrected values will be used from now on.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save correction", "error");
    } finally {
      setSavingFix(false);
    }
  };

  useEffect(() => {
    setSlot(mealSlot);
    setQty("1");
    setMeasureMode("servings");
    setImgFailed(false);
    setShowIngredients(false);
    if (food?.serving_size) {
      setGramsVal(String(food.serving_size));
    }
  }, [effectiveId, mealSlot, food?.serving_size]);

  const toggleFavorite = async () => {
    if (!food) return;
    try {
      await apiPut(`/api/v1/foods/${food.id}`, { is_favorite: !food.is_favorite });
      queryClient.invalidateQueries({ queryKey: ["food-detail", food.id] });
      queryClient.invalidateQueries({ queryKey: ["foods-search"] });
      toast(food.is_favorite ? "Removed from favorites" : "Added to favorites!", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update favorite", "error");
    }
  };

  const supportsGrams =
    food && (food.serving_unit.toLowerCase() === "g" || food.serving_unit.toLowerCase() === "ml");
  const mult =
    food && supportsGrams && measureMode === "grams"
      ? Math.max(0.01, (parseFloat(gramsVal) || 0) / Math.max(1, food.serving_size))
      : Math.max(0.05, parseFloat(qty) || 1);

  const cal = food ? Math.round(food.calories_kcal * mult) : 0;
  const pro = food ? Math.round(food.protein_g * mult * 10) / 10 : 0;
  const carb = food ? Math.round(food.carbs_g * mult * 10) / 10 : 0;
  const fat = food ? Math.round(food.fat_g * mult * 10) / 10 : 0;
  const fib = food ? Math.round(food.fiber_g * mult * 10) / 10 : 0;
  const sug = food ? Math.round(food.sugar_g * mult * 10) / 10 : 0;
  const sod = food ? Math.round(food.sodium_mg * mult) : 0;

  const macroTotalKcal = Math.max(1, pro * 4 + carb * 4 + fat * 9);
  const proPct = Math.round(((pro * 4) / macroTotalKcal) * 100);
  const carbPct = Math.round(((carb * 4) / macroTotalKcal) * 100);
  const fatPct = Math.max(0, 100 - proPct - carbPct);

  const handleAction = async () => {
    if (!food) return;
    if (mode === "pick" && onPickFood) {
      onPickFood(food, Math.round(mult * 1000) / 1000);
      toast(`Added ${food.name}`, "success");
      onClose();
      return;
    }

    setLogging(true);
    try {
      await apiPost("/api/v1/nutrition/logs", {
        logged_date: loggedDate ?? new Date().toISOString().slice(0, 10),
        meal_slot: slot,
        entry_type: "food",
        food_id: food.id,
        name: food.name,
        brand: food.brand,
        quantity: Math.round(mult * 1000) / 1000,
        serving_size: food.serving_size,
        serving_unit: food.serving_unit,
        calories_kcal: cal,
        protein_g: pro,
        carbs_g: carb,
        fat_g: fat,
        fiber_g: fib,
        sugar_g: sug,
        sodium_mg: sod,
      });
      void maybeAutoWriteNutrition({
        name: food.name,
        mealSlot: slot,
        calories: cal,
        protein: pro,
        carbs: carb,
        fat: fat,
        fiber: fib,
        sugar: sug,
        sodiumMg: sod,
      });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      queryClient.invalidateQueries({ queryKey: ["food-detail", food.id] });
      toast(`Logged ${food.name} to ${slot}`, "success");
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to log food", "error");
    } finally {
      setLogging(false);
    }
  };

  return (
    <Modal
      open={Boolean(effectiveId)}
      onOpenChange={(o) => !o && onClose()}
      title={food?.name ?? "Food Details"}
      description={food?.brand ?? food?.category ?? undefined}
      maxWidth="max-w-lg"
      fullScreenMobile
    >
      {!food ? (
        <div className="py-12 text-center text-xs text-[#8a8178]">Loading food details...</div>
      ) : (
        <div className="space-y-4 font-nutrition">
          {/* Product Image & Badges */}
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start rounded-2xl bg-[#0d0c0a] border border-white/[0.08] p-4">
            {food.image_url && !imgFailed ? (
              <div className="w-32 h-32 rounded-2xl bg-white border border-white/10 overflow-hidden flex items-center justify-center p-1.5 shrink-0">
                <img
                  src={food.image_url}
                  alt={food.name}
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-24 h-24 rounded-2xl bg-[#1d1a18] border border-white/10 flex items-center justify-center text-accent-soft shrink-0">
                <Utensils className="w-9 h-9" />
              </div>
            )}

            <div className="flex-1 min-w-0 w-full space-y-2 text-center sm:text-left">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-bold text-white leading-snug">{food.name}</h3>
                <button
                  type="button"
                  onClick={() => void toggleFavorite()}
                  aria-label="Toggle favorite"
                  className="p-1.5 rounded-lg hover:bg-white/8 cursor-pointer shrink-0"
                >
                  <Star
                    className={cn(
                      "w-4.5 h-4.5",
                      food.is_favorite ? "fill-[#FBBF24] text-[#FBBF24]" : "text-[#8a8178]"
                    )}
                  />
                </button>
              </div>
              {food.brand && <div className="text-xs text-[#a39a91]">{food.brand}</div>}

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                {food.nutriscore_grade && (
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-md text-xs font-black ",
                      NUTRISCORE_BG[food.nutriscore_grade.toLowerCase()] ?? "bg-white/10 text-white"
                    )}
                  >
                    Nutri-Score {food.nutriscore_grade}
                  </span>
                )}
                <Badge tone="neutral">{food.source}</Badge>
                {food.barcode && <Badge tone="cyan">{food.barcode}</Badge>}
              </div>

              <div className="text-xs text-[#8a8178]">
                Base serving: <span className="font-mono text-[#d8d0c8]">{food.serving_size}{food.serving_unit}</span>
                {food.serving_label ? ` (${food.serving_label})` : ""}
                {data && data.usage_count > 0 && (
                  <>
                    {" "}· Logged <span className="text-[#34D399] font-semibold">{data.usage_count}×</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Quantity & Slot Picker */}
          <div className="rounded-2xl bg-[#0d0c0a] border border-white/[0.08] p-4 space-y-3">
            {supportsGrams && (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#151311] p-1 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setMeasureMode("servings")}
                  className={cn(
                    "py-1.5 text-xs font-semibold rounded-md cursor-pointer",
                    measureMode === "servings" ? "bg-accent text-on-accent" : "text-[#a39a91]"
                  )}
                >
                  Servings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMeasureMode("grams");
                    setGramsVal(String(Math.round(food.serving_size * (parseFloat(qty) || 1))));
                  }}
                  className={cn(
                    "py-1.5 text-xs font-semibold rounded-md cursor-pointer",
                    measureMode === "grams" ? "bg-accent text-on-accent" : "text-[#a39a91]"
                  )}
                >
                  Exact {food.serving_unit}
                </button>
              </div>
            )}

            <div className={cn("grid gap-3", mode === "log" ? "grid-cols-2" : "grid-cols-1")}>
              <div>
                <Label>
                  {supportsGrams && measureMode === "grams"
                    ? `Amount (${food.serving_unit})`
                    : "Servings"}
                </Label>
                {supportsGrams && measureMode === "grams" ? (
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="1"
                    value={gramsVal}
                    onChange={(e) => setGramsVal(e.target.value)}
                    className="font-mono"
                  />
                ) : (
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.25"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="font-mono"
                  />
                )}
              </div>
              {mode === "log" && (
                <div>
                  <Label>Meal Slot</Label>
                  <SelectNative value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
                    <option value="breakfast">Breakfast</option>
                    <option value="lunch">Lunch</option>
                    <option value="dinner">Dinner</option>
                    <option value="snacks">Snacks</option>
                  </SelectNative>
                </div>
              )}
            </div>
          </div>

          {/* Fix wrong info */}
          {fixing ? (
            <div className="rounded-2xl bg-[#0d0c0a] border border-white/[0.08] p-4 space-y-3">
              <div className="text-sm font-semibold text-white">Correct this food</div>
              <p className="text-xs text-[#8a8178]">
                Values are per serving. Fixed values are saved to your account and used whenever you
                log or scan this product.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label>Serving size</Label>
                  <Input type="number" inputMode="decimal" value={fix.size} onChange={(e) => setFix({ ...fix, size: e.target.value })} className="font-mono" />
                </div>
                <div>
                  <Label>Unit</Label>
                  <Input value={fix.unit} onChange={(e) => setFix({ ...fix, unit: e.target.value })} />
                </div>
                <div>
                  <Label>Calories</Label>
                  <Input type="number" inputMode="decimal" value={fix.kcal} onChange={(e) => setFix({ ...fix, kcal: e.target.value })} className="font-mono" />
                </div>
                <div>
                  <Label>Protein (g)</Label>
                  <Input type="number" inputMode="decimal" value={fix.p} onChange={(e) => setFix({ ...fix, p: e.target.value })} className="font-mono" />
                </div>
                <div>
                  <Label>Carbs (g)</Label>
                  <Input type="number" inputMode="decimal" value={fix.c} onChange={(e) => setFix({ ...fix, c: e.target.value })} className="font-mono" />
                </div>
                <div>
                  <Label>Fat (g)</Label>
                  <Input type="number" inputMode="decimal" value={fix.f} onChange={(e) => setFix({ ...fix, f: e.target.value })} className="font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setFixing(false)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void saveFix()} disabled={savingFix}>
                  {savingFix ? "Saving..." : "Save correction"}
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={openFix}
              className="w-full flex items-center justify-center gap-1.5 text-xs text-[#a39a91] hover:text-white py-1 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" /> Portion or nutrition wrong? Fix it
            </button>
          )}

          {/* Macro Ratio Bar + Facts Grid */}
          <div className="rounded-2xl bg-[#0d0c0a] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-[#a39a91]">
                Nutrition Facts
              </span>
              <span className="font-mono text-2xl font-bold text-white tabular-nums">
                {cal} <span className="text-xs font-medium text-[#8a8178]">kcal</span>
              </span>
            </div>

            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-white/[0.06]">
              <div className="bg-[#10B981] h-full" style={{ width: `${proPct}%` }} />
              <div className="bg-[#F59E0B] h-full" style={{ width: `${carbPct}%` }} />
              <div className="bg-[#F43F5E] h-full" style={{ width: `${fatPct}%` }} />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#151311] p-2.5 border border-white/[0.06]">
                <div className="text-xs text-[#34D399] font-semibold ">Protein ({proPct}%)</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">{pro}g</div>
              </div>
              <div className="rounded-xl bg-[#151311] p-2.5 border border-white/[0.06]">
                <div className="text-xs text-[#FBBF24] font-semibold ">Carbs ({carbPct}%)</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">{carb}g</div>
              </div>
              <div className="rounded-xl bg-[#151311] p-2.5 border border-white/[0.06]">
                <div className="text-xs text-[#FB7185] font-semibold ">Fat ({fatPct}%)</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">{fat}g</div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center pt-1">
              <div className="rounded-lg bg-[#151311]/70 px-2 py-2 border border-white/[0.05]">
                <div className="text-xs text-[#8a8178]">Fiber</div>
                <div className="font-mono text-xs font-semibold text-[#22D3EE] tabular-nums">{fib}g</div>
              </div>
              <div className="rounded-lg bg-[#151311]/70 px-2 py-2 border border-white/[0.05]">
                <div className="text-xs text-[#8a8178]">Sugar</div>
                <div className="font-mono text-xs font-semibold text-[#FBBF24] tabular-nums">{sug}g</div>
              </div>
              <div className="rounded-lg bg-[#151311]/70 px-2 py-2 border border-white/[0.05]">
                <div className="text-xs text-[#8a8178]">Sodium</div>
                <div className="font-mono text-xs font-semibold text-[#d8d0c8] tabular-nums">{sod}mg</div>
              </div>
            </div>
          </div>

          {/* Expandable Ingredients */}
          {food.ingredients_text && (
            <div className="rounded-2xl bg-[#0d0c0a] border border-white/[0.08] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowIngredients((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-[#d8d0c8] hover:bg-white/[0.03] cursor-pointer"
              >
                <span>Ingredients</span>
                {showIngredients ? (
                  <ChevronDown className="w-4 h-4 text-[#8a8178]" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-[#8a8178]" />
                )}
              </button>
              {showIngredients && (
                <div className="px-4 pb-3.5 text-xs text-[#a39a91] leading-relaxed">
                  {food.ingredients_text}
                </div>
              )}
            </div>
          )}

          <Button className="w-full" size="lg" disabled={logging} onClick={() => void handleAction()}>
            <Plus className="w-4 h-4" />
            {mode === "pick"
              ? "Add to Recipe"
              : logging
              ? "Logging..."
              : `Log to ${slot.charAt(0).toUpperCase() + slot.slice(1)}`}
          </Button>
        </div>
      )}
    </Modal>
  );
}
