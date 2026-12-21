import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ScanBarcode, Search, Trash2, Utensils } from "lucide-react";
import { apiGet, apiPost } from "../../lib/api";
import type { FoodItem } from "../../lib/types";
import { Button, Input, Label, Modal, Textarea, useToast } from "../ui/primitives";
import { BarcodeScannerModal } from "./BarcodeScannerModal";
import { FoodDetailModal } from "./FoodDetailModal";

interface IngredientRow {
  food: FoodItem;
  servings_count: number;
}

export function RecipeBuilderModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [servings, setServings] = useState("2");
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [detailFood, setDetailFood] = useState<FoodItem | null>(null);

  const { data: foodsData } = useQuery({
    queryKey: ["foods-recipe-search", search],
    queryFn: () => {
      const q = search.trim();
      return apiGet<{ foods: FoodItem[] }>(
        `/api/v1/foods/search?q=${encodeURIComponent(q)}&remote=${q.length >= 2}`
      );
    },
    enabled: open,
  });

  const div = Math.max(0.1, parseFloat(servings) || 1);
  const totals = ingredients.reduce(
    (acc, i) => ({
      cal: acc.cal + i.food.calories_kcal * i.servings_count,
      pro: acc.pro + i.food.protein_g * i.servings_count,
      carb: acc.carb + i.food.carbs_g * i.servings_count,
      fat: acc.fat + i.food.fat_g * i.servings_count,
    }),
    { cal: 0, pro: 0, carb: 0, fat: 0 }
  );

  const addIngredient = (food: FoodItem, servingsCount = 1) => {
    setIngredients((prev) => {
      const idx = prev.findIndex((row) => row.food.id === food.id);
      if (idx >= 0) {
        return prev.map((row, i) =>
          i === idx ? { ...row, servings_count: Math.round((row.servings_count + servingsCount) * 100) / 100 } : row
        );
      }
      return [...prev, { food, servings_count: servingsCount }];
    });
  };

  const handleSave = async () => {
    if (!name.trim() || ingredients.length === 0) {
      toast("Enter a recipe name and add at least one ingredient.", "error");
      return;
    }
    setSaving(true);
    try {
      await apiPost("/api/v1/recipes", {
        name: name.trim(),
        description: description.trim() || null,
        servings: div,
        ingredients: ingredients.map((i, idx) => ({
          food_id: i.food.id,
          servings_count: i.servings_count,
          sort_order: idx,
        })),
      });
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      toast(`Saved recipe "${name.trim()}"`, "success");
      setName("");
      setDescription("");
      setServings("2");
      setIngredients([]);
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save recipe", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title="Create Custom Recipe"
        description="Search or barcode-scan ingredients to auto-calculate exact per-serving macros."
        maxWidth="max-w-xl"
        fullScreenMobile
      >
        <div className="space-y-4 font-nutrition">
          <div className="grid sm:grid-cols-[1fr_110px] gap-3">
            <div>
              <Label>Recipe Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Post-Workout Chicken Bowl"
              />
            </div>
            <div>
              <Label>Servings</Label>
              <Input
                type="number"
                step="0.5"
                min="0.5"
                value={servings}
                onChange={(e) => setServings(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <Label>Notes (optional)</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Meal prep instructions..."
            />
          </div>

          {/* Live Per-Serving Summary */}
          <div className="grid grid-cols-4 gap-2 text-center rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3">
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Per Serving</div>
              <div className="font-mono text-sm font-bold text-white tabular-nums">
                {Math.round(totals.cal / div)} kcal
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Protein</div>
              <div className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                {(totals.pro / div).toFixed(1)}g
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Carbs</div>
              <div className="font-mono text-sm font-bold text-[#FBBF24] tabular-nums">
                {(totals.carb / div).toFixed(1)}g
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Fat</div>
              <div className="font-mono text-sm font-bold text-[#FB7185] tabular-nums">
                {(totals.fat / div).toFixed(1)}g
              </div>
            </div>
          </div>

          {/* Added Ingredients */}
          <div className="space-y-2">
            <Label>Ingredients ({ingredients.length})</Label>
            {ingredients.map((item, idx) => (
              <div
                key={`${item.food.id}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0E14] border border-white/[0.06] px-2.5 py-2"
              >
                <button
                  type="button"
                  onClick={() => setDetailFood(item.food)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                >
                  {item.food.image_url ? (
                    <img
                      src={item.food.image_url}
                      alt={item.food.name}
                      className="w-8 h-8 rounded-md bg-white object-contain p-0.5 shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-md bg-[#1A2230] flex items-center justify-center text-[#60A5FA] shrink-0">
                      <Utensils className="w-3.5 h-3.5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-white group-hover:text-[#60A5FA]">
                      {item.food.name}
                    </div>
                    <div className="text-[10px] text-[#6B7280]">
                      {item.food.serving_size}
                      {item.food.serving_unit} / serving
                    </div>
                  </div>
                </button>
                <Input
                  type="number"
                  step="0.25"
                  min="0.1"
                  value={item.servings_count}
                  onChange={(e) => {
                    const val = Math.max(0.1, parseFloat(e.target.value) || 0.1);
                    setIngredients((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, servings_count: val } : row))
                    );
                  }}
                  className="w-18 h-8 text-center font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-[#6B7280] hover:text-[#FB7185] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Search + Scan Barcode Picker */}
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Search local, OpenFoodFacts & USDA..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-9 shrink-0"
                onClick={() => setScannerOpen(true)}
              >
                <ScanBarcode className="w-4 h-4 text-[#22D3EE]" /> Scan
              </Button>
            </div>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-white/[0.06] bg-[#0B0E14] divide-y divide-white/[0.05]">
              {(foodsData?.foods ?? []).slice(0, 15).map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#1A2230]"
                >
                  <button
                    type="button"
                    onClick={() => setDetailFood(f)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {f.image_url ? (
                      <img
                        src={f.image_url}
                        alt={f.name}
                        className="w-7 h-7 rounded bg-white object-contain p-0.5 shrink-0"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded bg-[#1A2230] flex items-center justify-center text-[#6B7280] shrink-0">
                        <Utensils className="w-3 h-3" />
                      </div>
                    )}
                    <span className="truncate text-[#E5E7EB]">{f.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addIngredient(f, 1)}
                    className="flex items-center gap-1 text-[#60A5FA] hover:text-white shrink-0 cursor-pointer px-2 py-1 rounded bg-[#1780EA]/10"
                  >
                    <Plus className="w-3 h-3" /> {Math.round(f.calories_kcal)}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : "Save Recipe"}
            </Button>
          </div>
        </div>
      </Modal>

      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        mode="pick"
        pickButtonLabel="Add to Recipe"
        onPickFood={(food, servs) => addIngredient(food, servs)}
        onOpenFoodDetail={(food) => setDetailFood(food)}
      />

      <FoodDetailModal
        foodId={detailFood?.id ?? null}
        initialFood={detailFood}
        mode="pick"
        onPickFood={(food, servs) => addIngredient(food, servs)}
        onClose={() => setDetailFood(null)}
      />
    </>
  );
}
