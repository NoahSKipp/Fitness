import { z } from "zod";
import {
  AiProviderSchema,
  ApiKeyScopeSchema,
  MeasurementUnitSchema,
  RpeModeSchema,
  WaterUnitSchema,
  WeightUnitSchema,
} from "../enums.js";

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

export const UpdateProfileSchema = z.object({
  display_name: z.string().min(1).max(100).optional(),
  username: z
    .string()
    .regex(/^[a-zA-Z0-9_.-]{3,30}$/, "Username must be 3-30 characters (letters, numbers, _, ., -)")
    .optional(),
  bio: z.string().max(400).nullable().optional(),
  avatar_url: z.string().max(600_000).nullable().optional(),
  dashboard_layout: z.array(DashboardWidgetItemSchema).max(20).nullable().optional(),
  weight_unit: WeightUnitSchema.optional(),
  measurement_unit: MeasurementUnitSchema.optional(),
  water_unit: WaterUnitSchema.optional(),
  rpe_mode: RpeModeSchema.optional(),
  default_rest_seconds: z.number().int().min(0).max(600).optional(),
  rest_timer_sound: z.boolean().optional(),
  timezone: z.string().min(1).max(64).optional(),
});

export const UserProfileSchema = z.object({
  id: z.string(),
  email: z.string(),
  display_name: z.string(),
  username: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  is_admin: z.boolean().optional(),
  dashboard_layout: z.array(DashboardWidgetItemSchema).nullable().optional(),
  auth_provider: z.string().optional(),
  weight_unit: WeightUnitSchema,
  measurement_unit: MeasurementUnitSchema,
  water_unit: WaterUnitSchema,
  rpe_mode: RpeModeSchema,
  default_rest_seconds: z.number(),
  rest_timer_sound: z.boolean(),
  timezone: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: UserProfileSchema,
});

export const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(100),
  scopes: z.array(ApiKeyScopeSchema).min(1),
  expires_at: z.string().nullable().optional(),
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
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type ApiKeyDto = z.infer<typeof ApiKeySchema>;
export type AiSettingsDto = z.infer<typeof AiSettingsResponseSchema>;
