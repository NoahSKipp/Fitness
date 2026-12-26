import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  SlidersHorizontal,
  ChevronRight,
  Copy,
  Droplets,
  Edit2,
  Plus,
  Scale,
  Camera,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import {
  MEAL_SLOTS,
  addDaysIsoDate,
  cmToIn,
  formatWeight,
  inToCm,
  mlToOz,
  ozToMl,
  toKg,
  type MealSlot,
} from "@anvil/shared";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../lib/api";
import { maybeAutoWriteHydration, maybeAutoWriteWeight } from "../lib/health-connect";
import type { BodyMetric, DayNutrition, FoodItem, NutritionLogEntry } from "../lib/types";
import { useToday } from "../lib/local-day";
import { useAuthStore } from "../stores/auth-store";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  PageHeader,
  SelectNative,
  Toggle,
  cn,
  useToast,
} from "../components/ui/primitives";
import { arrayMove } from "@dnd-kit/sortable";
import { HoldToSort, HoldToSortItem } from "../components/layout/HoldToSort";
import { CalorieDisplayPicker } from "../components/nutrition/CalorieDisplayPicker";
import { setAppearance } from "../lib/appearance";
import { MacroRings } from "../components/nutrition/MacroRings";
import { ProgressPhotosModal } from "../components/nutrition/ProgressPhotosModal";
import { FoodSearchModal } from "../components/nutrition/FoodSearchModal";
import { BarcodeScannerModal } from "../components/nutrition/BarcodeScannerModal";
import { RecipeBuilderModal } from "../components/nutrition/RecipeBuilderModal";
import { AiMealParserModal } from "../components/nutrition/AiMealParserModal";
import { FoodDetailModal } from "../components/nutrition/FoodDetailModal";
import { NutritionTargetCalculatorModal } from "../components/nutrition/NutritionTargetCalculatorModal";

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

type NutritionSectionId = "rings" | "water" | "body" | "meals";
interface NutritionSection {
  id: NutritionSectionId;
  visible: boolean;
}
const NUTRITION_LAYOUT_KEY = "anvil_nutrition_layout_v1";
const NUTRITION_SECTION_LABELS: Record<NutritionSectionId, string> = {
  rings: "Calories & macros",
  water: "Water",
  body: "Body weight & measurements",
  meals: "Meals",
};
const DEFAULT_NUTRITION_LAYOUT: NutritionSection[] = [
  { id: "rings", visible: true },
  { id: "water", visible: true },
  { id: "body", visible: true },
  { id: "meals", visible: true },
];

function loadNutritionLayout(): NutritionSection[] {
  try {
    const raw = JSON.parse(localStorage.getItem(NUTRITION_LAYOUT_KEY) ?? "null") as NutritionSection[] | null;
    if (!Array.isArray(raw)) return DEFAULT_NUTRITION_LAYOUT;
    const known = raw.filter((r) => r && r.id in NUTRITION_SECTION_LABELS);
    const missing = DEFAULT_NUTRITION_LAYOUT.filter((d) => !known.some((k) => k.id === d.id));
    return [...known.map((k) => ({ id: k.id, visible: Boolean(k.visible) })), ...missing];
  } catch {
    return DEFAULT_NUTRITION_LAYOUT;
  }
}

