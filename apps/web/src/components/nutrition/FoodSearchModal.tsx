import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Plus, ScanBarcode, Search, Sparkles, Star, Trash2, Utensils } from "lucide-react";
import type { MealSlot } from "@anvil/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../../lib/api";
import { maybeAutoWriteNutrition } from "../../lib/health-connect";
import type { FoodItem, Recipe } from "../../lib/types";
import { Badge, Button, Input, Label, Modal, SelectNative, cn, useToast } from "../ui/primitives";
import { FoodDetailModal } from "./FoodDetailModal";
import { MealSlotChips } from "./MealSlotChips";

export function FoodSearchModal({
  open,
  onOpenChange,
  mealSlot: initialSlot,
  loggedDate,
  onLogged,
  onOpenFoodDetail,
  onOpenAi,
  onOpenBarcode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mealSlot: MealSlot;
  loggedDate: string;
  onLogged: () => void;
  onOpenFoodDetail?: (food: FoodItem) => void;
  onOpenAi?: (slot: MealSlot) => void;
  onOpenBarcode?: (slot: MealSlot) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialSlot);
  useEffect(() => {
    if (open) setMealSlot(initialSlot);
  }, [open, initialSlot]);

  const [tab, setTab] = useState<"search" | "recipes" | "quick" | "custom">("search");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [source, setSource] = useState<"all" | "custom" | "community" | "openfoodfacts" | "usda" | "bls" | "fatsecret" | "swissfood">("all");
  const [favOnly, setFavOnly] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [qty, setQty] = useState("1");
  const [measureMode, setMeasureMode] = useState<"servings" | "grams">("servings");
  const [gramsVal, setGramsVal] = useState("100");

  // Quick add state
  const [qaName, setQaName] = useState("");
  const [qaCal, setQaCal] = useState("");
  const [qaPro, setQaPro] = useState("");
  const [qaCarb, setQaCarb] = useState("");
  const [qaFat, setQaFat] = useState("");

  // Custom food state
  const [cfName, setCfName] = useState("");
  const [cfBrand, setCfBrand] = useState("");
  const [cfSize, setCfSize] = useState("100");
  const [cfUnit, setCfUnit] = useState("g");
  const [cfCal, setCfCal] = useState("0");
  const [cfPro, setCfPro] = useState("0");
  const [cfCarb, setCfCarb] = useState("0");
  const [cfFat, setCfFat] = useState("0");
  const [cfFiber, setCfFiber] = useState("0");
  const [cfSugar, setCfSugar] = useState("0");
  const [cfSodium, setCfSodium] = useState("0");
  const [cfImageUrl, setCfImageUrl] = useState("");
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});
  const [localDetailFood, setLocalDetailFood] = useState<FoodItem | null>(null);

  const openFoodDetail = (food: FoodItem) => {
    if (onOpenFoodDetail) {
      onOpenFoodDetail(food);
    } else {
      setLocalDetailFood(food);
    }
  };

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (open) {
      setSelectedFood(null);
      setQty("1");
      setMeasureMode("servings");
    }
  }, [open]);

  const { data: foodsData, isFetching } = useQuery({
    queryKey: ["foods-search", debouncedQuery, source],
    queryFn: () => {
      const remote = debouncedQuery.length >= 2 && source !== "custom";
      return apiGet<{ foods: FoodItem[] }>(
        `/api/v1/foods/search?q=${encodeURIComponent(debouncedQuery)}&source=${source}&remote=${remote}`
      );
    },
    enabled: open && tab === "search",
  });

  const { data: recipesData } = useQuery({
    queryKey: ["recipes"],
    queryFn: () => apiGet<{ recipes: Recipe[] }>("/api/v1/recipes"),
    enabled: open && tab === "recipes",
  });

  const logFoodMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => apiPost("/api/v1/nutrition/logs", payload),
    onSuccess: (_, payload) => {
      const name = String(payload.name ?? "Meal");
      const slot = String(payload.meal_slot ?? mealSlot);
      void maybeAutoWriteNutrition({
        name,
        mealSlot: slot,
        calories: Number(payload.calories_kcal ?? 0),
        protein: Number(payload.protein_g ?? 0),
        carbs: Number(payload.carbs_g ?? 0),
        fat: Number(payload.fat_g ?? 0),
        fiber: Number(payload.fiber_g ?? 0),
        sugar: Number(payload.sugar_g ?? 0),
        sodiumMg: Number(payload.sodium_mg ?? 0),
      });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Logged to ${mealSlot}`, "success");
      setSelectedFood(null);
      onLogged();
      onOpenChange(false);
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const createCustomFoodMutation = useMutation({
    mutationFn: () =>
      apiPost<{ food: FoodItem }>("/api/v1/foods", {
        name: cfName.trim(),
        brand: cfBrand.trim() || null,
        serving_size: Number(cfSize) || 100,
        serving_unit: cfUnit.trim() || "g",
        calories_kcal: Number(cfCal) || 0,
        protein_g: Number(cfPro) || 0,
        carbs_g: Number(cfCarb) || 0,
        fat_g: Number(cfFat) || 0,
        fiber_g: Number(cfFiber) || 0,
        sugar_g: Number(cfSugar) || 0,
        sodium_mg: Number(cfSodium) || 0,
        image_url: cfImageUrl.trim() || null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["foods-search"] });
      toast(`Created "${res.food.name}"`, "success");
      setSelectedFood(res.food);
      setQty("1");
      setGramsVal(String(res.food.serving_size));
      setMeasureMode("servings");
      setTab("search");
      setCfName("");
      setCfBrand("");
      setCfImageUrl("");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const supportsGrams =
    selectedFood && (selectedFood.serving_unit.toLowerCase() === "g" || selectedFood.serving_unit.toLowerCase() === "ml");
  const mult =
    selectedFood && supportsGrams && measureMode === "grams"
      ? Math.max(0.01, (parseFloat(gramsVal) || 0) / Math.max(1, selectedFood.serving_size))
      : Math.max(0.05, parseFloat(qty) || 1);

  const displayedFoods = favOnly
    ? (foodsData?.foods ?? []).filter((f) => f.is_favorite)
    : foodsData?.foods ?? [];

  const quickLogFood = (f: FoodItem) => {
    logFoodMutation.mutate({
      logged_date: loggedDate,
      meal_slot: mealSlot,
      entry_type: "food",
      food_id: f.id,
      name: f.name,
      brand: f.brand,
      quantity: 1,
      serving_size: f.serving_size,
      serving_unit: f.serving_unit,
      calories_kcal: Math.round(f.calories_kcal * 100) / 100,
      protein_g: Math.round(f.protein_g * 100) / 100,
      carbs_g: Math.round(f.carbs_g * 100) / 100,
      fat_g: Math.round(f.fat_g * 100) / 100,
      fiber_g: Math.round(f.fiber_g * 100) / 100,
      sugar_g: Math.round(f.sugar_g * 100) / 100,
      sodium_mg: Math.round(f.sodium_mg * 100) / 100,
    });
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Add to ${mealSlot.charAt(0).toUpperCase() + mealSlot.slice(1)}`}
      maxWidth="max-w-xl"
      fullScreenMobile
    >
      <div className="space-y-4 font-nutrition">
        <MealSlotChips value={mealSlot} onChange={setMealSlot} />
        {(onOpenAi || onOpenBarcode) && (
          <div className="grid grid-cols-2 gap-2">
            {onOpenAi && (
              <button
                type="button"
                onClick={() => onOpenAi(mealSlot)}
                className="h-11 rounded-xl bg-[#151311] border border-white/[0.08] hover:border-white/[0.16] text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer press"
              >
                <Sparkles className="w-4 h-4 text-accent-soft" /> Describe or photo (AI)
              </button>
            )}
            {onOpenBarcode && (
              <button
                type="button"
                onClick={() => onOpenBarcode(mealSlot)}
                className="h-11 rounded-xl bg-[#151311] border border-white/[0.08] hover:border-white/[0.16] text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer press"
              >
                <ScanBarcode className="w-4 h-4 text-[#22D3EE]" /> Scan barcode
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#0d0c0a] p-1 border border-white/[0.06]">
          {[
            { id: "search", label: "Search" },
            { id: "recipes", label: "Recipes" },
            { id: "quick", label: "Quick Add" },
            { id: "custom", label: "New Food" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as typeof tab);
                setSelectedFood(null);
              }}
              className={cn(
                "py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors",
                tab === t.id ? "bg-[#2563EB] text-white" : "text-[#a39a91] hover:text-white"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {selectedFood ? (
          <div className="rounded-xl bg-[#0d0c0a] border border-accent/30 p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-[#151311] border border-white/[0.08] overflow-hidden flex items-center justify-center shrink-0">
                  {selectedFood.image_url && !failedImgs[selectedFood.id] ? (
                    <img
                      src={selectedFood.image_url}
                      alt={selectedFood.name}
                      onError={() =>
                        setFailedImgs((p) => ({ ...p, [selectedFood.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Utensils className="w-5 h-5 text-[#8a8178]" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">{selectedFood.name}</h3>
                  <p className="text-xs text-[#a39a91] truncate">
                    {selectedFood.brand ?? selectedFood.source} · {selectedFood.serving_size}
                    {selectedFood.serving_unit} per serving
                  </p>
                  <button
                    type="button"
                    onClick={() => openFoodDetail(selectedFood)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent-soft hover:underline mt-0.5 cursor-pointer"
                  >
                    <Info className="w-3 h-3" /> View Food Page
                  </button>
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelectedFood(null)}>
                Change
              </Button>
            </div>

            {supportsGrams && (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#151311] p-1 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setMeasureMode("servings")}
                  className={cn(
                    "py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors",
                    measureMode === "servings" ? "bg-[#2563EB] text-white" : "text-[#a39a91] hover:text-white"
                  )}
                >
                  Servings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMeasureMode("grams");
                    setGramsVal(String(Math.round(selectedFood.serving_size * (parseFloat(qty) || 1))));
                  }}
                  className={cn(
                    "py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors",
                    measureMode === "grams" ? "bg-[#2563EB] text-white" : "text-[#a39a91] hover:text-white"
                  )}
                >
                  Exact {selectedFood.serving_unit}
                </button>
              </div>
            )}

            {supportsGrams && measureMode === "grams" ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Amount ({selectedFood.serving_unit})</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="1"
                    min="1"
                    value={gramsVal}
                    onChange={(e) => setGramsVal(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <div className="grid grid-cols-4 gap-1 w-full">
                    {["50", "100", "150", "200"].map((preset) => (
                      <Button
                        key={preset}
                        size="sm"
                        variant={gramsVal === preset ? "primary" : "secondary"}
                        onClick={() => setGramsVal(preset)}
                        className="px-1 text-xs"
                      >
                        {preset}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Servings</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.1"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <div className="grid grid-cols-4 gap-1 w-full">
                    {["0.5", "1", "1.5", "2"].map((preset) => (
                      <Button
                        key={preset}
                        size="sm"
                        variant={qty === preset ? "primary" : "secondary"}
                        onClick={() => setQty(preset)}
                      >
                        {preset}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { label: "Calories", val: Math.round(selectedFood.calories_kcal * mult), unit: "" },
                { label: "Protein", val: (selectedFood.protein_g * mult).toFixed(1), unit: "g", color: "text-[#34D399]" },
                { label: "Carbs", val: (selectedFood.carbs_g * mult).toFixed(1), unit: "g", color: "text-[#FBBF24]" },
                { label: "Fat", val: (selectedFood.fat_g * mult).toFixed(1), unit: "g", color: "text-[#FB7185]" },
              ].map((m) => (
                <div key={m.label} className="rounded-lg bg-[#151311] p-2.5 border border-white/[0.06]">
                  <div className="text-xs text-[#8a8178] ">{m.label}</div>
                  <div className={cn("font-mono text-sm font-bold tabular-nums mt-0.5", m.color ?? "text-white")}>
                    {m.val}
                    {m.unit}
                  </div>
                </div>
              ))}
            </div>

            <Button
              className="w-full"
              disabled={logFoodMutation.isPending}
              onClick={() =>
                logFoodMutation.mutate({
                  logged_date: loggedDate,
                  meal_slot: mealSlot,
                  entry_type: "food",
                  food_id: selectedFood.id,
                  name: selectedFood.name,
                  brand: selectedFood.brand,
                  quantity: Math.round(mult * 1000) / 1000,
                  serving_size: selectedFood.serving_size,
                  serving_unit: selectedFood.serving_unit,
                  calories_kcal: Math.round(selectedFood.calories_kcal * mult * 100) / 100,
                  protein_g: Math.round(selectedFood.protein_g * mult * 100) / 100,
                  carbs_g: Math.round(selectedFood.carbs_g * mult * 100) / 100,
                  fat_g: Math.round(selectedFood.fat_g * mult * 100) / 100,
                  fiber_g: Math.round(selectedFood.fiber_g * mult * 100) / 100,
                  sugar_g: Math.round(selectedFood.sugar_g * mult * 100) / 100,
                  sodium_mg: Math.round(selectedFood.sodium_mg * mult * 100) / 100,
                })
              }
            >
              <Plus className="w-4 h-4" /> Log Food
            </Button>
          </div>
        ) : tab === "search" ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#8a8178] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  autoFocus
                  placeholder="Search foods, OpenFoodFacts & USDA..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Button
                type="button"
                size="icon"
                variant={favOnly ? "secondary" : "outline"}
                title="Favorites only"
                onClick={() => setFavOnly((v) => !v)}
                className={cn("h-10 w-10 shrink-0", favOnly && "border-[#FBBF24]/50 text-[#FBBF24]")}
              >
                <Star className={cn("w-4 h-4", favOnly && "fill-[#FBBF24] text-[#FBBF24]")} />
              </Button>
              <SelectNative
                value={source}
                onChange={(e) => setSource(e.target.value as typeof source)}
                className="w-24 sm:w-28"
              >
                <option value="all">All</option>
                <option value="custom">Mine</option>
                <option value="community">Community</option>
                <option value="openfoodfacts">OFF</option>
                <option value="usda">USDA</option>
                <option value="bls">BLS</option>
                <option value="swissfood">Swiss</option>
                <option value="fatsecret">FatSecret</option>
              </SelectNative>
            </div>

            <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-white/[0.06] bg-[#0d0c0a] divide-y divide-white/[0.06]">
              {isFetching && displayedFoods.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#a39a91]">Searching databases...</div>
              ) : displayedFoods.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#a39a91]">
                  {favOnly
                    ? "No favorite foods match your search."
                    : "No foods found. Try searching another term or create a custom food."}
                </div>
              ) : (
                displayedFoods.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-[#1d1a18] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFood(f);
                        setQty("1");
                        setGramsVal(String(f.serving_size));
                        setMeasureMode("servings");
                      }}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-lg bg-[#151311] border border-white/[0.06] overflow-hidden flex items-center justify-center shrink-0">
                        {f.image_url && !failedImgs[f.id] ? (
                          <img
                            src={f.image_url}
                            alt=""
                            loading="lazy"
                            onError={() =>
                              setFailedImgs((p) => ({ ...p, [f.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Utensils className="w-4 h-4 text-[#4B5563]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-white">{f.name}</span>
                          <Badge
                            tone={
                              f.source === "openfoodfacts"
                                ? "cyan"
                                : f.source === "usda"
                                ? "blue"
                                : "neutral"
                            }
                          >
                            {f.source === "openfoodfacts" ? "OFF" : f.source === "usda" ? "USDA" : f.source === "bls" ? "BLS" : f.source === "swissfood" ? "Swiss" : f.source === "fatsecret" ? "FatSecret" : f.source === "community" ? "Community" : "Mine"}
                          </Badge>
                        </div>
                        <div className="text-xs text-[#a39a91] font-mono tabular-nums mt-0.5 truncate">
                          {Math.round(f.calories_kcal)} kcal · P {Math.round(f.protein_g)}g · C{" "}
                          {Math.round(f.carbs_g)}g · F {Math.round(f.fat_g)}g ({f.serving_size}
                          {f.serving_unit})
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openFoodDetail(f)}
                        className="p-1.5 text-[#8a8178] hover:text-accent-soft cursor-pointer"
                        title="View food details"
                      >
                        <Info className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiPut(`/api/v1/foods/${f.id}`, { is_favorite: !f.is_favorite });
                            queryClient.invalidateQueries({ queryKey: ["foods-search"] });
                          } catch (err) {
                            toast(err instanceof Error ? err.message : "Failed to update favorite", "error");
                          }
                        }}
                        className="p-1.5 text-[#8a8178] hover:text-[#FBBF24] cursor-pointer"
                        title="Toggle favorite"
                      >
                        <Star
                          className={cn("w-4 h-4", f.is_favorite && "fill-[#FBBF24] text-[#FBBF24]")}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => quickLogFood(f)}
                        disabled={logFoodMutation.isPending}
                        title={`Quick log 1 serving to ${mealSlot}`}
                        className="h-8 w-8 rounded-lg bg-[#2563EB]/15 text-accent-soft hover:bg-[#2563EB] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : tab === "recipes" ? (
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {(recipesData?.recipes ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8a8178]">
                No custom recipes yet. Create one from the Nutrition page!
              </div>
            ) : (
              (recipesData?.recipes ?? []).map((r) => (
                <div
                  key={r.id}
                  className="w-full flex items-center justify-between gap-2 rounded-xl bg-[#0d0c0a] border border-white/[0.06] px-4 py-3 hover:bg-[#1d1a18]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      logFoodMutation.mutate({
                        logged_date: loggedDate,
                        meal_slot: mealSlot,
                        entry_type: "recipe",
                        recipe_id: r.id,
                        name: r.name,
                        quantity: 1,
                        serving_size: 1,
                        serving_unit: "serving",
                        calories_kcal: r.calories_per_serving,
                        protein_g: r.protein_per_serving,
                        carbs_g: r.carbs_per_serving,
                        fat_g: r.fat_per_serving,
                        fiber_g: r.fiber_per_serving,
                        sugar_g: r.sugar_per_serving,
                        sodium_mg: r.sodium_per_serving,
                      })
                    }
                    className="flex-1 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">{r.name}</div>
                      <div className="text-xs text-[#a39a91] font-mono tabular-nums">
                        {Math.round(r.calories_per_serving)} kcal · P {Math.round(r.protein_per_serving)}g · C{" "}
                        {Math.round(r.carbs_per_serving)}g · F {Math.round(r.fat_per_serving)}g / serving
                      </div>
                    </div>
                    <Badge tone="emerald">Log 1</Badge>
                  </button>
                  <button
                    type="button"
                    title="Delete recipe"
                    onClick={async () => {
                      try {
                        await apiDelete(`/api/v1/recipes/${r.id}`);
                        queryClient.invalidateQueries({ queryKey: ["recipes"] });
                        toast(`Deleted recipe "${r.name}"`, "info");
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Failed to delete recipe", "error");
                      }
                    }}
                    className="p-1.5 text-[#8a8178] hover:text-[#FB7185] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        ) : tab === "quick" ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              logFoodMutation.mutate({
                logged_date: loggedDate,
                meal_slot: mealSlot,
                entry_type: "quick_add",
                name: qaName.trim() || "Quick Add",
                quantity: 1,
                serving_size: 1,
                serving_unit: "serving",
                calories_kcal: Number(qaCal) || 0,
                protein_g: Number(qaPro) || 0,
                carbs_g: Number(qaCarb) || 0,
                fat_g: Number(qaFat) || 0,
              });
            }}
          >
            <div>
              <Label>Name</Label>
              <Input value={qaName} onChange={(e) => setQaName(e.target.value)} placeholder="e.g. Restaurant Lunch" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Calories (kcal)*</Label>
                <Input type="number" required value={qaCal} onChange={(e) => setQaCal(e.target.value)} placeholder="500" />
              </div>
              <div>
                <Label>Protein (g)</Label>
                <Input type="number" step="any" value={qaPro} onChange={(e) => setQaPro(e.target.value)} placeholder="0" />
              </div>
              <div>
                <Label>Carbs (g)</Label>
                <Input type="number" step="any" value={qaCarb} onChange={(e) => setQaCarb(e.target.value)} placeholder="0" />
              </div>
              <div>
                <Label>Fat (g)</Label>
                <Input type="number" step="any" value={qaFat} onChange={(e) => setQaFat(e.target.value)} placeholder="0" />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={logFoodMutation.isPending}>
              Quick Add to {mealSlot}
            </Button>
          </form>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!cfName.trim()) return;
              createCustomFoodMutation.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Food Name*</Label>
                <Input required value={cfName} onChange={(e) => setCfName(e.target.value)} placeholder="e.g. Skyr Yogurt" />
              </div>
              <div>
                <Label>Brand</Label>
                <Input value={cfBrand} onChange={(e) => setCfBrand(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>Serving Size</Label>
                <Input type="number" step="any" value={cfSize} onChange={(e) => setCfSize(e.target.value)} />
              </div>
              <div>
                <Label>Unit</Label>
                <Input value={cfUnit} onChange={(e) => setCfUnit(e.target.value)} />
              </div>
              <div>
                <Label>Calories*</Label>
                <Input type="number" step="any" required value={cfCal} onChange={(e) => setCfCal(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div><Label>Protein (g)</Label><Input type="number" step="any" value={cfPro} onChange={(e) => setCfPro(e.target.value)} /></div>
              <div><Label>Carbs (g)</Label><Input type="number" step="any" value={cfCarb} onChange={(e) => setCfCarb(e.target.value)} /></div>
              <div><Label>Fat (g)</Label><Input type="number" step="any" value={cfFat} onChange={(e) => setCfFat(e.target.value)} /></div>
              <div><Label>Fiber (g)</Label><Input type="number" step="any" value={cfFiber} onChange={(e) => setCfFiber(e.target.value)} /></div>
              <div><Label>Sugar (g)</Label><Input type="number" step="any" value={cfSugar} onChange={(e) => setCfSugar(e.target.value)} /></div>
              <div><Label>Sodium (mg)</Label><Input type="number" step="any" value={cfSodium} onChange={(e) => setCfSodium(e.target.value)} /></div>
            </div>
            <div>
              <Label>Image URL (optional)</Label>
              <Input
                type="url"
                value={cfImageUrl}
                onChange={(e) => setCfImageUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <Button type="submit" className="w-full" disabled={createCustomFoodMutation.isPending}>
              Create Custom Food
            </Button>
          </form>
        )}
      </div>

      {!onOpenFoodDetail && (
        <FoodDetailModal
          foodId={localDetailFood?.id ?? null}
          initialFood={localDetailFood}
          mealSlot={mealSlot}
          loggedDate={loggedDate}
          onClose={() => setLocalDetailFood(null)}
        />
      )}
    </Modal>
  );
}
