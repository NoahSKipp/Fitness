import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// PostgreSQL Enums
export const weightUnitEnum = pgEnum("weight_unit", ["kg", "lb"]);
export const measurementUnitEnum = pgEnum("measurement_unit", ["cm", "in"]);
export const waterUnitEnum = pgEnum("water_unit", ["ml", "oz"]);
export const rpeModeEnum = pgEnum("rpe_mode", ["rpe", "rir"]);
export const aiProviderEnum = pgEnum("ai_provider", ["gemini", "openai_compatible", "ollama"]);
export const dayTypeEnum = pgEnum("day_type", ["default", "training", "rest"]);
export const activeDayTypeEnum = pgEnum("active_day_type", ["training", "rest"]);
export const foodSourceEnum = pgEnum("food_source", [
  "custom",
  "openfoodfacts",
  "usda",
  "community",
  "bls",
  "fatsecret",
  "swissfood",
  "quick_add",
  "ai",
]);
export const mealSlotEnum = pgEnum("meal_slot", ["breakfast", "lunch", "dinner", "snacks"]);
export const nutritionEntryTypeEnum = pgEnum("nutrition_entry_type", [
  "food",
  "recipe",
  "quick_add",
  "ai_parsed",
]);
export const muscleGroupEnum = pgEnum("muscle_group", [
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
]);
export const equipmentTypeEnum = pgEnum("equipment_type", [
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
]);
export const trackingTypeEnum = pgEnum("tracking_type", [
  "weight_reps",
  "bodyweight_reps",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
]);
export const setTypeEnum = pgEnum("set_type", ["warmup", "normal", "failure", "dropset"]);
export const workoutStatusEnum = pgEnum("workout_status", ["in_progress", "completed", "discarded"]);
export const prRecordTypeEnum = pgEnum("pr_record_type", [
  "heaviest_weight",
  "best_1rm",
  "best_set_volume",
  "best_session_volume",
]);

// 1. Core, Auth & Settings
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    authProvider: text("auth_provider").notNull().default("local"),
    oidcSubject: text("oidc_subject"),
    /** Google's id of the connected Google account. */
    googleSubject: text("google_subject"),
    /** Part of every session token; raising it signs the person out everywhere. */
    sessionVersion: integer("session_version").notNull().default(0),
    /** Locked by an administrator: can't sign in, and nobody sees them. */
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedReason: text("suspended_reason"),
    displayName: text("display_name").notNull(),
    username: text("username"),
    bio: text("bio"),
    avatarUrl: text("avatar_url"),
    isAdmin: boolean("is_admin").notNull().default(false),
    isPrivate: boolean("is_private").notNull().default(false),
    shareNutrition: boolean("share_nutrition").notNull().default(true),
    dashboardLayout: jsonb("dashboard_layout").$type<Array<{ id: string; visible: boolean; size?: "half" | "full" }> | null>(),
    gyms: jsonb("gyms").$type<string[] | null>(),
    defaultGym: text("default_gym"),
    routineRotation: jsonb("routine_rotation").$type<{
      slots: Array<{ routine_id: string | null }>;
      anchor_date: string;
      anchor_index: number;
      reset: { enabled: boolean; type: "weekly" | "idle"; weekday: number; idle_days: number };
    } | null>(),
    nutritionTargetMode: text("nutrition_target_mode").notNull().default("split"),
    nutritionProfile: jsonb("nutrition_profile").$type<{
      sex: "male" | "female";
      age: number;
      height_cm: number;
      weight_kg: number;
      activity_level: "sedentary" | "light" | "moderate" | "active" | "very_active";
      goal: "fat_loss" | "maintenance" | "muscle_gain";
      rate: "mild" | "moderate" | "aggressive";
      protein_g_per_kg: number;
      fat_pct: number;
      training_day_kcal_delta: number;
    } | null>(),
    weightUnit: weightUnitEnum("weight_unit").notNull().default("kg"),
    measurementUnit: measurementUnitEnum("measurement_unit").notNull().default("cm"),
    waterUnit: waterUnitEnum("water_unit").notNull().default("ml"),
    rpeMode: rpeModeEnum("rpe_mode").notNull().default("rpe"),
    defaultRestSeconds: integer("default_rest_seconds").notNull().default(90),
    restTimerSound: boolean("rest_timer_sound").notNull().default(true),
    timezone: text("timezone").notNull().default("UTC"),
    appMode: text("app_mode").notNull().default("full").$type<"full" | "workout" | "nutrition">(),
    onboardingDone: boolean("onboarding_done").notNull().default(false),
    addBurnedCalories: boolean("add_burned_calories").notNull().default(false),
    foodRegion: text("food_region").notNull().default("world"),
    sex: text("sex"),
    profileBadges: jsonb("profile_badges").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_provider_subject_uq")
      .on(table.authProvider, table.oidcSubject)
      .where(sql`${table.oidcSubject} IS NOT NULL`),
    uniqueIndex("users_google_subject_uq").on(table.googleSubject),
    uniqueIndex("users_username_lower_uq")
      .on(sql`lower(${table.username})`)
      .where(sql`${table.username} IS NOT NULL`),
  ]
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("api_keys_user_idx").on(table.userId)]
);

