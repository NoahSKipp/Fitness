import type { TrainingBreak } from "./breaks";
import type {
  AiProvider,
  ApiKeyScope,
  EquipmentType,
  FoodSource,
  MealSlot,
  MeasurementUnit,
  MuscleGroup,
  PrRecordType,
  RpeMode,
  SetType,
  TrackingType,
  WaterUnit,
  WeightUnit,
} from "@anvil/shared";

export interface DashboardWidgetConfig {
  id: string;
  visible: boolean;
  size?: "half" | "full";
}

export interface User {
  id: string;
  email: string;
  display_name: string;
  username?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  is_admin?: boolean;
  is_private?: boolean;
  share_nutrition?: boolean;
  dashboard_layout?: DashboardWidgetConfig[] | null;
  routine_rotation?: RoutineRotation | null;
  gyms?: string[] | null;
  default_gym?: string | null;
  nutrition_target_mode?: "same" | "split";
  nutrition_profile?: {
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
  } | null;
  auth_provider?: string;
  /** Missing on servers from before 0.51.0 */
  google_connected?: boolean;
  weight_unit: WeightUnit;
  measurement_unit: MeasurementUnit;
  water_unit: WaterUnit;
  rpe_mode: RpeMode;
  default_rest_seconds: number;
  rest_timer_sound: boolean;
  timezone: string;
  app_mode?: "full" | "workout" | "nutrition";
  onboarding_done?: boolean;
  add_burned_calories?: boolean;
  food_region?: string;
  sex?: "male" | "female" | null;
  profile_badges?: string[];
  created_at: string;
  updated_at: string;
}

export interface Exercise {
  id: string;
  user_id: string | null;
  slug: string;
  name: string;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: EquipmentType;
  tracking_type: TrackingType;
  instructions: string | null;
  image_urls?: string[];
  is_custom: boolean;
}

export interface RoutineFolder {
  id: string;
  name: string;
  sort_order: number;
  is_archived: boolean;
}

export interface RoutineSet {
  id?: string;
  set_index: number;
  set_type: SetType;
  target_weight_kg: number | null;
  target_reps: number | null;
  target_reps_min?: number | null;
  target_reps_max?: number | null;
  target_distance_km?: number | null;
  target_duration_seconds?: number | null;
  target_rpe: number | null;
}

export interface RoutineExercise {
  id?: string;
  exercise_id: string;
  exercise_slug?: string;
  exercise_name: string;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: EquipmentType;
  tracking_type: TrackingType;
  image_urls?: string[];
  order_index: number;
  superset_id: number | null;
  rest_seconds: number | null;
  notes: string | null;
  sets: RoutineSet[];
}

export interface Routine {
  id: string;
  folder_id: string | null;
  name: string;
  notes: string | null;
  sort_order: number;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  exercises: RoutineExercise[];
}

export interface PreviousSet {
  set_index: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  distance_km: number | null;
  duration_seconds: number | null;
  rpe: number | null;
}

export interface WorkoutSet {
  id?: string;
  clientId?: string;
  set_index: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  distance_km: number | null;
  duration_seconds: number | null;
  rpe: number | null;
  is_completed: boolean;
  completed_at?: string | null;
  estimated_1rm_kg?: number | null;
  set_volume_kg?: number | null;
}

export interface WorkoutExercise {
  id?: string;
  clientId?: string;
  exercise_id: string;
  exercise_slug?: string;
  exercise_name: string;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: EquipmentType;
  tracking_type: TrackingType;
  image_urls?: string[];
  order_index: number;
  superset_id: number | null;
  rest_seconds: number | null;
  notes: string | null;
  previous_sets: PreviousSet[];
  sets: WorkoutSet[];
}

export interface PersonalRecord {
  id: string;
  exercise_id: string;
  exercise_name?: string;
  workout_id: string;
  workout_set_id: string | null;
  record_type: PrRecordType;
  value: number;
  previous_value: number | null;
  achieved_at: string;
}

export interface HeartRateSample {
  timestamp: string;
  bpm: number;
}

export interface ExerciseTimelineSegment {
  exercise_id: string;
  exercise_name: string;
  primary_muscle?: string;
  start_offset_sec: number;
  end_offset_sec: number;
  sets_count: number;
}

export interface Workout {
  id: string;
  routine_id: string | null;
  routine_name?: string | null;
  title: string;
  description: string | null;
  status: "in_progress" | "completed" | "discarded";
  start_time: string;
  end_time: string | null;
  /** Where it took place. A server before 0.54.2 leaves it out. */
  time_zone?: string | null;
  duration_seconds: number;
  total_volume_kg: number;
  total_sets: number;
  avg_heart_rate_bpm?: number | null;
  max_heart_rate_bpm?: number | null;
  min_heart_rate_bpm?: number | null;
  active_calories_kcal?: number | null;
  wear_device_name?: string | null;
  gym?: string | null;
  hevy_sync_status?: "synced" | "failed" | null;
  hevy_sync_error?: string | null;
  hevy_workout_id?: string | null;
  heart_rate_samples?: HeartRateSample[];
  exercise_timeline?: ExerciseTimelineSegment[];
  personal_records: PersonalRecord[];
  exercises: WorkoutExercise[];
}

