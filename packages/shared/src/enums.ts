import { z } from "zod";

export const WEIGHT_UNITS = ["kg", "lb"] as const;
export const WeightUnitSchema = z.enum(WEIGHT_UNITS);
export type WeightUnit = z.infer<typeof WeightUnitSchema>;

export const MEASUREMENT_UNITS = ["cm", "in"] as const;
export const MeasurementUnitSchema = z.enum(MEASUREMENT_UNITS);
export type MeasurementUnit = z.infer<typeof MeasurementUnitSchema>;

export const WATER_UNITS = ["ml", "oz"] as const;
export const WaterUnitSchema = z.enum(WATER_UNITS);
export type WaterUnit = z.infer<typeof WaterUnitSchema>;

export const RPE_MODES = ["rpe", "rir"] as const;
export const RpeModeSchema = z.enum(RPE_MODES);
export type RpeMode = z.infer<typeof RpeModeSchema>;

export const AI_PROVIDERS = ["gemini", "openai_compatible", "ollama"] as const;
export const AiProviderSchema = z.enum(AI_PROVIDERS);
export type AiProvider = z.infer<typeof AiProviderSchema>;

export const DAY_TYPES = ["default", "training", "rest"] as const;
export const DayTypeSchema = z.enum(DAY_TYPES);
export type DayType = z.infer<typeof DayTypeSchema>;

export const ACTIVE_DAY_TYPES = ["training", "rest"] as const;
export const ActiveDayTypeSchema = z.enum(ACTIVE_DAY_TYPES);
export type ActiveDayType = z.infer<typeof ActiveDayTypeSchema>;

export const FOOD_SOURCES = ["custom", "openfoodfacts", "usda", "community", "bls", "fatsecret", "swissfood", "quick_add", "ai"] as const;
export const FoodSourceSchema = z.enum(FOOD_SOURCES);
export type FoodSource = z.infer<typeof FoodSourceSchema>;

export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snacks"] as const;
export const MealSlotSchema = z.enum(MEAL_SLOTS);
export type MealSlot = z.infer<typeof MealSlotSchema>;

export const NUTRITION_ENTRY_TYPES = ["food", "recipe", "quick_add", "ai_parsed"] as const;
export const NutritionEntryTypeSchema = z.enum(NUTRITION_ENTRY_TYPES);
export type NutritionEntryType = z.infer<typeof NutritionEntryTypeSchema>;

export const MUSCLE_GROUPS = [
  "chest",
  "upper_back",
  "lats",
  "lower_back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "abs",
  "obliques",
  "traps",
  "adductors",
  "abductors",
  "cardio",
  "full_body",
] as const;
export const MuscleGroupSchema = z.enum(MUSCLE_GROUPS);
export type MuscleGroup = z.infer<typeof MuscleGroupSchema>;

export const EQUIPMENT_TYPES = [
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "cable",
  "bodyweight",
  "weighted",
  "band",
  "smith_machine",
  "ez_bar",
  "trap_bar",
  "plate",
  "cardio_machine",
  "other",
] as const;
export const EquipmentTypeSchema = z.enum(EQUIPMENT_TYPES);
export type EquipmentType = z.infer<typeof EquipmentTypeSchema>;

export const TRACKING_TYPES = [
  "weight_reps",
  "bodyweight_reps",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
] as const;
export const TrackingTypeSchema = z.enum(TRACKING_TYPES);
export type TrackingType = z.infer<typeof TrackingTypeSchema>;

export const SET_TYPES = ["warmup", "normal", "failure", "dropset"] as const;
export const SetTypeSchema = z.enum(SET_TYPES);
export type SetType = z.infer<typeof SetTypeSchema>;

export const WORKOUT_STATUSES = ["in_progress", "completed", "discarded"] as const;
export const WorkoutStatusSchema = z.enum(WORKOUT_STATUSES);
export type WorkoutStatus = z.infer<typeof WorkoutStatusSchema>;

export const PR_RECORD_TYPES = [
  "heaviest_weight",
  "best_1rm",
  "best_set_volume",
  "best_session_volume",
] as const;
export const PrRecordTypeSchema = z.enum(PR_RECORD_TYPES);
export type PrRecordType = z.infer<typeof PrRecordTypeSchema>;

export const API_KEY_SCOPES = [
  "nutrition:read",
  "nutrition:write",
  "workouts:read",
  "workouts:write",
  "routines:read",
  "routines:write",
  "analytics:read",
  "metrics:read",
  "metrics:write",
] as const;
export const ApiKeyScopeSchema = z.enum(API_KEY_SCOPES);
export type ApiKeyScope = z.infer<typeof ApiKeyScopeSchema>;

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  chest: "Chest",
  upper_back: "Upper Back",
  lats: "Lats",
  lower_back: "Lower Back",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  forearms: "Forearms",
  quads: "Quads",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  calves: "Calves",
  abs: "Abs",
  obliques: "Obliques",
  traps: "Traps",
  adductors: "Adductors",
  abductors: "Abductors",
  cardio: "Cardio",
  full_body: "Full Body",
};

export const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  barbell: "Barbell",
  dumbbell: "Dumbbell",
  kettlebell: "Kettlebell",
  machine: "Machine",
  cable: "Cable",
  bodyweight: "Bodyweight",
  weighted: "Weighted",
  band: "Band",
  smith_machine: "Smith Machine",
  ez_bar: "EZ Bar",
  trap_bar: "Trap Bar",
  plate: "Plate",
  cardio_machine: "Cardio Machine",
  other: "Other",
};

export const SUPERSET_COLORS = [
  "#3B82F6", // blue
  "#10B981", // emerald
  "#F59E0B", // amber
  "#06B6D4", // cyan
  "#F43F5E", // rose
  "#84CC16", // lime
] as const;