export const userAiSettings = pgTable("user_ai_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: aiProviderEnum("provider").notNull().default("gemini"),
  baseUrl: text("base_url"),
  model: text("model"),
  apiKeyEncrypted: text("api_key_encrypted"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Opt-in crossposting of finished workouts to the user's own Hevy account (Hevy public API, needs Hevy PRO). */
export const userHevySettings = pgTable("user_hevy_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  apiKeyEncrypted: text("api_key_encrypted"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 2. Nutrition, Hydration & Body Metrics 
export const nutritionGoals = pgTable(
  "nutrition_goals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dayType: dayTypeEnum("day_type").notNull(),
    caloriesKcal: doublePrecision("calories_kcal").notNull().default(2200),
    proteinG: doublePrecision("protein_g").notNull().default(160),
    carbsG: doublePrecision("carbs_g").notNull().default(220),
    fatG: doublePrecision("fat_g").notNull().default(70),
    fiberG: doublePrecision("fiber_g").notNull().default(30),
    sugarG: doublePrecision("sugar_g").notNull().default(50),
    sodiumMg: doublePrecision("sodium_mg").notNull().default(2300),
    waterMl: integer("water_ml").notNull().default(3000),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("nutrition_goals_user_day_type_uq").on(table.userId, table.dayType)]
);

export const dailyDayTypes = pgTable(
  "daily_day_types",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    dayType: activeDayTypeEnum("day_type").notNull(),
  },
  (table) => [uniqueIndex("daily_day_types_user_date_uq").on(table.userId, table.date)]
);

export const foods = pgTable(
  "foods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    source: foodSourceEnum("source").notNull().default("custom"),
    externalId: text("external_id"),
    barcode: text("barcode"),
    name: text("name").notNull(),
    brand: text("brand"),
    servingSize: doublePrecision("serving_size").notNull().default(100),
    servingUnit: text("serving_unit").notNull().default("g"),
    caloriesKcal: doublePrecision("calories_kcal").notNull().default(0),
    proteinG: doublePrecision("protein_g").notNull().default(0),
    carbsG: doublePrecision("carbs_g").notNull().default(0),
    fatG: doublePrecision("fat_g").notNull().default(0),
    fiberG: doublePrecision("fiber_g").notNull().default(0),
    sugarG: doublePrecision("sugar_g").notNull().default(0),
    sodiumMg: doublePrecision("sodium_mg").notNull().default(0),
    imageUrl: text("image_url"),
    nutriscoreGrade: text("nutriscore_grade"),
    ingredientsText: text("ingredients_text"),
    servingLabel: text("serving_label"),
    category: text("category"),
    isFavorite: boolean("is_favorite").notNull().default(false),
    cachedAt: timestamp("cached_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("foods_source_external_id_uq")
      .on(table.source, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    index("foods_barcode_idx").on(table.barcode),
    index("foods_user_idx").on(table.userId),
    index("foods_name_idx").on(table.name),
  ]
);

/** Favorites among the shared foods; for own foods the flag on the food itself counts. */
export const foodFavorites = pgTable(
  "food_favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    foodId: uuid("food_id")
      .notNull()
      .references(() => foods.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ name: "food_favorites_pk", columns: [table.userId, table.foodId] })]
);

