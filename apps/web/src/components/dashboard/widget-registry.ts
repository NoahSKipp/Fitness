import type { DashboardWidgetConfig } from "../../lib/types";

export type DashboardWidgetId =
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
}

export const DASHBOARD_WIDGETS: DashboardWidgetMeta[] = [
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
    title: "Health Connect Activity",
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
      merged.push({
        id: meta.id,
        visible: meta.defaultVisible,
        size: meta.defaultSize,
      });
    }
  }

  return merged;
}