export interface FoodItem {
  id: string;
  user_id: string | null;
  source: FoodSource;
  external_id: string | null;
  barcode: string | null;
  name: string;
  brand: string | null;
  serving_size: number;
  serving_unit: string;
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  image_url?: string | null;
  nutriscore_grade?: string | null;
  ingredients_text?: string | null;
  serving_label?: string | null;
  category?: string | null;
  is_favorite: boolean;
}

export interface Recipe {
  id: string;
  name: string;
  description: string | null;
  servings: number;
  calories_per_serving: number;
  protein_per_serving: number;
  carbs_per_serving: number;
  fat_per_serving: number;
  fiber_per_serving: number;
  sugar_per_serving: number;
  sodium_per_serving: number;
  ingredients: Array<{
    id: string;
    food_id: string;
    food_name: string;
    brand: string | null;
    serving_size: number;
    serving_unit: string;
    servings_count: number;
    amount: number | null;
    unit: string | null;
    calories_kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }>;
}

export interface NutritionLogEntry {
  id: string;
  logged_date: string;
  logged_at: string;
  meal_slot: MealSlot;
  entry_type: "food" | "recipe" | "quick_add" | "ai_parsed";
  food_id: string | null;
  recipe_id: string | null;
  name: string;
  brand: string | null;
  quantity: number;
  serving_size: number;
  serving_unit: string;
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  notes: string | null;
}

export interface DayNutrition {
  date: string;
  target_mode?: "same" | "split";
  day_type: "training" | "rest";
  day_type_source: "override" | "auto_workout" | "default";
  burned_calories_kcal?: number;
  target: {
    calories_kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
    water_ml: number;
  };
  totals: {
    calories_kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
    water_ml: number;
  };
  meals: Record<MealSlot, NutritionLogEntry[]>;
  water_logs: Array<{ id: string; amount_ml: number; logged_at: string }>;
}

export interface NutritionGoal {
  day_type: "default" | "training" | "rest";
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  water_ml: number;
}