export const recipes = pgTable(
  "recipes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    servings: doublePrecision("servings").notNull().default(1),
    caloriesPerServing: doublePrecision("calories_per_serving").notNull().default(0),
    proteinPerServing: doublePrecision("protein_per_serving").notNull().default(0),
    carbsPerServing: doublePrecision("carbs_per_serving").notNull().default(0),
    fatPerServing: doublePrecision("fat_per_serving").notNull().default(0),
    fiberPerServing: doublePrecision("fiber_per_serving").notNull().default(0),
    sugarPerServing: doublePrecision("sugar_per_serving").notNull().default(0),
    sodiumPerServing: doublePrecision("sodium_per_serving").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("recipes_user_idx").on(table.userId)]
);

export const recipeIngredients = pgTable(
  "recipe_ingredients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    foodId: uuid("food_id")
      .notNull()
      .references(() => foods.id, { onDelete: "restrict" }),
    servingsCount: doublePrecision("servings_count").notNull().default(1),
    amount: doublePrecision("amount"),
    unit: text("unit"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("recipe_ingredients_recipe_idx").on(table.recipeId)]
);

export const nutritionLogs = pgTable(
  "nutrition_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    loggedDate: date("logged_date", { mode: "string" }).notNull(),
    loggedAt: timestamp("logged_at", { withTimezone: true }).defaultNow().notNull(),
    mealSlot: mealSlotEnum("meal_slot").notNull(),
    entryType: nutritionEntryTypeEnum("entry_type").notNull().default("food"),
    foodId: uuid("food_id").references(() => foods.id, { onDelete: "set null" }),
    recipeId: uuid("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    brand: text("brand"),
    quantity: doublePrecision("quantity").notNull().default(1),
    servingSize: doublePrecision("serving_size").notNull().default(1),
    servingUnit: text("serving_unit").notNull().default("serving"),
    caloriesKcal: doublePrecision("calories_kcal").notNull().default(0),
    proteinG: doublePrecision("protein_g").notNull().default(0),
    carbsG: doublePrecision("carbs_g").notNull().default(0),
    fatG: doublePrecision("fat_g").notNull().default(0),
    fiberG: doublePrecision("fiber_g").notNull().default(0),
    sugarG: doublePrecision("sugar_g").notNull().default(0),
    sodiumMg: doublePrecision("sodium_mg").notNull().default(0),
    notes: text("notes"),
    aiMetadata: jsonb("ai_metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("nutrition_logs_user_date_slot_idx").on(table.userId, table.loggedDate, table.mealSlot)]
);

export const waterLogs = pgTable(
  "water_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    loggedDate: date("logged_date", { mode: "string" }).notNull(),
    amountMl: integer("amount_ml").notNull(),
    loggedAt: timestamp("logged_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("water_logs_user_date_idx").on(table.userId, table.loggedDate)]
);

export const bodyMetrics = pgTable(
  "body_metrics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordedDate: date("recorded_date", { mode: "string" }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
    weightKg: doublePrecision("weight_kg"),
    bodyFatPct: doublePrecision("body_fat_pct"),
    chestCm: doublePrecision("chest_cm"),
    waistCm: doublePrecision("waist_cm"),
    hipsCm: doublePrecision("hips_cm"),
    bicepLeftCm: doublePrecision("bicep_left_cm"),
    bicepRightCm: doublePrecision("bicep_right_cm"),
    thighLeftCm: doublePrecision("thigh_left_cm"),
    thighRightCm: doublePrecision("thigh_right_cm"),
    calfCm: doublePrecision("calf_cm"),
    shouldersCm: doublePrecision("shoulders_cm"),
    neckCm: doublePrecision("neck_cm"),
    notes: text("notes"),
  },
  (table) => [index("body_metrics_user_date_idx").on(table.userId, table.recordedDate)]
);

// 3. Workouts, Routines & PR Engine 
export const exercises = pgTable(
  "exercises",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    primaryMuscle: muscleGroupEnum("primary_muscle").notNull(),
    secondaryMuscles: text("secondary_muscles").array().notNull().default(sql`'{}'::text[]`),
    equipment: equipmentTypeEnum("equipment").notNull(),
    trackingType: trackingTypeEnum("tracking_type").notNull().default("weight_reps"),
    instructions: text("instructions"),
    imageUrls: text("image_urls").array().notNull().default(sql`'{}'::text[]`),
    isCustom: boolean("is_custom").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("exercises_global_slug_uq")
      .on(table.slug)
      .where(sql`${table.userId} IS NULL`),
    index("exercises_user_idx").on(table.userId),
    index("exercises_muscle_idx").on(table.primaryMuscle),
  ]
);

/** A private note a user pins to an exercise; it shows up every time they do that exercise. */
export const userExerciseNotes = pgTable(
  "user_exercise_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("user_exercise_notes_uq").on(table.userId, table.exerciseId)]
);

/** What a machine or bar weighs before anything is added, per user and exercise. */
export const userExerciseLoads = pgTable(
  "user_exercise_loads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    startWeightKg: numeric("start_weight_kg", { precision: 8, scale: 3, mode: "number" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("user_exercise_loads_uq").on(table.userId, table.exerciseId)]
);

export const routineFolders = pgTable(
  "routine_folders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("routine_folders_user_idx").on(table.userId)]
);

export const routines = pgTable(
  "routines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    folderId: uuid("folder_id").references(() => routineFolders.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    notes: text("notes"),
    sortOrder: integer("sort_order").notNull().default(0),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("routines_user_idx").on(table.userId),
    index("routines_folder_idx").on(table.folderId),
  ]
);

