import { z } from "zod";
import { FOOD_REGION_IDS } from "../regions.js";
import {
  AiProviderSchema,
  ApiKeyScopeSchema,
  MeasurementUnitSchema,
  RpeModeSchema,
  WaterUnitSchema,
  WeightUnitSchema,
} from "../enums.js";

export const AppModeSchema = z.enum(["full", "workout", "nutrition"]);
export type AppMode = z.infer<typeof AppModeSchema>;

/** Photos are sent as data, never as an address: a link would tell its owner who looked at it. */
export const PhotoDataUrlSchema = z
  .string()
  .regex(/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/, "Photo must be a JPEG, PNG, WebP or GIF image.");

export const RegisterSchema = z.object({
  email: z.email().max(255),
  password: z.string().min(8).max(128),
  display_name: z.string().min(1).max(100),
});

export const LoginSchema = z.object({
  email: z.email().max(255),
  password: z.string().min(1).max(128),
});

export const DashboardWidgetItemSchema = z.object({
  id: z.string().min(1).max(64),
  visible: z.boolean(),
  size: z.enum(["half", "full"]).optional(),
});

export const RoutineRotationSchema = z.object({
  /** Ordered cycle. A null routine_id is a rest day. */
  slots: z.array(z.object({ routine_id: z.string().uuid().nullable() })).min(1).max(21),
  /** The cycle position at the start of anchor_date (before that day's workout is counted). */
  anchor_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  anchor_index: z.number().int().min(0).max(20),
  reset: z.object({
    enabled: z.boolean(),
    type: z.enum(["weekly", "idle"]),
    /** 0 = Monday ... 6 = Sunday */
    weekday: z.number().int().min(0).max(6),
    idle_days: z.number().int().min(2).max(30),
  }),
});

export const NutritionTargetModeSchema = z.enum(["same", "split"]);

export const NutritionProfileSchema = z.object({
  sex: z.enum(["male", "female"]),
  age: z.number().int().min(13).max(120),
  height_cm: z.number().min(100).max(260),
  weight_kg: z.number().min(25).max(350),
  activity_level: z.enum(["sedentary", "light", "moderate", "active", "very_active"]),
  goal: z.enum(["fat_loss", "maintenance", "muscle_gain"]),
  rate: z.enum(["mild", "moderate", "aggressive"]).default("moderate"),
  protein_g_per_kg: z.number().min(0.8).max(3.5).default(2.0),
  fat_pct: z.number().min(15).max(45).default(25),
  training_day_kcal_delta: z.number().int().min(0).max(800).default(200),
});

export const UpdateProfileSchema = z.object({
  display_name: z.string().min(1).max(100).optional(),
  username: z
    .string()
    .regex(/^[a-zA-Z0-9_.-]{3,30}$/, "Username must be 3-30 characters (letters, numbers, _, ., -)")
    .optional(),
  bio: z.string().max(400).nullable().optional(),
  avatar_url: z.union([z.literal(""), PhotoDataUrlSchema.max(600_000)]).nullable().optional(),
  is_private: z.boolean().optional(),
  share_nutrition: z.boolean().optional(),
  dashboard_layout: z.array(DashboardWidgetItemSchema).max(20).nullable().optional(),
  routine_rotation: RoutineRotationSchema.nullable().optional(),
  gyms: z.array(z.string().trim().min(1).max(120)).max(20).nullable().optional(),
  default_gym: z.string().trim().min(1).max(120).nullable().optional(),
  nutrition_target_mode: NutritionTargetModeSchema.optional(),
  nutrition_profile: NutritionProfileSchema.nullable().optional(),
  weight_unit: WeightUnitSchema.optional(),
  measurement_unit: MeasurementUnitSchema.optional(),
  water_unit: WaterUnitSchema.optional(),
  rpe_mode: RpeModeSchema.optional(),
  default_rest_seconds: z.number().int().min(0).max(600).optional(),
  rest_timer_sound: z.boolean().optional(),
  timezone: z.string().min(1).max(64).optional(),
  app_mode: AppModeSchema.optional(),
  onboarding_done: z.boolean().optional(),
  add_burned_calories: z.boolean().optional(),
  food_region: z.enum(FOOD_REGION_IDS).optional(),
  sex: z.enum(["male", "female"]).nullable().optional(),
  profile_badges: z.array(z.enum(["squat", "bench", "deadlift", "ohp", "row"])).max(3).optional(),
});