export interface BodyMetric {
  id: string;
  recorded_date: string;
  recorded_at: string;
  weight_kg: number | null;
  body_fat_pct: number | null;
  chest_cm: number | null;
  waist_cm: number | null;
  hips_cm: number | null;
  bicep_left_cm: number | null;
  bicep_right_cm: number | null;
  thigh_left_cm: number | null;
  thigh_right_cm: number | null;
  calf_cm: number | null;
  shoulders_cm: number | null;
  neck_cm: number | null;
  notes: string | null;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  scopes: ApiKeyScope[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AiSettings {
  is_admin?: boolean;
  /** Missing on older servers, where everyone may use an own key */
  personal_allowed?: boolean;
  has_personal_override?: boolean;
  provider: AiProvider;
  base_url: string | null;
  model: string | null;
  has_api_key: boolean;
  api_key_preview: string | null;
  env_fallback_configured: boolean;
  server_configured?: boolean;
  server_source?: "admin_db" | "env" | "none";
  server_provider?: AiProvider;
  server_model?: string;
  server_base_url?: string | null;
  server_api_key_preview?: string | null;
  effective_provider: AiProvider;
  effective_model: string;
  effective_configured: boolean;
  effective_source?: "user" | "server_admin" | "server_env" | "none";
  updated_at: string | null;
}

export interface HealthConnectDay {
  date: string;
  steps: number;
  active_calories_kcal: number;
  total_calories_kcal: number;
  sleep_minutes: number;
  resting_heart_rate_bpm: number | null;
  avg_heart_rate_bpm?: number | null;
  max_heart_rate_bpm?: number | null;
  distance_meters: number;
  source: string;
  synced_at: string;
}

export interface HealthConnectSummary {
  today: HealthConnectDay | null;
  days: HealthConnectDay[];
  last_synced_at: string | null;
  averages: {
    steps: number;
    active_calories_kcal: number;
    sleep_minutes: number;
    resting_heart_rate_bpm: number | null;
  };
}

export interface SocialUser {
  id: string;
  display_name: string;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  is_private?: boolean;
}

export interface SocialComment {
  id: string;
  content: string;
  created_at: string;
  /** The comment this answers. The fields up to liked_by_me are missing in previews and before server 0.56. */
  parent_id?: string | null;
  /** Who is answered, when that is another reply. */
  reply_to?: string | null;
  like_count?: number;
  liked_by_me?: boolean;
  author: Pick<SocialUser, "id" | "display_name" | "username" | "avatar_url">;
}

export interface SocialPostExercise {
  exercise_id: string;
  name: string;
  primary_muscle: string;
  image_urls: string[];
  sets_count: number;
  best_set_label: string;
  notes?: string | null;
  sets?: Array<{
    set_type: "warmup" | "normal" | "failure" | "dropset" | string;
    weight_kg: number | null;
    reps: number | null;
    distance_km: number | null;
    duration_seconds: number | null;
    rpe: number | null;
    /** Records this set broke. Missing from servers before 0.49.0. */
    prs?: Array<Pick<PersonalRecord, "record_type" | "value">>;
  }>;
  /** Records of the whole exercise (total volume). */
  prs?: Array<Pick<PersonalRecord, "record_type" | "value">>;
}

export interface SocialPost {
  id: string;
  title: string;
  caption: string | null;
  photo_url: string | null;
  /** More than one only for year in review posts, which have no workout. */
  photo_count?: number;
  review_year?: number | null;
  /** Set for posts that announce a break, which have no workout. */
  break?: { start_date: string; end_date: string | null } | null;
  visibility: "friends" | "public" | "private";
  created_at: string;
  author: SocialUser;
  workout: {
    id: string;
    routine_id?: string | null;
    routine_name?: string | null;
    title: string;
    description?: string | null;
    start_time?: string | null;
    duration_seconds: number;
    total_volume_kg: number;
    total_sets: number;
    pr_count: number;
    avg_heart_rate_bpm?: number | null;
    max_heart_rate_bpm?: number | null;
    min_heart_rate_bpm?: number | null;
    active_calories_kcal?: number | null;
    wear_device_name?: string | null;
    gym?: string | null;
    heart_rate_samples?: HeartRateSample[];
    exercise_timeline?: ExerciseTimelineSegment[];
    exercises: SocialPostExercise[];
  } | null;
  like_count: number;
  liked_by_me: boolean;
  reactions?: Record<string, number>;
  my_reaction?: string | null;
  comment_count: number;
  recent_comments: SocialComment[];
}

export interface AppNotification {
  id: string;
  type: "follow" | "follow_request" | "follow_accepted" | "like" | "comment" | "comment_like" | "comment_reply" | "year_review" | "challenge_invite" | "challenge_result";
  created_at: string;
  read: boolean;
  friendship_id: string | null;
  post: { id: string; title: string } | null;
  comment: string | null;
  comment_id?: string | null;
  /** Only for year_review. */
  year?: number | null;
  challenge?: { id: string; title: string } | null;
  /** Only for challenge_result: where you finished. */
  place?: number | null;
  /** Whether you follow this person. */
  following: "accepted" | "pending" | null;
  actor: { id: string; display_name: string; username: string | null; avatar_url: string | null };
}

export interface SocialFriendEntry {
  friendship_id: string;
  user: SocialUser;
}

export interface SocialFollowerEntry extends SocialFriendEntry {
  i_follow_back: boolean;
}

export interface FriendsResponse {
  friends: SocialFriendEntry[];
  following: SocialFriendEntry[];
  followers: SocialFollowerEntry[];
  incoming_requests: SocialFriendEntry[];
  outgoing_requests: SocialFriendEntry[];
  discover: SocialUser[];
}

export interface PublicProfile {
  badges?: Array<{ lift: string; tier: string }>;
  user: SocialUser;
  profile_locked?: boolean;
  break?: TrainingBreak | null;
  stats: {
    total_workouts: number;
    total_volume_kg: number;
    friends_count: number;
    followers_count: number;
    following_count: number;
    weekly_workouts: number;
    weekly_hours: Array<{ week_start: string; hours: number }>;
  };
  lifts?: Array<{ lift: string; best_1rm_kg: number | null; tier: string | null }>;
  follows_you?: boolean;
  incoming_request_id?: string | null;
  friendship_status: "self" | "following" | "pending_outgoing" | "none";
  friendship_id: string | null;
  posts: SocialPost[];
}

export type ReactionId = "like" | "fire" | "strong" | "clap" | "trophy";

export interface ChallengeStanding {
  user_id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
  score: number;
  rank: number;
}

export interface ChallengeSummary {
  id: string;
  title: string;
  /** A ChallengeMetric; a newer server may send others. */
  metric: string;
  visibility: "public" | "private";
  /** Empty: everything counts. */
  exercises: Array<{ id: string; name: string }>;
  goal: number | null;
  start_date: string;
  end_date: string;
  owner: { id: string; display_name: string };
  is_owner: boolean;
  is_member: boolean;
  member_count: number;
  status: "upcoming" | "active" | "finished";
  /** Only for invitations. */
  invited_by?: string;
}

export interface Challenge extends ChallengeSummary {
  /** Only for people who take part. */
  invite_code: string | null;
  standings: ChallengeStanding[];
  my_rank: number | null;
}

export interface RoutineRotation {
  slots: Array<{ routine_id: string | null }>;
  anchor_date: string;
  anchor_index: number;
  reset: { enabled: boolean; type: "weekly" | "idle"; weekday: number; idle_days: number };
}