export function NutritionPage({
  onOpenSettings,
  openRecipesSignal = 0,
  customizeSignal = 0,
  onSignalConsumed,
}: {
  onOpenSettings: () => void;
  openRecipesSignal?: number;
  customizeSignal?: number;
  /** Clears the signal, so coming back to this tab does not open the same window again. */
  onSignalConsumed?: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const weightUnit = user?.weight_unit ?? "kg";
  const waterUnit = user?.water_unit ?? "ml";
  const measUnit = user?.measurement_unit ?? "cm";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const today = useToday();
  const [date, setDate] = useState(today);
  // Left open over midnight or a flight: move on, unless another day was picked
  const lastToday = useRef(today);
  useEffect(() => {
    const before = lastToday.current;
    lastToday.current = today;
    setDate((d) => (d === before ? today : d));
  }, [today]);
  const [searchModal, setSearchModal] = useState<{ open: boolean; slot: MealSlot }>({
    open: false,
    slot: "breakfast",
  });
  const [barcodeModal, setBarcodeModal] = useState<{ open: boolean; slot: MealSlot }>({
    open: false,
    slot: "lunch",
  });
  const [aiModal, setAiModal] = useState<{ open: boolean; slot: MealSlot }>({
    open: false,
    slot: "lunch",
  });
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [metricModalOpen, setMetricModalOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  useEffect(() => {
    if (!openRecipesSignal) return;
    setRecipeModalOpen(true);
    onSignalConsumed?.();
  }, [openRecipesSignal, onSignalConsumed]);
  useEffect(() => {
    if (!customizeSignal) return;
    setCustomizeOpen(true);
    onSignalConsumed?.();
  }, [customizeSignal, onSignalConsumed]);
  const [layout, setLayoutState] = useState<NutritionSection[]>(loadNutritionLayout);
  const visibleSections = layout.filter((s) => s.visible);
  const setLayout = (next: NutritionSection[]) => {
    setLayoutState(next);
    try {
      localStorage.setItem(NUTRITION_LAYOUT_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable
    }
  };
  const [targetCalcOpen, setTargetCalcOpen] = useState(false);
  const [detailFood, setDetailFood] = useState<{ id: string; initial?: FoodItem | null; slot: MealSlot } | null>(null);
  const [editingEntry, setEditingEntry] = useState<NutritionLogEntry | null>(null);
  const [editingQty, setEditingQty] = useState("1");
  const [editingGrams, setEditingGrams] = useState("");
  const [editingByGrams, setEditingByGrams] = useState(false);
  const [editingDate, setEditingDate] = useState("");
  const [editingSlot, setEditingSlot] = useState<MealSlot>("lunch");
  const [copyingYesterday, setCopyingYesterday] = useState(false);
  const canGrams = Boolean(
    editingEntry && ["g", "ml"].includes(editingEntry.serving_unit.toLowerCase()) && editingEntry.serving_size > 0
  );

  // Body metric form state
  const [mWeight, setMWeight] = useState("");
  const [mFat, setMFat] = useState("");
  const [mWaist, setMWaist] = useState("");
  const [mChest, setMChest] = useState("");
  const [mHips, setMHips] = useState("");
  const [mBicepL, setMBicepL] = useState("");
  const [mBicepR, setMBicepR] = useState("");
  const [mThighL, setMThighL] = useState("");
  const [mThighR, setMThighR] = useState("");

  const { data: dayData } = useQuery({
    queryKey: ["nutrition", "day", date],
    queryFn: () =>
      apiGet<{ days: DayNutrition[] }>(`/api/v1/nutrition/logs?from=${date}&to=${date}`),
  });

  const { data: metricsData } = useQuery({
    queryKey: ["body-metrics"],
    queryFn: () => apiGet<{ metrics: BodyMetric[] }>("/api/v1/metrics/body?limit=10"),
  });

  const day = dayData?.days?.[0];
  const latestMetric = metricsData?.metrics?.[0];

  const logWaterMutation = useMutation({
    mutationFn: (amountMl: number) =>
      apiPost<{ log?: { id?: string } }>("/api/v1/nutrition/water", { logged_date: date, amount_ml: amountMl }),
    onSuccess: (res, amountMl) => {
      void maybeAutoWriteHydration(amountMl, res?.log?.id);
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast("Water logged", "success");
    },
  });

  const handleCopyYesterday = async () => {
    const yesterday = addDaysIsoDate(date, -1);
    setCopyingYesterday(true);
    try {
      const prev = await apiGet<{ days: DayNutrition[] }>(
        `/api/v1/nutrition/logs?from=${yesterday}&to=${yesterday}`
      );
      const yDay = prev.days?.[0];
      const allEntries = yDay ? MEAL_SLOTS.flatMap((slot) => yDay.meals?.[slot] ?? []) : [];
      if (allEntries.length === 0) {
        toast("No meals logged yesterday to copy", "info");
        return;
      }
      await apiPost("/api/v1/nutrition/logs", {
        entries: allEntries.map((e) => ({
          logged_date: date,
          meal_slot: e.meal_slot,
          entry_type: e.entry_type,
          food_id: e.food_id ?? null,
          recipe_id: e.recipe_id ?? null,
          name: e.name,
          brand: e.brand ?? null,
          quantity: e.quantity,
          serving_size: e.serving_size,
          serving_unit: e.serving_unit,
          calories_kcal: e.calories_kcal,
          protein_g: e.protein_g,
          carbs_g: e.carbs_g,
          fat_g: e.fat_g,
          fiber_g: e.fiber_g,
          sugar_g: e.sugar_g,
          sodium_mg: e.sodium_mg,
          notes: e.notes ?? null,
        })),
      });
      await queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Copied ${allEntries.length} item${allEntries.length === 1 ? "" : "s"} from yesterday`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to copy yesterday's meals", "error");
    } finally {
      setCopyingYesterday(false);
    }
  };

  const toggleDayTypeMutation = useMutation({
    mutationFn: (nextType: "training" | "rest") =>
      apiPut("/api/v1/nutrition/day-type", { date, day_type: nextType }),
    onSuccess: async (_, nextType) => {
      await queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        `Switched to ${nextType === "training" ? "Training" : "Rest"} Day targets`,
        "success"
      );
    },
    onError: (err: Error) => {
      toast(err.message || "Failed to switch day targets", "error");
    },
  });

  const toggleDayType = () => {
    if (!day || toggleDayTypeMutation.isPending) return;
    const nextType = day.day_type === "training" ? "rest" : "training";
    toggleDayTypeMutation.mutate(nextType);
  };

  const saveMetricMutation = useMutation({
    mutationFn: () => {
      const toCmVal = (s: string) =>
        s.trim() === "" ? null : measUnit === "in" ? inToCm(Number(s)) : Number(s);
      const weightKg = mWeight.trim() ? toKg(Number(mWeight), weightUnit) : null;
      return apiPost<{ metric?: { id?: string; weight_kg?: number | null } }>("/api/v1/metrics/body", {
        recorded_date: date,
        weight_kg: weightKg,
        body_fat_pct: mFat.trim() ? Number(mFat) : null,
        waist_cm: toCmVal(mWaist),
        chest_cm: toCmVal(mChest),
        hips_cm: toCmVal(mHips),
        bicep_left_cm: toCmVal(mBicepL),
        bicep_right_cm: toCmVal(mBicepR),
        thigh_left_cm: toCmVal(mThighL),
        thigh_right_cm: toCmVal(mThighR),
      });
    },
    onSuccess: (res) => {
      const w = res?.metric?.weight_kg ?? (mWeight.trim() ? toKg(Number(mWeight), weightUnit) : null);
      if (w && w > 0) void maybeAutoWriteWeight(w, res?.metric?.id);
      queryClient.invalidateQueries({ queryKey: ["body-metrics"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      toast("Body metrics saved!", "success");
      setMetricModalOpen(false);
      setMWeight("");
      setMFat("");
      setMWaist("");
      setMChest("");
      setMHips("");
      setMBicepL("");
      setMBicepR("");
      setMThighL("");
      setMThighR("");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const waterTarget = day?.target.water_ml ?? 3000;
  const waterConsumed = day?.totals.water_ml ?? 0;
  const waterPct = Math.min(100, (waterConsumed / Math.max(1, waterTarget)) * 100);
  const waterDisplay = (ml: number) =>
    waterUnit === "oz" ? `${mlToOz(ml)} oz` : `${ml} ml`;

  const SECTION_RINGS = day ? (
    <Card className="p-5">
      <MacroRings totals={day.totals} target={day.target} burnedKcal={day.burned_calories_kcal} />
    </Card>
  ) : null;

  const SECTION_WATER = (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Droplets className="w-4 h-4 text-water" />
              <span className="text-sm font-semibold text-ink">Water Intake</span>
            </div>
            <span className="font-mono text-xs tabular-nums">
              <span className="text-water font-semibold">{waterDisplay(waterConsumed)}</span>
              <span className="text-ink-faint"> / {waterDisplay(waterTarget)}</span>
            </span>
          </div>
          {/* 8-segment hydration cup indicator */}
          <div className="grid grid-cols-8 gap-1.5">
            {Array.from({ length: 8 }).map((_, idx) => {
              const segStart = (idx / 8) * 100;
              const segFill = Math.max(0, Math.min(100, ((waterPct - segStart) / 12.5) * 100));
              return (
                <div
                  key={idx}
                  className="h-3.5 rounded bg-ink/[0.06] overflow-hidden border border-ink/[0.05]"
                >
                  <div
                    className="h-full bg-gradient-to-t from-water to-water transition-all duration-300"
                    style={{ width: `${segFill}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {(waterUnit === "oz" ? [8, 16, 24] : [250, 500, 750]).map((amt) => (
              <Button
                key={amt}
                size="sm"
                variant="secondary"
                onClick={() => logWaterMutation.mutate(waterUnit === "oz" ? ozToMl(amt) : amt)}
              >
                +{amt}
                {waterUnit}
              </Button>
            ))}
            {(day?.water_logs.length ?? 0) > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  const last = day!.water_logs[day!.water_logs.length - 1];
                  await apiDelete(`/api/v1/nutrition/water/${last.id}`);
                  queryClient.invalidateQueries({ queryKey: ["nutrition"] });
                }}
              >
                Undo
              </Button>
            )}
          </div>
        </Card>

  );

  const SECTION_BODY = (
        <Card className="p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-success" />
              <span className="text-sm font-semibold text-ink">Body Weight & Measurements</span>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setPhotosOpen(true)}>
                <Camera className="w-3.5 h-3.5" /> Photos
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setMetricModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Log
              </Button>
            </div>
          </div>
          {latestMetric ? (
            <div className="flex items-baseline gap-4">
              <div>
                <div className="font-stat text-3xl font-semibold text-ink tabular-nums">
                  {latestMetric.weight_kg !== null
                    ? `${formatWeight(latestMetric.weight_kg, weightUnit)} ${weightUnit}`
                    : "—"}
                </div>
                <div className="text-xs text-ink-faint">
                  Last logged {latestMetric.recorded_date}
                </div>
              </div>
              {latestMetric.body_fat_pct !== null && (
                <Badge tone="emerald">{latestMetric.body_fat_pct}% BF</Badge>
              )}
              {latestMetric.waist_cm !== null && (
                <span className="text-xs font-mono text-ink-muted tabular-nums">
                  Waist: {measUnit === "in" ? cmToIn(latestMetric.waist_cm) : latestMetric.waist_cm}{" "}
                  {measUnit}
                </span>
              )}
            </div>
          ) : (
            <div className="text-xs text-ink-faint">
              No body metrics logged yet. Tap Log to record weight, body fat %, or circumferences.
            </div>
          )}
        </Card>
  );

  const SECTION_MEALS = (
      <div className="grid lg:grid-cols-2 gap-4">
        {MEAL_SLOTS.map((slot) => {
          const entries = day?.meals?.[slot] ?? [];
          const slotCal = Math.round(entries.reduce((s, e) => s + e.calories_kcal, 0));
          const slotPro = Math.round(entries.reduce((s, e) => s + e.protein_g, 0));
          const slotCarb = Math.round(entries.reduce((s, e) => s + e.carbs_g, 0));
          const slotFat = Math.round(entries.reduce((s, e) => s + e.fat_g, 0));

          return (
            <Card key={slot} className="overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-ink/[0.06] flex items-center justify-between gap-2 bg-raised/60">
                <div>
                  <h3 className="text-sm font-semibold text-ink">{SLOT_LABELS[slot]}</h3>
                  <div className="text-xs font-mono text-ink-muted tabular-nums">
                    {slotCal} kcal · P {slotPro}g · C {slotCarb}g · F {slotFat}g
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setSearchModal({ open: true, slot })}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </Button>
                </div>
              </div>

              <div className="divide-y divide-ink/[0.05] flex-1">
                {entries.length === 0 ? (
                  <div className="px-4 py-5 text-xs text-ink-faint text-center">
                    Nothing logged for {SLOT_LABELS[slot].toLowerCase()}.
                  </div>
                ) : (
                  entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-ink/[0.02]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {entry.food_id ? (
                            <button
                              type="button"
                              onClick={() =>
                                setDetailFood({ id: entry.food_id!, slot: entry.meal_slot })
                              }
                              className="truncate text-sm font-medium text-ink-soft hover:text-ink-soft hover:underline text-left cursor-pointer"
                            >
                              {entry.name}
                            </button>
                          ) : (
                            <span className="truncate text-sm font-medium text-ink-soft">
                              {entry.name}
                            </span>
                          )}
                          {entry.entry_type === "ai_parsed" && <Badge tone="blue">AI</Badge>}
                          {entry.entry_type === "recipe" && <Badge tone="emerald">Recipe</Badge>}
                        </div>
                        <div className="text-xs font-mono text-ink-faint tabular-nums">
                          <button
                            type="button"
                            title="Edit entry"
                            onClick={() => {
                              setEditingEntry(entry);
                              setEditingQty(String(entry.quantity));
                              setEditingGrams(String(Math.round(entry.quantity * entry.serving_size * 10) / 10));
                              setEditingByGrams(["g", "ml"].includes(entry.serving_unit.toLowerCase()) && entry.serving_size > 0);
                              setEditingSlot(entry.meal_slot);
                              setEditingDate(entry.logged_date);
                            }}
                            className="underline decoration-dotted hover:text-ink cursor-pointer"
                          >
                            {entry.quantity}×
                          </button>{" "}
                          {entry.serving_size}
                          {entry.serving_unit} · P {Math.round(entry.protein_g)}g · C{" "}
                          {Math.round(entry.carbs_g)}g · F {Math.round(entry.fat_g)}g
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                          {Math.round(entry.calories_kcal)}
                        </span>
                        <button
                          type="button"
                          title="Edit entry"
                          onClick={() => {
                            setEditingEntry(entry);
                            setEditingQty(String(entry.quantity));
                              setEditingGrams(String(Math.round(entry.quantity * entry.serving_size * 10) / 10));
                              setEditingByGrams(["g", "ml"].includes(entry.serving_unit.toLowerCase()) && entry.serving_size > 0);
                            setEditingSlot(entry.meal_slot);
                              setEditingDate(entry.logged_date);
                          }}
                          className="p-1 text-ink-faint hover:text-ink cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiDelete(`/api/v1/nutrition/logs/${entry.id}`);
                            queryClient.invalidateQueries({ queryKey: ["nutrition"] });
                          }}
                          className="p-1 text-ink-faint hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          );
        })}
      </div>
  );

  return (
    <div className="space-y-4 font-nutrition">
      <PageHeader
        title="Nutrition"
        hideOnMobile
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setCustomizeOpen(true)}
            aria-label="Customize page"
            title="Customize page"
            className="px-2.5"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Customize</span>
          </Button>
        }
      />

      {/* Date Bar + Training/Rest Target Switch */}
      <Card className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" onClick={() => setDate(addDaysIsoDate(date, -1))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="bg-transparent text-sm font-semibold text-ink font-mono cursor-pointer focus:outline-none"
          />
          <Button size="icon" variant="ghost" onClick={() => setDate(addDaysIsoDate(date, 1))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
          {date !== today && (
            <Button size="sm" variant="ghost" onClick={() => setDate(today)}>
              Today
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={copyingYesterday}
            onClick={handleCopyYesterday}
            title="Copy all meals logged yesterday into today"
          >
            <Copy className="w-3.5 h-3.5" />
            {copyingYesterday ? "Copying..." : "Copy Yesterday"}
          </Button>
          {day && (day.target_mode === "same" ? (
            <button
              type="button"
              onClick={() => setTargetCalcOpen(true)}
              className="inline-flex items-center gap-2 h-8 rounded-xl px-3 text-xs font-semibold border cursor-pointer transition-colors bg-raised border-ink/[0.08] text-ink-soft hover:border-ink/40 hover:text-ink"
            >
              <span className="w-2 h-2 rounded-full bg-success" />
              Daily Target
            </button>
          ) : (
            <button
              type="button"
              disabled={toggleDayTypeMutation.isPending}
              onClick={toggleDayType}
              className={cn(
                "inline-flex items-center gap-2 h-8 rounded-xl px-3 text-xs font-semibold border cursor-pointer transition-colors disabled:opacity-60",
                day.day_type === "training"
                  ? "bg-ink/10 border-ink/40 text-ink-soft"
                  : "bg-raised border-ink/[0.08] text-ink-muted hover:text-ink"
              )}
              title="Tap to switch between Training and Rest Day targets"
            >
              <span
                className={cn(
                  "w-2 h-2 rounded-full",
                  day.day_type === "training" ? "bg-accent" : "bg-ink-faint"
                )}
              />
              {toggleDayTypeMutation.isPending
                ? "Switching..."
                : day.day_type === "training"
                ? "Training Day"
                : "Rest Day"}
              <span className="text-xs opacity-65">
                ({day.day_type_source === "auto_workout" ? "auto" : "tap"})
              </span>
            </button>
          ))}
        </div>
      </Card>

      {/* Sections: order and visibility are customizable (stored per device) */}
      <HoldToSort
        ids={visibleSections.map((s) => s.id)}
        onMove={(from, to) =>
          setLayout([...arrayMove(visibleSections, from, to), ...layout.filter((s) => !s.visible)])
        }
        twoColumnsFrom={640}
        className="grid sm:grid-cols-2 gap-4"
      >
        {visibleSections.map((s) => {
          const half = (s.id === "water" || s.id === "body") &&
            visibleSections.some((o) => o.id !== s.id && (o.id === "water" || o.id === "body"));
          return (
            <HoldToSortItem key={s.id} id={s.id} className={half ? "" : "sm:col-span-2"}>
              {s.id === "rings" && SECTION_RINGS}
              {s.id === "water" && SECTION_WATER}
              {s.id === "body" && SECTION_BODY}
              {s.id === "meals" && SECTION_MEALS}
            </HoldToSortItem>
          );
        })}
      </HoldToSort>
      <p className="text-center text-xs text-ink-faint">Hold a card to move it</p>

      {/* Edit Serving Quantity & Meal Slot Modal */}
      <Modal
        open={Boolean(editingEntry)}
        onOpenChange={(o) => !o && setEditingEntry(null)}
        title="Edit Log Entry"
        description={editingEntry ? `${editingEntry.name} (${editingEntry.serving_size}${editingEntry.serving_unit})` : undefined}
        maxWidth="max-w-xs"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingEntry) return;
            const gramsMode = canGrams && editingByGrams;
            const q = gramsMode
              ? (parseFloat(editingGrams) || 0) / Math.max(0.0001, editingEntry.serving_size)
              : parseFloat(editingQty);
            if (!Number.isFinite(q) || q <= 0) {
              toast("Enter a valid positive quantity.", "error");
              return;
            }
            try {
              await apiPatch(`/api/v1/nutrition/logs/${editingEntry.id}`, {
                quantity: q,
                meal_slot: editingSlot,
                logged_date: editingDate,
              });
              queryClient.invalidateQueries({ queryKey: ["nutrition"] });
              toast("Updated log entry", "success");
              setEditingEntry(null);
            } catch (err) {
              toast(err instanceof Error ? err.message : "Failed to update entry", "error");
            }
          }}
        >
          <div>
            <Label>Meal Slot</Label>
            <SelectNative
              value={editingSlot}
              onChange={(e) => setEditingSlot(e.target.value as MealSlot)}
            >
              {MEAL_SLOTS.map((s) => (
                <option key={s} value={s}>
                  {SLOT_LABELS[s]}
                </option>
              ))}
            </SelectNative>
          </div>
          <div>
            <Label>Day</Label>
            <Input type="date" required value={editingDate} onChange={(e) => setEditingDate(e.target.value)} />
          </div>
          {canGrams && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-well p-1 border border-ink/[0.06]">
              {[
                { v: false, label: "Servings" },
                { v: true, label: editingEntry?.serving_unit.toLowerCase() === "ml" ? "Millilitres" : "Grams" },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => setEditingByGrams(o.v)}
                  className={cn(
                    "h-8 rounded-lg text-xs font-semibold cursor-pointer",
                    editingByGrams === o.v ? "bg-primary text-on-primary" : "text-ink-muted hover:text-ink"
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {canGrams && editingByGrams ? (
            <div>
              <Label>{editingEntry?.serving_unit.toLowerCase() === "ml" ? "Millilitres" : "Grams"}</Label>
              <Input
                autoFocus
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={editingGrams}
                onChange={(e) => setEditingGrams(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>
          ) : (
            <>
              <div>
                <Label>Servings</Label>
                <Input
                  autoFocus
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={editingQty}
                  onChange={(e) => setEditingQty(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {["0.5", "1", "1.5", "2"].map((p) => (
                  <Button key={p} type="button" size="sm" variant={editingQty === p ? "primary" : "secondary"} onClick={() => setEditingQty(p)}>
                    {p}
                  </Button>
                ))}
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditingEntry(null)}>Cancel</Button>
            <Button type="submit">Update</Button>
          </div>
        </form>
      </Modal>

      {/* Body Metrics Modal */}
      <ProgressPhotosModal open={photosOpen} onOpenChange={setPhotosOpen} />

      <Modal
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        title="Customize Nutrition"
        description="Show, hide and reorder sections. Saved on this device."
        maxWidth="max-w-sm"
      >
        <div className="space-y-2">
          {layout.map((sec, i) => (
            <div
              key={sec.id}
              className="rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className={cn("flex-1 text-sm font-medium", sec.visible ? "text-ink" : "text-ink-faint")}>
                  {NUTRITION_SECTION_LABELS[sec.id]}
                </span>
                <button
                  type="button"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => {
                    const next = [...layout];
                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                    setLayout(next);
                  }}
                  className="p-1.5 text-ink-muted disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Move down"
                  disabled={i === layout.length - 1}
                  onClick={() => {
                    const next = [...layout];
                    [next[i + 1], next[i]] = [next[i], next[i + 1]];
                    setLayout(next);
                  }}
                  className="p-1.5 text-ink-muted disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <Toggle
                  checked={sec.visible}
                  onChange={(v) => setLayout(layout.map((l) => (l.id === sec.id ? { ...l, visible: v } : l)))}
                  ariaLabel={`Show ${NUTRITION_SECTION_LABELS[sec.id]}`}
                />
              </div>
              {sec.id === "rings" && sec.visible && (
                <div className="mt-2.5 space-y-1.5">
                  <CalorieDisplayPicker />
                  <p className="text-xs text-ink-faint">Also changes the dashboard.</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <Button
          variant="secondary"
          className="w-full mt-4"
          onClick={() => {
            setLayout(DEFAULT_NUTRITION_LAYOUT);
            setAppearance({ calories: "bar" });
          }}
        >
          Reset to default
        </Button>
      </Modal>

      <Modal
        open={metricModalOpen}
        onOpenChange={setMetricModalOpen}
        title="Log Body Metrics"
        description={`Date: ${date}`}
        maxWidth="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMetricMutation.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Weight ({weightUnit})</Label>
              <Input type="number" step="0.1" value={mWeight} onChange={(e) => setMWeight(e.target.value)} placeholder="80.0" />
            </div>
            <div>
              <Label>Body Fat (%)</Label>
              <Input type="number" step="0.1" value={mFat} onChange={(e) => setMFat(e.target.value)} placeholder="15.0" />
            </div>
          </div>
          <div className="pt-2 border-t border-ink/[0.06]">
            <div className="text-xs font-semibold text-ink-muted mb-2">
              Circumferences ({measUnit}) — optional
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div><Label>Waist</Label><Input type="number" step="0.1" value={mWaist} onChange={(e) => setMWaist(e.target.value)} /></div>
              <div><Label>Chest</Label><Input type="number" step="0.1" value={mChest} onChange={(e) => setMChest(e.target.value)} /></div>
              <div><Label>Hips</Label><Input type="number" step="0.1" value={mHips} onChange={(e) => setMHips(e.target.value)} /></div>
              <div><Label>Bicep L</Label><Input type="number" step="0.1" value={mBicepL} onChange={(e) => setMBicepL(e.target.value)} /></div>
              <div><Label>Bicep R</Label><Input type="number" step="0.1" value={mBicepR} onChange={(e) => setMBicepR(e.target.value)} /></div>
              <div><Label>Thigh L</Label><Input type="number" step="0.1" value={mThighL} onChange={(e) => setMThighL(e.target.value)} /></div>
              <div><Label>Thigh R</Label><Input type="number" step="0.1" value={mThighR} onChange={(e) => setMThighR(e.target.value)} /></div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMetricModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saveMetricMutation.isPending}>Save Metrics</Button>
          </div>
        </form>
      </Modal>

      <FoodSearchModal
        open={searchModal.open}
        onOpenChange={(open) => setSearchModal((p) => ({ ...p, open }))}
        mealSlot={searchModal.slot}
        loggedDate={date}
        onLogged={() => queryClient.invalidateQueries({ queryKey: ["nutrition"] })}
        onOpenFoodDetail={(food) =>
          setDetailFood({ id: food.id, initial: food, slot: searchModal.slot })
        }
        onOpenAi={(slot) => {
          setSearchModal((p) => ({ ...p, open: false }));
          setAiModal({ open: true, slot });
        }}
        onOpenBarcode={(slot) => {
          setSearchModal((p) => ({ ...p, open: false }));
          setBarcodeModal({ open: true, slot });
        }}
      />

      <BarcodeScannerModal
        open={barcodeModal.open}
        onOpenChange={(open) => setBarcodeModal((p) => ({ ...p, open }))}
        mealSlot={barcodeModal.slot}
        loggedDate={date}
        onOpenFoodDetail={(food) =>
          setDetailFood({ id: food.id, initial: food, slot: barcodeModal.slot })
        }
      />

      <RecipeBuilderModal open={recipeModalOpen} onOpenChange={setRecipeModalOpen} />

      <AiMealParserModal
        open={aiModal.open}
        onOpenChange={(open) => setAiModal((p) => ({ ...p, open }))}
        mealSlot={aiModal.slot}
        loggedDate={date}
        onOpenSettings={onOpenSettings}
      />

      <FoodDetailModal
        foodId={detailFood?.id ?? null}
        initialFood={detailFood?.initial ?? null}
        mealSlot={detailFood?.slot ?? "lunch"}
        loggedDate={date}
        onClose={() => setDetailFood(null)}
        onLogged={() => {
          setSearchModal((p) => ({ ...p, open: false }));
          setBarcodeModal((p) => ({ ...p, open: false }));
        }}
      />

      <NutritionTargetCalculatorModal
        open={targetCalcOpen}
        onOpenChange={setTargetCalcOpen}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ["nutrition"] })}
      />
    </div>
  );
}
