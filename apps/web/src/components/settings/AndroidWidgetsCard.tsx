import { useEffect, useState } from "react";
import { CalendarDays, LayoutGrid, Pin, RefreshCw, Utensils, Zap } from "lucide-react";
import { isNativeAndroid } from "../../lib/platform";
import {
  getAndroidWidgetStatus,
  pinAndroidWidget,
  syncAndroidWidgets,
  type AndroidWidgetStatus,
  type AndroidWidgetType,
} from "../../lib/widgets";
import { useAuthStore } from "../../stores/auth-store";
import { Badge, Button, Card, useToast } from "../ui/primitives";

const WIDGET_ITEMS: Array<{
  type: AndroidWidgetType;
  title: string;
  size: string;
  description: string;
  icon: typeof CalendarDays;
  countKey: "calendarCount" | "nutritionCount" | "quickActionsCount";
}> = [
  {
    type: "calendar",
    title: "Workout Calendar",
    size: "4×2",
    description: "Monthly calendar with blue workout badges, count, duration & total volume.",
    icon: CalendarDays,
    countKey: "calendarCount",
  },
  {
    type: "nutrition",
    title: "Daily Nutrition",
    size: "4×2",
    description: "Live calories, protein, carbs, fat, water progress & quick-add button.",
    icon: Utensils,
    countKey: "nutritionCount",
  },
  {
    type: "quick_actions",
    title: "Quick Actions & Streak",
    size: "4×1",
    description: "Streak summary, remaining kcal & instant + Workout / + Meal buttons.",
    icon: Zap,
    countKey: "quickActionsCount",
  },
];

export function AndroidWidgetsCard() {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const nativeAndroid = isNativeAndroid();

  const [status, setStatus] = useState<AndroidWidgetStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pinning, setPinning] = useState<AndroidWidgetType | null>(null);

  const loadStatus = async () => {
    if (!nativeAndroid) return;
    const s = await getAndroidWidgetStatus();
    if (s) setStatus(s);
  };

  useEffect(() => {
    void loadStatus();
  }, [nativeAndroid]);

  const handleSync = async () => {
    if (!nativeAndroid || !user) return;
    setSyncing(true);
    try {
      const ok = await syncAndroidWidgets(user);
      await loadStatus();
      if (ok) {
        toast("Android widgets updated!", "success");
      } else {
        toast("Widget plugin unavailable — update to latest APK.", "info");
      }
    } finally {
      setSyncing(false);
    }
  };

  const handlePin = async (type: AndroidWidgetType, title: string) => {
    setPinning(type);
    try {
      const res = await pinAndroidWidget(type);
      if (res.requested) {
        toast(`Confirm "${title}" on your home screen`, "success");
      } else if (!res.supported) {
        toast("Long-press your home screen and pick Widgets → Anvil.", "info");
      } else {
        toast("Could not open pin prompt — add manually from launcher.", "info");
      }
      setTimeout(() => void loadStatus(), 1500);
    } finally {
      setPinning(null);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 text-[#0085FF]" />
          <div>
            <h2 className="text-base font-semibold text-white">Android Home Screen Widgets</h2>
            <p className="text-xs text-[#8E8E93]">
              Keep your workout calendar, macros, and quick actions right on your launcher.
            </p>
          </div>
        </div>
        {!nativeAndroid && <Badge tone="neutral">Android App Required</Badge>}
        {nativeAndroid && status && (
          <Badge tone={status.calendarCount + status.nutritionCount + status.quickActionsCount > 0 ? "emerald" : "neutral"}>
            {status.calendarCount + status.nutritionCount + status.quickActionsCount} Active
          </Badge>
        )}
      </div>

      <div className="divide-y divide-white/[0.07] rounded-xl bg-[#0C0C0E] border border-white/[0.06]">
        {WIDGET_ITEMS.map((item) => {
          const Icon = item.icon;
          const count = status?.[item.countKey] ?? 0;
          return (
            <div key={item.type} className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#1C1C1E] border border-white/[0.06] flex items-center justify-center shrink-0 text-[#0085FF]">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white truncate">{item.title}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1C1C1E] text-[#8E8E93]">
                      {item.size}
                    </span>
                    {count > 0 && (
                      <span className="text-[10px] font-medium text-[#34D399]">
                        {count} pinned
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8E8E93] mt-0.5">{item.description}</p>
                </div>
              </div>

              {nativeAndroid && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pinning === item.type}
                  onClick={() => void handlePin(item.type, item.title)}
                  className="shrink-0"
                >
                  <Pin className="w-3.5 h-3.5" />
                  {pinning === item.type ? "..." : "Pin"}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {nativeAndroid && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#6E6E73]">
            {status?.lastUpdatedMs
              ? `Last synced ${new Date(status.lastUpdatedMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : "Auto-syncs on workout & meal updates"}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={syncing}
            onClick={() => void handleSync()}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync Widgets Now"}
          </Button>
        </div>
      )}
    </Card>
  );
}