export const routineExercises = pgTable(
  "routine_exercises",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    routineId: uuid("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "restrict" }),
    orderIndex: integer("order_index").notNull().default(0),
    supersetId: integer("superset_id"),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
  },
  (table) => [index("routine_exercises_routine_idx").on(table.routineId)]
);

export const routineSets = pgTable(
  "routine_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    routineExerciseId: uuid("routine_exercise_id")
      .notNull()
      .references(() => routineExercises.id, { onDelete: "cascade" }),
    setIndex: integer("set_index").notNull(),
    setType: setTypeEnum("set_type").notNull().default("normal"),
    targetWeightKg: numeric("target_weight_kg", { precision: 8, scale: 3, mode: "number" }),
    targetReps: integer("target_reps"),
    targetRepsMin: integer("target_reps_min"),
    targetRepsMax: integer("target_reps_max"),
    targetDistanceKm: numeric("target_distance_km", { precision: 9, scale: 3, mode: "number" }),
    targetDurationSeconds: integer("target_duration_seconds"),
    targetRpe: numeric("target_rpe", { precision: 3, scale: 1, mode: "number" }),
  },
  (table) => [index("routine_sets_re_idx").on(table.routineExerciseId)]
);

export const workouts = pgTable(
  "workouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    routineId: uuid("routine_id").references(() => routines.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    status: workoutStatusEnum("status").notNull().default("in_progress"),
    startTime: timestamp("start_time", { withTimezone: true }).defaultNow().notNull(),
    endTime: timestamp("end_time", { withTimezone: true }),
    /** Where it took place, so it stays on its day. Null: unknown, counted in UTC. */
    timeZone: text("time_zone"),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    totalVolumeKg: doublePrecision("total_volume_kg").notNull().default(0),
    totalSets: integer("total_sets").notNull().default(0),
    avgHeartRateBpm: integer("avg_heart_rate_bpm"),
    maxHeartRateBpm: integer("max_heart_rate_bpm"),
    minHeartRateBpm: integer("min_heart_rate_bpm"),
    activeCaloriesKcal: integer("active_calories_kcal"),
    wearDeviceName: text("wear_device_name"),
    gymName: text("gym_name"),
    hevyWorkoutId: text("hevy_workout_id"),
    hevySyncStatus: text("hevy_sync_status"),
    hevySyncError: text("hevy_sync_error"),
    hevySyncedAt: timestamp("hevy_synced_at", { withTimezone: true }),
    heartRateSamples: jsonb("heart_rate_samples").$type<Array<{ timestamp: string; bpm: number }> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workouts_user_start_time_idx").on(table.userId, table.startTime),
    index("workouts_user_start_title_idx").on(table.userId, table.startTime, table.title),
    index("workouts_user_status_idx").on(table.userId, table.status),
  ]
);

export const workoutExercises = pgTable(
  "workout_exercises",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workoutId: uuid("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "restrict" }),
    orderIndex: integer("order_index").notNull().default(0),
    supersetId: integer("superset_id"),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
  },
  (table) => [
    index("workout_exercises_workout_idx").on(table.workoutId),
    index("workout_exercises_exercise_idx").on(table.exerciseId),
  ]
);

