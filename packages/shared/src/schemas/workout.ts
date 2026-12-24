import { z } from "zod";
import { PhotoDataUrlSchema } from "./auth.js";
import {
  EquipmentTypeSchema,
  MuscleGroupSchema,
  PrRecordTypeSchema,
  SetTypeSchema,
  TrackingTypeSchema,
  WorkoutStatusSchema,
} from "../enums.js";

export const CreateExerciseSchema = z.object({
  name: z.string().min(1).max(200),
  primary_muscle: MuscleGroupSchema,
  secondary_muscles: z.array(MuscleGroupSchema).max(20).default([]),
  equipment: EquipmentTypeSchema,
  tracking_type: TrackingTypeSchema.default("weight_reps"),
  instructions: z.string().max(3000).nullable().optional(),
  image_urls: z.array(z.string().url().max(500).regex(/^https?:\/\//)).max(6).optional(),
});

export const UpdateExerciseSchema = CreateExerciseSchema.partial();

export const CreateRoutineFolderSchema = z.object({
  name: z.string().min(1).max(120),
  sort_order: z.number().int().min(0).optional(),
});

export const UpdateRoutineFolderSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  sort_order: z.number().int().min(0).optional(),
  is_archived: z.boolean().optional(),
});

export const ReorderIdsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      sort_order: z.number().int().min(0),
      folder_id: z.string().nullable().optional(),
    })
  ).max(2000),
});

export const RoutineSetInputSchema = z.object({
  set_index: z.number().int().min(0).optional(),
  set_type: SetTypeSchema.default("normal"),
  target_weight_kg: z.number().min(0).max(2000).nullable().optional(),
  target_reps: z.number().int().min(0).max(1000).nullable().optional(),
  target_reps_min: z.number().int().min(0).max(1000).nullable().optional(),
  target_reps_max: z.number().int().min(0).max(1000).nullable().optional(),
  target_distance_km: z.number().min(0).max(500).nullable().optional(),
  target_duration_seconds: z.number().int().min(0).max(86400).nullable().optional(),
  target_rpe: z.number().min(5).max(10).nullable().optional(),
});

export const RoutineExerciseInputSchema = z.object({
  exercise_id: z.string().optional(),
  exercise_slug: z.string().optional(),
  order_index: z.number().int().min(0).optional(),
  superset_id: z.number().int().min(0).max(50).nullable().optional(),
  rest_seconds: z.number().int().min(0).max(900).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  sets: z.array(RoutineSetInputSchema).max(100).default([]),
});

export const CreateRoutineSchema = z.object({
  name: z.string().min(1).max(200),
  folder_id: z.string().nullable().optional(),
  folder_name: z.string().min(1).max(120).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  sort_order: z.number().int().min(0).optional(),
  exercises: z.array(RoutineExerciseInputSchema).max(200).default([]),
});

export const UpdateRoutineSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  folder_id: z.string().nullable().optional(),
  folder_name: z.string().min(1).max(120).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  sort_order: z.number().int().min(0).optional(),
  is_archived: z.boolean().optional(),
  exercises: z.array(RoutineExerciseInputSchema).max(200).optional(),
});

export const WorkoutSetInputSchema = z.object({
  set_index: z.number().int().min(0).optional(),
  set_type: SetTypeSchema.default("normal"),
  weight_kg: z.number().min(0).max(2000).nullable().optional(),
  reps: z.number().int().min(0).max(1000).nullable().optional(),
  distance_km: z.number().min(0).max(500).nullable().optional(),
  duration_seconds: z.number().int().min(0).max(86400).nullable().optional(),
  rpe: z.number().min(5).max(10).nullable().optional(),
  is_completed: z.boolean().default(true),
  completed_at: z.string().nullable().optional(),
});

export const WorkoutExerciseInputSchema = z.object({
  exercise_id: z.string().optional(),
  exercise_slug: z.string().optional(),
  order_index: z.number().int().min(0).optional(),
  superset_id: z.number().int().min(0).max(50).nullable().optional(),
  rest_seconds: z.number().int().min(0).max(900).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  sets: z.array(WorkoutSetInputSchema).max(200).default([]),
});

export const HeartRateSampleSchema = z.object({
  timestamp: z.string().max(40),
  bpm: z.number().int().min(30).max(240),
});

export const WorkoutVisibilitySchema = z.enum(["public", "friends", "private"]);

export const CreateWorkoutSchema = z.object({
  title: z.string().min(1).max(200),
  routine_id: z.string().nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  duration_seconds: z.number().int().min(0).max(86400).optional(),
  is_private: z.boolean().optional(),
  visibility: WorkoutVisibilitySchema.optional(),
  avg_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  max_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  min_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  active_calories_kcal: z.number().int().min(0).max(10000).nullable().optional(),
  wear_device_name: z.string().max(120).nullable().optional(),
  heart_rate_samples: z.array(HeartRateSampleSchema).max(5000).nullable().optional(),
  exercises: z.array(WorkoutExerciseInputSchema).max(200).min(1),
});

export const StartActiveWorkoutSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  routine_id: z.string().nullable().optional(),
});

export const UpdateActiveWorkoutSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  start_time: z.string().optional(),
  exercises: z.array(WorkoutExerciseInputSchema).max(200).optional(),
});

export const FinishActiveWorkoutSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  end_time: z.string().optional(),
  duration_seconds: z.number().int().min(0).max(86400).optional(),
  update_routine: z.boolean().default(false),
  is_private: z.boolean().optional(),
  gym: z.string().trim().max(120).nullable().optional(),
  photo_url: PhotoDataUrlSchema.max(1_200_000).nullable().optional(),
  visibility: WorkoutVisibilitySchema.optional(),
  avg_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  max_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  min_heart_rate_bpm: z.number().int().min(30).max(240).nullable().optional(),
  active_calories_kcal: z.number().int().min(0).max(10000).nullable().optional(),
  wear_device_name: z.string().max(120).nullable().optional(),
  heart_rate_samples: z.array(HeartRateSampleSchema).max(5000).nullable().optional(),
  exercises: z.array(WorkoutExerciseInputSchema).max(200).optional(),
});

export const UpdateCompletedWorkoutSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  gym: z.string().trim().max(120).nullable().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  duration_seconds: z.number().int().min(0).max(86400).optional(),
  exercises: z.array(WorkoutExerciseInputSchema).max(200).min(1).optional(),
});

export const ConvertWorkoutToRoutineSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  folder_id: z.string().nullable().optional(),
  folder_name: z.string().min(1).max(120).nullable().optional(),
});

export const HevyImportJsonSchema = z.object({
  csv: z.string().min(1),
});

export const PersonalRecordSchema = z.object({
  id: z.string(),
  exercise_id: z.string(),
  exercise_name: z.string().optional(),
  workout_id: z.string(),
  workout_set_id: z.string().nullable(),
  record_type: PrRecordTypeSchema,
  value: z.number(),
  previous_value: z.number().nullable(),
  achieved_at: z.string(),
});

export const WorkoutSummaryStatusSchema = z.object({
  status: WorkoutStatusSchema,
});

export type CreateRoutineInput = z.infer<typeof CreateRoutineSchema>;
export type WorkoutExerciseInput = z.infer<typeof WorkoutExerciseInputSchema>;
export type WorkoutSetInput = z.infer<typeof WorkoutSetInputSchema>;
export type PersonalRecordDto = z.infer<typeof PersonalRecordSchema>;
export type ConvertWorkoutToRoutineInput = z.infer<typeof ConvertWorkoutToRoutineSchema>;
