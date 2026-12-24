import type { DashboardWidgetConfig } from "../../lib/types";
import { HEALTH_APP } from "../../lib/platform";

export type DashboardWidgetId =
  | "routine_rotation"
  | "calories_macros"
  | "quick_stats"
  | "start_training"
  | "health_connect"
  | "hydration"
  | "recent_workouts"
  | "body_weight"
  | "weekly_muscle"
  | "recent_prs"
  | "friends_feed";

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  title: string;
  description: string;
  defaultVisible: boolean;
  defaultSize: "half" | "full";
  /** New widgets that existing users should see at the top instead of the end. */
  prepend?: boolean;
}

export const DASHBOARD_WIDGETS: DashboardWidgetMeta[] = [
  {
    id: "routine_rotation",
    title: "Next Up (Routine Rotation)",
    description: "Your routine cycle with rest days. Shows what is next and moves on when you log a workout.",
    defaultVisible: true,
    defaultSize: "full",
    prepend: true,
  },
  {
    id: "calories_macros",
    title: "Calories & Macros",
    description: "Calorie goal ring with protein, carbs, fat and micronutrient bars.",
    defaultVisible: true,
    defaultSize: "full",
  },
  {
    id: "quick_stats",
    title: "Streak & 7-Day Activity",
    description: "Training streak, 7-day workout dots, and quick action shortcuts.",
    defaultVisible: true,
    defaultSize: "full",
  },
  {
    id: "start_training",
    title: "Start Training & Routines",
    description: "Quick-launch cards for your saved workout routines.",
    defaultVisible: true,
    defaultSize: "half",
  },
  {
    id: "health_connect",
    title: `${HEALTH_APP} Activity`,
    description: "Steps, active calories, sleep duration & resting heart rate.",
    defaultVisible: true,
    defaultSize: "half",
  },
  {
    id: "hydration",
    title: "Hydration Tracker",
    description: "Water progress bar with 1-tap +250ml / +500ml logging.",
    defaultVisible: true,
    defaultSize: "half",
  },
  {
    id: "recent_workouts",
    title: "Recent Workouts",
    description: "Latest completed training sessions, volume & PR badges.",
    defaultVisible: true,
    defaultSize: "half",
  },
  {
    id: "body_weight",
    title: "Body Weight & Trend",
    description: "Latest weigh-in, delta vs previous entry & mini sparkline.",
    defaultVisible: true,
    defaultSize: "half",
  },
  {
    id: "weekly_muscle",
    title: "Weekly Muscle Volume",
    description: "Working sets per muscle group over the past 7 days.",
    defaultVisible: false,
    defaultSize: "half",
  },
  {
    id: "recent_prs",
    title: "Recent Personal Records",
    description: "Your latest Heaviest, 1RM, and volume PR milestones.",
    defaultVisible: false,
    defaultSize: "half",
  },
  {
    id: "friends_feed",
    title: "Friends Workout Feed",
    description: "Latest posts and lifts shared by friends on Anvil.",
    defaultVisible: false,
    defaultSize: "full",
  },
];

export const WIDGET_META_MAP: Record<string, DashboardWidgetMeta> = Object.fromEntries(
  DASHBOARD_WIDGETS.map((w) => [w.id, w])
);

export const DEFAULT_DASHBOARD_LAYOUT: DashboardWidgetConfig[] = DASHBOARD_WIDGETS.map((w) => ({
  id: w.id,
  visible: w.defaultVisible,
  size: w.defaultSize,
}));

export function resolveDashboardLayout(
  saved?: DashboardWidgetConfig[] | null
): DashboardWidgetConfig[] {
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_DASHBOARD_LAYOUT.map((w) => ({ ...w }));
  }
  const seen = new Set<string>();
  const merged: DashboardWidgetConfig[] = [];

  for (const item of saved) {
    const meta = WIDGET_META_MAP[item.id];
    if (!meta || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push({
      id: item.id,
      visible: Boolean(item.visible),
      size: item.size === "full" || item.size === "half" ? item.size : meta.defaultSize,
    });
  }

  for (const meta of DASHBOARD_WIDGETS) {
    if (!seen.has(meta.id)) {
      const entry = { id: meta.id, visible: meta.defaultVisible, size: meta.defaultSize };
      if (meta.prepend) merged.unshift(entry);
      else merged.push(entry);
    }
  }

  return merged;
}

export interface DashboardPreset {
  id: "balanced" | "workout" | "nutrition";
  title: string;
  blurb: string;
  /** Widgets shown, in order. Everything else is hidden. */
  show: Array<[DashboardWidgetId, "half" | "full"]>;
}

export const DASHBOARD_PRESETS: DashboardPreset[] = [
  {
    id: "balanced",
    title: "Balanced",
    blurb: "Next up, calories and a bit of everything.",
    show: [
      ["routine_rotation", "full"],
      ["calories_macros", "full"],
      ["quick_stats", "full"],
      ["start_training", "half"],
      ["health_connect", "half"],
      ["hydration", "half"],
      ["recent_workouts", "half"],
      ["body_weight", "half"],
    ],
  },
  {
    id: "workout",
    title: "Workout focus",
    blurb: "Next up, streak, records, muscle volume and friends.",
    show: [
      ["routine_rotation", "full"],
      ["quick_stats", "full"],
      ["start_training", "half"],
      ["recent_workouts", "half"],
      ["weekly_muscle", "half"],
      ["recent_prs", "half"],
      ["friends_feed", "full"],
      ["body_weight", "half"],
    ],
  },
  {
    id: "nutrition",
    title: "Nutrition focus",
    blurb: "Calories, macros, water and body weight first.",
    show: [
      ["calories_macros", "full"],
      ["hydration", "half"],
      ["body_weight", "half"],
      ["health_connect", "half"],
      ["quick_stats", "full"],
      ["routine_rotation", "full"],
    ],
  },
];

export function layoutFromPreset(preset: DashboardPreset): DashboardWidgetConfig[] {
  const shown = new Set<string>(preset.show.map(([id]) => id));
  return [
    ...preset.show.map(([id, size]) => ({ id, visible: true, size })),
    ...DASHBOARD_WIDGETS.filter((w) => !shown.has(w.id)).map((w) => ({ id: w.id, visible: false, size: w.defaultSize })),
  ];
}