export const workoutSets = pgTable(
  "workout_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workoutExerciseId: uuid("workout_exercise_id")
      .notNull()
      .references(() => workoutExercises.id, { onDelete: "cascade" }),
    setIndex: integer("set_index").notNull(),
    setType: setTypeEnum("set_type").notNull().default("normal"),
    weightKg: numeric("weight_kg", { precision: 8, scale: 3, mode: "number" }),
    reps: integer("reps"),
    distanceKm: numeric("distance_km", { precision: 9, scale: 3, mode: "number" }),
    durationSeconds: integer("duration_seconds"),
    rpe: numeric("rpe", { precision: 3, scale: 1, mode: "number" }),
    isCompleted: boolean("is_completed").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    estimated1rmKg: doublePrecision("estimated_1rm_kg"),
    setVolumeKg: doublePrecision("set_volume_kg"),
  },
  (table) => [index("workout_sets_we_idx").on(table.workoutExerciseId)]
);

export const personalRecords = pgTable(
  "personal_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    workoutId: uuid("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    workoutSetId: uuid("workout_set_id").references(() => workoutSets.id, { onDelete: "set null" }),
    recordType: prRecordTypeEnum("record_type").notNull(),
    value: doublePrecision("value").notNull(),
    previousValue: doublePrecision("previous_value"),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("personal_records_lookup_idx").on(
      table.userId,
      table.exerciseId,
      table.recordType,
      table.achievedAt
    ),
    index("personal_records_workout_idx").on(table.workoutId),
  ]
);

// 4. Server Settings (Admin-Managed AI Key & Global Config)
export const serverSettings = pgTable("server_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 5. Android Health Connect Daily Sync
export const healthConnectDaily = pgTable(
  "health_connect_daily",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordedDate: date("recorded_date", { mode: "string" }).notNull(),
    steps: integer("steps").notNull().default(0),
    activeCaloriesKcal: doublePrecision("active_calories_kcal").notNull().default(0),
    totalCaloriesKcal: doublePrecision("total_calories_kcal").notNull().default(0),
    sleepMinutes: integer("sleep_minutes").notNull().default(0),
    restingHeartRateBpm: integer("resting_heart_rate_bpm"),
    avgHeartRateBpm: integer("avg_heart_rate_bpm"),
    maxHeartRateBpm: integer("max_heart_rate_bpm"),
    distanceMeters: doublePrecision("distance_meters").notNull().default(0),
    source: text("source").notNull().default("health_connect"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("health_connect_daily_user_date_uq").on(table.userId, table.recordedDate),
  ]
);

// 6. Social (Friends, Workout Posts, Likes, Comments)
export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("friendships_pair_uq").on(table.requesterId, table.addresseeId),
    index("friendships_addressee_idx").on(table.addresseeId),
  ]
);

/** Time off training. Kept after it is over, so that it does not end a streak. No end date: until further notice. */
export const trainingBreaks = pgTable(
  "training_breaks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("training_breaks_user_idx").on(table.userId, table.startDate)]
);

export const workoutPosts = pgTable(
  "workout_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    caption: text("caption"),
    photoUrl: text("photo_url"),
    /** Set for posts with cards from the year in review, which have no workout. */
    reviewYear: integer("review_year"),
    /** Set for the post that announces a break. It goes when the break is cancelled. */
    breakId: uuid("break_id").references(() => trainingBreaks.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("friends"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workout_posts_user_created_idx").on(table.userId, table.createdAt),
    uniqueIndex("workout_posts_workout_uq")
      .on(table.workoutId)
      .where(sql`${table.workoutId} IS NOT NULL`),
    uniqueIndex("workout_posts_break_uq")
      .on(table.breakId)
      .where(sql`${table.breakId} IS NOT NULL`),
  ]
);

/** Pictures after the first one, which is on the post itself. Kept apart so that the feed stays small. */
export const postPhotos = pgTable(
  "post_photos",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => workoutPosts.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    photoUrl: text("photo_url").notNull(),
  },
  (table) => [primaryKey({ name: "post_photos_pk", columns: [table.postId, table.position] })]
);

export const postLikes = pgTable(
  "post_likes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => workoutPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reaction: text("reaction").notNull().default("like"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("post_likes_post_user_uq").on(table.postId, table.userId)]
);

export const challenges = pgTable(
  "challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** One of CHALLENGE_METRICS */
    metric: text("metric").notNull(),
    /** Public ones are listed for everyone. Those from before 0.55 were for people with the code. */
    visibility: text("visibility").notNull().default("private").$type<"public" | "private">(),
    /** Only these count. Empty: everything does. */
    exerciseIds: uuid("exercise_ids").array().notNull().default(sql`'{}'::uuid[]`),
    /** To reach, in the unit of the scores. */
    goal: doublePrecision("goal"),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    inviteCode: text("invite_code").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("challenges_invite_code_uq").on(table.inviteCode),
    index("challenges_public_idx").on(table.endDate).where(sql`${table.visibility} = 'public'`),
  ]
);

