import { z } from "zod";
import {
  ActiveDayTypeSchema,
  DayTypeSchema,
  FoodSourceSchema,
  MealSlotSchema,
  NutritionEntryTypeSchema,
} from "../enums.js";

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

export const NutritionGoalItemSchema = z.object({
  day_type: DayTypeSchema,
  calories_kcal: z.number().min(0).max(20000),
  protein_g: z.number().min(0).max(2000),
  carbs_g: z.number().min(0).max(3000),
  fat_g: z.number().min(0).max(1000),
  fiber_g: z.number().min(0).max(300),
  sugar_g: z.number().min(0).max(1000),
  sodium_mg: z.number().min(0).max(25000),
  water_ml: z.number().min(0).max(20000),
});

export const UpsertNutritionGoalsSchema = z.object({
  goals: z.array(NutritionGoalItemSchema).min(1).max(3),
});

export const SetDayTypeSchema = z.object({
  date: IsoDateSchema,
  day_type: ActiveDayTypeSchema,
});

export const FoodSchema = z.object({
  id: z.string(),
  user_id: z.string().nullable(),
  source: FoodSourceSchema,
  external_id: z.string().nullable(),
  barcode: z.string().nullable(),
  name: z.string(),
  brand: z.string().nullable(),
  serving_size: z.number(),
  serving_unit: z.string(),
  calories_kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number(),
  sugar_g: z.number(),
  sodium_mg: z.number(),
  image_url: z.string().nullable().optional(),
  nutriscore_grade: z.string().nullable().optional(),
  ingredients_text: z.string().nullable().optional(),
  serving_label: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  is_favorite: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const CreateFoodSchema = z.object({
  name: z.string().min(1).max(255),
  brand: z.string().max(255).nullable().optional(),
  barcode: z.string().max(64).nullable().optional(),
  serving_size: z.number().positive().default(100),
  serving_unit: z.string().min(1).max(32).default("g"),
  calories_kcal: z.number().min(0).default(0),
  protein_g: z.number().min(0).default(0),
  carbs_g: z.number().min(0).default(0),
  fat_g: z.number().min(0).default(0),
  fiber_g: z.number().min(0).default(0),
  sugar_g: z.number().min(0).default(0),
  sodium_mg: z.number().min(0).default(0),
  image_url: z
    .string()
    .max(800_000)
    .regex(/^\s*$|^\s*https?:\/\/|^data:image\/(jpeg|png|webp|gif);base64,/, "Photo must be an image or a web address.")
    .nullable().optional(),
  nutriscore_grade: z.string().max(4).nullable().optional(),
  ingredients_text: z.string().max(2000).nullable().optional(),
  serving_label: z.string().max(120).nullable().optional(),
  category: z.string().max(120).nullable().optional(),
  is_favorite: z.boolean().optional(),
});

export const UpdateFoodSchema = CreateFoodSchema.partial();

export const RecipeIngredientInputSchema = z.object({
  food_id: z.string(),
  servings_count: z.number().positive().default(1),
  amount: z.number().positive().nullable().optional(),
  unit: z.string().max(32).nullable().optional(),
  sort_order: z.number().int().min(0).optional(),
});

export const CreateRecipeSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).nullable().optional(),
  servings: z.number().positive().default(1),
  ingredients: z.array(RecipeIngredientInputSchema).min(1).max(200),
});

export const UpdateRecipeSchema = CreateRecipeSchema.partial();

export const NutritionLogEntryInputSchema = z.object({
  logged_date: IsoDateSchema,
  logged_at: z.string().optional(),
  meal_slot: MealSlotSchema,
  entry_type: NutritionEntryTypeSchema.default("food"),
  food_id: z.string().nullable().optional(),
  recipe_id: z.string().nullable().optional(),
  name: z.string().min(1).max(255),
  brand: z.string().max(255).nullable().optional(),
  quantity: z.number().positive().default(1),
  serving_size: z.number().positive().default(1),
  serving_unit: z.string().min(1).max(32).default("serving"),
  calories_kcal: z.number().min(0),
  protein_g: z.number().min(0).default(0),
  carbs_g: z.number().min(0).default(0),
  fat_g: z.number().min(0).default(0),
  fiber_g: z.number().min(0).default(0),
  sugar_g: z.number().min(0).default(0),
  sodium_mg: z.number().min(0).default(0),
  notes: z.string().max(500).nullable().optional(),
  ai_metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const CreateNutritionLogsSchema = z.union([
  NutritionLogEntryInputSchema,
  z.object({
    entries: z.array(NutritionLogEntryInputSchema).min(1).max(50),
  }),
]);

export const UpdateNutritionLogSchema = z.object({
  logged_date: IsoDateSchema.optional(),
  meal_slot: MealSlotSchema.optional(),
  quantity: z.number().positive().optional(),
  name: z.string().min(1).max(255).optional(),
  calories_kcal: z.number().min(0).optional(),
  protein_g: z.number().min(0).optional(),
  carbs_g: z.number().min(0).optional(),
  fat_g: z.number().min(0).optional(),
  fiber_g: z.number().min(0).optional(),
  sugar_g: z.number().min(0).optional(),
  sodium_mg: z.number().min(0).optional(),
  notes: z.string().max(500).nullable().optional(),
});

export const LogWaterSchema = z.object({
  logged_date: IsoDateSchema,
  amount_ml: z.number().int().min(1).max(10000),
});

/** Photos of one meal that can be analyzed together. */
export const MAX_MEAL_PHOTOS = 6;
const ImageTypeSchema = z.string().regex(/^image\/[a-z0-9.+-]+$/i).max(64);

export const AiParseTextSchema = z.object({
  text: z.string().min(1).max(4000).optional(),
  image_base64: z.string().optional(),
  image_mime_type: z.string().max(64).optional(),
  images: z.array(z.object({ base64: z.string().min(1), mime_type: ImageTypeSchema })).max(MAX_MEAL_PHOTOS).optional(),
  meal_slot: MealSlotSchema.default("lunch"),
  logged_date: IsoDateSchema.optional(),
  auto_log: z.boolean().default(false),
});

export const AiParsedItemSchema = z.object({
  name: z.string(),
  quantity: z.number(),
  serving_size: z.number(),
  serving_unit: z.string(),
  calories_kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number(),
  sugar_g: z.number(),
  sodium_mg: z.number(),
  confidence: z.number().min(0).max(1).optional(),
});

export const CreateBodyMetricSchema = z.object({
  recorded_date: IsoDateSchema,
  recorded_at: z.string().optional(),
  weight_kg: z.number().positive().max(500).nullable().optional(),
  body_fat_pct: z.number().min(1).max(75).nullable().optional(),
  chest_cm: z.number().positive().max(300).nullable().optional(),
  waist_cm: z.number().positive().max(300).nullable().optional(),
  hips_cm: z.number().positive().max(300).nullable().optional(),
  bicep_left_cm: z.number().positive().max(150).nullable().optional(),
  bicep_right_cm: z.number().positive().max(150).nullable().optional(),
  thigh_left_cm: z.number().positive().max(150).nullable().optional(),
  thigh_right_cm: z.number().positive().max(150).nullable().optional(),
  calf_cm: z.number().positive().max(150).nullable().optional(),
  shoulders_cm: z.number().positive().max(300).nullable().optional(),
  neck_cm: z.number().positive().max(100).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export type NutritionGoalDto = z.infer<typeof NutritionGoalItemSchema>;
export type FoodDto = z.infer<typeof FoodSchema>;
export type AiParsedItem = z.infer<typeof AiParsedItemSchema>;
