import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Download,
  Dumbbell,
  Flame,
  LayoutDashboard,
  Play,
  Settings,
  Utensils,
  X,
} from "lucide-react";
import { formatDuration } from "@ironspark/shared";
import { cn } from "../ui/primitives";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { checkForAppUpdate } from "../../lib/updater";

export type NavTab = "dashboard" | "nutrition" | "workout" | "analytics" | "settings";

const UPDATE_CHECK_STORAGE_KEY = "ironspark_last_update_check_ts";
const UPDATE_DISMISSED_KEY = "ironspark_dismissed_update_tag";
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "nutrition", label: "Nutrition", icon: Utensils },
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
];

export function AppShell({
  activeTab,
  onTabChange,
  children,
}: {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  children: React.ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  const { workout, sheetOpen, openSheet } = useActiveWorkoutStore();
  const [elapsed, setElapsed] = useState(0);
  const [availableTag, setAvailableTag] = useState<string | null>(null);

  useEffect(() => {
    if (!workout) {
      setElapsed(0);
      return;
    }
    const tick = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - new Date(workout.start_time).getTime()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [workout]);

  // Background GitHub Release update check (throttled to every 6 hours)
  useEffect(() => {
    let cancelled = false;
    try {
      const lastTs = Number(localStorage.getItem(UPDATE_CHECK_STORAGE_KEY) ?? "0");
      if (Date.now() - lastTs < UPDATE_INTERVAL_MS) return;
      localStorage.setItem(UPDATE_CHECK_STORAGE_KEY, String(Date.now()));
    } catch {
      return;
    }
    checkForAppUpdate()
      .then((res) => {
        if (cancelled || !res.updateAvailable) return;
        const dismissed = localStorage.getItem(UPDATE_DISMISSED_KEY);
        if (dismissed !== res.tagName) setAvailableTag(res.tagName);
      })
      .catch(() => {
        // silent offline failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismissBanner = () => {
    if (availableTag) {
      try {
        localStorage.setItem(UPDATE_DISMISSED_KEY, availableTag);
      } catch {
        // ignore
      }
    }
    setAvailableTag(null);
  };

  const completedSets = workout
    ? workout.exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.is_completed).length, 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#F3F4F6] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/[0.08] bg-[#0F141E]">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/[0.06]">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#10B981] flex items-center justify-center shadow-lg shadow-[#2563EB]/20">
            <Flame className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">IronSpark</div>
            <div className="text-[11px] text-[#9CA3AF]">Fitness &amp; Nutrition</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer",
                  active
                    ? "bg-[#2563EB]/15 text-[#60A5FA] shadow-inner"
                    : "text-[#9CA3AF] hover:text-white hover:bg-white/[0.05]"
                )}
              >
                <Icon className={cn("w-4 h-4", active ? "text-[#3B82F6]" : "text-[#6B7280]")} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {workout && !sheetOpen && (
          <div className="px-3 pb-3">
            <button
              onClick={openSheet}
              className="w-full flex items-center justify-between rounded-xl bg-[#2563EB] px-3.5 py-3 text-left text-white hover:bg-[#3B82F6] transition-colors cursor-pointer shadow-lg shadow-[#2563EB]/25"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-100">
                  <Activity className="w-3 h-3 animate-pulse" /> Active Workout
                </div>
                <div className="truncate text-sm font-semibold">{workout.title}</div>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums bg-black/20 rounded-md px-2 py-1">
                {formatDuration(elapsed)}
              </span>
            </button>
          </div>
        )}

        <div className="border-t border-white/[0.06] px-4 py-3.5 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-[#1A2230] border border-white/10 flex items-center justify-center text-xs font-bold text-[#60A5FA]">
            {(user?.display_name ?? "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">
              {user?.display_name ?? "Athlete"}
            </div>
            <div className="truncate text-[11px] text-[#6B7280]">{user?.email}</div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 min-h-screen flex flex-col">
        {/* Mobile Top Brand Header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-[#0B0E14]/90 backdrop-blur-md border-b border-white/[0.06] safe-pt">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#10B981] flex items-center justify-center">
              <Flame className="w-4 h-4 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white">IronSpark</span>
          </div>
          <span className="text-xs font-medium text-[#9CA3AF] capitalize">{activeTab}</span>
        </header>

        {/* Dismissible In-App Update Banner */}
        {availableTag && (
          <div className="bg-[#2563EB]/15 border-b border-[#3B82F6]/30 px-4 py-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onTabChange("settings")}
              className="flex items-center gap-2 text-xs text-[#93C5FD] hover:text-white cursor-pointer text-left min-w-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0 text-[#60A5FA]" />
              <span className="truncate">
                Update <strong className="font-mono text-white">{availableTag}</strong> is available — tap to update in Settings
              </span>
            </button>
            <button
              type="button"
              aria-label="Dismiss update banner"
              onClick={dismissBanner}
              className="p-1 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div
          className={cn(
            "flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6",
            workout && !sheetOpen ? "pb-36 lg:pb-10" : "pb-24 lg:pb-10"
          )}
        >
          {children}
        </div>
      </main>

      {/* Mobile Active Workout Floating Bar */}
      {workout && !sheetOpen && (
        <div className="lg:hidden fixed bottom-16 inset-x-3 z-40">
          <button
            onClick={openSheet}
            className="w-full flex items-center justify-between rounded-xl bg-[#2563EB] px-4 py-3 text-white shadow-2xl shadow-[#2563EB]/40 active:scale-[0.99] transition-transform cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse shrink-0" />
              <div className="min-w-0 text-left">
                <div className="truncate text-sm font-semibold">{workout.title}</div>
                <div className="text-[11px] text-blue-100 tabular-nums">
                  {completedSets} sets done
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-xs font-semibold tabular-nums bg-black/25 rounded-md px-2 py-1">
                {formatDuration(elapsed)}
              </span>
              <Play className="w-4 h-4 fill-white" />
            </div>
          </button>
        </div>
      )}

      {/* Mobile Bottom Tab Navigation with Hevy-style top active accent bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-white/[0.08] bg-[#0F141E]/95 backdrop-blur-md safe-pb">
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer",
                  active ? "text-[#60A5FA]" : "text-[#6B7280]"
                )}
              >
                {active && (
                  <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#3B82F6]" />
                )}
                <Icon className={cn("w-5 h-5", active && "text-[#3B82F6]")} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