export const challengeMembers = pgTable(
  "challenge_members",
  {
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    /** When they were told how it ended. */
    resultAt: timestamp("result_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("challenge_members_uq").on(table.challengeId, table.userId),
    index("challenge_members_user_idx").on(table.userId),
  ]
);

/** Kept when declined, so that nobody is asked twice. Gone once they join. */
export const challengeInvites = pgTable(
  "challenge_invites",
  {
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("challenge_invites_uq").on(table.challengeId, table.userId),
    index("challenge_invites_user_idx").on(table.userId),
  ]
);

export const postComments = pgTable(
  "post_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => workoutPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    /** The comment a reply stands under. Replies are one level deep and go with it. */
    parentId: uuid("parent_id").references((): AnyPgColumn => postComments.id, { onDelete: "cascade" }),
    /** Only when another reply was answered: that one. */
    replyToId: uuid("reply_to_id").references((): AnyPgColumn => postComments.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("post_comments_post_created_idx").on(table.postId, table.createdAt),
    index("post_comments_parent_idx").on(table.parentId),
    index("post_comments_reply_to_idx").on(table.replyToId),
  ]
);

export const commentLikes = pgTable(
  "comment_likes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => postComments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("comment_likes_uq").on(table.commentId, table.userId), index("comment_likes_user_idx").on(table.userId)]
);


/** What others did with your profile and posts. Rows vanish together with the like, comment or follow. */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type")
      .notNull()
      .$type<"follow" | "follow_request" | "follow_accepted" | "like" | "comment" | "comment_like" | "comment_reply" | "year_review" | "challenge_invite" | "challenge_result">(),
    postId: uuid("post_id").references(() => workoutPosts.id, { onDelete: "cascade" }),
    friendshipId: uuid("friendship_id").references(() => friendships.id, { onDelete: "cascade" }),
    likeId: uuid("like_id").references(() => postLikes.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => postComments.id, { onDelete: "cascade" }),
    commentLikeId: uuid("comment_like_id").references(() => commentLikes.id, { onDelete: "cascade" }),
    /** Only for year_review, which is announced once per year. */
    year: integer("year"),
    challengeId: uuid("challenge_id").references(() => challenges.id, { onDelete: "cascade" }),
    /** Only for challenge_result: where they finished. */
    place: integer("place"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => [
    index("notifications_user_created_idx").on(table.userId, table.createdAt),
    uniqueIndex("notifications_user_year_uq").on(table.userId, table.year),
    index("notifications_friendship_idx").on(table.friendshipId),
    index("notifications_like_idx").on(table.likeId),
    index("notifications_comment_idx").on(table.commentId),
    index("notifications_post_idx").on(table.postId),
    index("notifications_comment_like_idx").on(table.commentLikeId),
    index("notifications_challenge_idx").on(table.challengeId),
  ]
);


// ---------------------------------------------------------------------------
// 5. Moderation (user blocking + content reports; required for app-store UGC policy)
// ---------------------------------------------------------------------------
export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    index("user_blocks_blocked_idx").on(table.blockedId),
  ]
);

export const contentReports = pgTable(
  "content_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull().$type<"user" | "post" | "comment" | "challenge">(),
    targetId: uuid("target_id").notNull(),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: text("status").notNull().default("open").$type<"open" | "resolved" | "dismissed">(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [index("content_reports_status_idx").on(table.status, table.createdAt)]
);

/** Codes sent by email. A new account is only created once its code was entered. */
export const emailCodes = pgTable("email_codes", {
  id: uuid("id").primaryKey(),
  kind: text("kind").notNull().$type<"sign_up" | "password_reset">(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  payload: jsonb("payload").$type<Record<string, string> | null>(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const progressPhotos = pgTable(
  "progress_photos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    takenDate: date("taken_date", { mode: "string" }).notNull(),
    pose: text("pose").notNull().default("front").$type<"front" | "side" | "back" | "other">(),
    weightKg: doublePrecision("weight_kg"),
    note: text("note"),
    image: text("image").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("progress_photos_user_date_idx").on(table.userId, table.takenDate)]
);