export const UserProfileSchema = z.object({
  id: z.string(),
  email: z.string(),
  display_name: z.string(),
  username: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  is_admin: z.boolean().optional(),
  is_private: z.boolean().optional(),
  share_nutrition: z.boolean().optional(),
  dashboard_layout: z.array(DashboardWidgetItemSchema).nullable().optional(),
  routine_rotation: RoutineRotationSchema.nullable().optional(),
  gyms: z.array(z.string().trim().min(1).max(120)).max(20).nullable().optional(),
  default_gym: z.string().trim().min(1).max(120).nullable().optional(),
  nutrition_target_mode: NutritionTargetModeSchema.optional(),
  nutrition_profile: NutritionProfileSchema.nullable().optional(),
  auth_provider: z.string().optional(),
  weight_unit: WeightUnitSchema,
  measurement_unit: MeasurementUnitSchema,
  water_unit: WaterUnitSchema,
  rpe_mode: RpeModeSchema,
  default_rest_seconds: z.number(),
  rest_timer_sound: z.boolean(),
  timezone: z.string(),
  app_mode: AppModeSchema,
  onboarding_done: z.boolean(),
  add_burned_calories: z.boolean(),
  food_region: z.string(),
  sex: z.string().nullable(),
  profile_badges: z.array(z.string()),
  created_at: z.string(),
  updated_at: z.string(),
});

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: UserProfileSchema,
});

export const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(100),
  scopes: z.array(ApiKeyScopeSchema).min(1).max(50),
  expires_at: z.string().max(40).nullable().optional(),
});

export const ApiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  key_prefix: z.string(),
  scopes: z.array(ApiKeyScopeSchema),
  last_used_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  created_at: z.string(),
});

export const CreateApiKeyResponseSchema = ApiKeySchema.extend({
  key: z.string(),
});

export const UpdateAiSettingsSchema = z.object({
  provider: AiProviderSchema,
  base_url: z.string().max(500).nullable().optional(),
  model: z.string().max(150).nullable().optional(),
  api_key: z.string().max(500).nullable().optional(),
  clear_api_key: z.boolean().optional(),
  use_server_default: z.boolean().optional(),
});

export const AiSettingsResponseSchema = z.object({
  is_admin: z.boolean(),
  personal_allowed: z.boolean().optional(),
  has_personal_override: z.boolean(),
  provider: AiProviderSchema,
  base_url: z.string().nullable(),
  model: z.string().nullable(),
  has_api_key: z.boolean(),
  api_key_preview: z.string().nullable(),
  env_fallback_configured: z.boolean(),
  server_configured: z.boolean(),
  server_source: z.enum(["admin_db", "env", "none"]),
  server_provider: AiProviderSchema,
  server_model: z.string(),
  server_base_url: z.string().nullable(),
  server_api_key_preview: z.string().nullable(),
  effective_provider: AiProviderSchema,
  effective_model: z.string(),
  effective_configured: z.boolean(),
  effective_source: z.enum(["user", "server_admin", "server_env", "none"]),
  updated_at: z.string().nullable(),
});

export type DashboardWidgetItem = z.infer<typeof DashboardWidgetItemSchema>;
export type NutritionTargetMode = z.infer<typeof NutritionTargetModeSchema>;
export type NutritionProfile = z.infer<typeof NutritionProfileSchema>;
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type ApiKeyDto = z.infer<typeof ApiKeySchema>;
export type AiSettingsDto = z.infer<typeof AiSettingsResponseSchema>;
