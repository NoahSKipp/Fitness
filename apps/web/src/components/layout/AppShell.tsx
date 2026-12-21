import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Download,
  Dumbbell,
  LayoutDashboard,
  Play,
  Plus,
  Settings,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { formatDuration } from "@anvil/shared";
import { cn } from "../ui/primitives";
import { BrandLogo, BrandWordmark } from "../ui/BrandMark";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { checkForAppUpdate } from "../../lib/updater";

export type NavTab = "dashboard" | "nutrition" | "workout" | "social" | "analytics" | "settings";

const UPDATE_CHECK_STORAGE_KEY = "anvil_last_update_check_ts";
const UPDATE_DISMISSED_KEY = "anvil_dismissed_update_tag";
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

const DESKTOP_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "nutrition", label: "Nutrition", icon: Utensils },
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "social", label: "Social", icon: Users },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
];

export function UserAvatar({
  name,
  avatarUrl,
  size = "sm",
  className,
}: {
  name?: string | null;
  avatarUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const dims =
    size === "xs"
      ? "w-7 h-7 text-[10px]"
      : size === "sm"
      ? "w-8 h-8 text-xs"
      : size === "md"
      ? "w-11 h-11 text-sm"
      : "w-16 h-16 text-xl";

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name ?? "Athlete"}
        className={cn(
          "rounded-full object-cover border border-white/15 bg-[#2C2C2E] shrink-0",
          dims,
          className
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        "rounded-full bg-[#2C2C2E] border border-white/10 flex items-center justify-center font-bold text-[#E5E5EA] shrink-0",
        dims,
        className
      )}
    >
      {(name ?? "U").slice(0, 1).toUpperCase()}
    </div>
  );
}

export function AppShell({
  activeTab,
  onTabChange,
  onOpenQuickActions,
  onOpenUpdateSettings,
  headerAction,
  children,
}: {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onOpenQuickActions: () => void;
  onOpenUpdateSettings?: () => void;
  headerAction?: React.ReactNode;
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

  const renderMobileNavBtn = (
    id: NavTab,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => {
    const active = activeTab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onTabChange(id)}
        className={cn(
          "relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer",
          active ? "text-[#0085FF]" : "text-[#8E8E93]"
        )}
      >
        {active && (
          <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#0085FF]" />
        )}
        <Icon className={cn("w-5 h-5", active && "text-[#0085FF]")} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#000000] text-[#F5F5F7] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/[0.07] bg-[#121214]">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/[0.07]">
          <BrandLogo className="w-9 h-9" />
          <BrandWordmark size="md" />
        </div>

        <div className="px-3 pt-4 pb-1">
          <button
            type="button"
            onClick={onOpenQuickActions}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0085FF] hover:bg-[#1A94FF] text-white font-semibold text-sm h-10 shadow-lg shadow-[#0085FF]/20 transition-all active:scale-[0.98] cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Quick Log
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer",
                  active
                    ? "bg-[#0085FF]/15 text-[#0085FF]"
                    : "text-[#8E8E93] hover:text-white hover:bg-white/[0.05]"
                )}
              >
                <Icon className={cn("w-4 h-4", active ? "text-[#0085FF]" : "text-[#71717A]")} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {workout && !sheetOpen && (
          <div className="px-3 pb-3">
            <button
              onClick={openSheet}
              className="w-full flex items-center justify-between rounded-xl bg-[#0085FF] px-3.5 py-3 text-left text-white hover:bg-[#1A94FF] transition-colors cursor-pointer shadow-lg shadow-[#0085FF]/25"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-100">
                  <Activity className="w-3 h-3 animate-pulse" /> Active Workout
                </div>
                <div className="truncate text-sm font-semibold">{workout.title}</div>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums bg-black/25 rounded-md px-2 py-1">
                {formatDuration(elapsed)}
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onTabChange("social")}
          className="border-t border-white/[0.07] px-4 py-3.5 flex items-center gap-3 text-left hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <UserAvatar name={user?.display_name} avatarUrl={user?.avatar_url} size="sm" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">
              {user?.display_name ?? "Athlete"}
            </div>
            <div className="truncate text-[11px] text-[#8E8E93]">
              {user?.username ? `@${user.username}` : user?.email}
            </div>
          </div>
        </button>
      </aside>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 min-h-screen flex flex-col">
        {/* Mobile Top Brand Header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2 bg-[#121214]/95 backdrop-blur-md border-b border-white/[0.07] safe-pt">
          <button
            type="button"
            onClick={() => onTabChange("dashboard")}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <BrandLogo className="w-7 h-7" />
            <BrandWordmark size="sm" />
          </button>

          <div className="flex items-center gap-1">
            {headerAction}
            <button
              type="button"
              onClick={() => onTabChange("analytics")}
              aria-label="Analytics"
              className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer",
                activeTab === "analytics"
                  ? "bg-[#0085FF]/20 text-[#0085FF]"
                  : "text-[#8E8E93] hover:text-white hover:bg-white/[0.06]"
              )}
            >
              <BarChart3 className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => onTabChange("settings")}
              aria-label="Settings & Profile"
              className={cn(
                "flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 border transition-colors cursor-pointer ml-0.5",
                activeTab === "settings"
                  ? "border-[#0085FF] bg-[#0085FF]/15"
                  : "border-white/10 bg-[#1C1C1E] hover:border-white/20"
              )}
            >
              <UserAvatar name={user?.display_name} avatarUrl={user?.avatar_url} size="xs" />
              <Settings className="w-3.5 h-3.5 text-[#8E8E93]" />
            </button>
          </div>
        </header>

        {/* Dismissible In-App Update Banner */}
        {availableTag && (
          <div className="bg-[#0085FF]/15 border-b border-[#0085FF]/35 px-4 py-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => (onOpenUpdateSettings ? onOpenUpdateSettings() : onTabChange("settings"))}
              className="flex items-center gap-2 text-xs text-[#93C5FD] hover:text-white cursor-pointer text-left min-w-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0 text-[#0085FF]" />
              <span className="truncate">
                Update <strong className="font-mono text-white">{availableTag}</strong> is available — tap to update in Settings
              </span>
            </button>
            <button
              type="button"
              aria-label="Dismiss update banner"
              onClick={dismissBanner}
              className="p-1 text-[#8E8E93] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div
          className={cn(
            "flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 sm:pt-5",
            workout && !sheetOpen ? "pb-36 lg:pb-10" : "pb-28 lg:pb-10"
          )}
        >
          {children}
        </div>
      </main>

      {/* Mobile Active Workout Floating Bar */}
      {workout && !sheetOpen && (
        <div className="lg:hidden fixed bottom-[76px] inset-x-3 z-40">
          <button
            onClick={openSheet}
            className="w-full flex items-center justify-between rounded-xl bg-[#0085FF] hover:bg-[#1A94FF] px-4 py-3 text-white shadow-2xl shadow-[#0085FF]/35 active:scale-[0.99] transition-all cursor-pointer"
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

      {/* Mobile Bottom Tab Bar with Raised Center + FAB */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-white/[0.07] bg-[#121214]/95 backdrop-blur-md safe-pb">
        <div className="grid grid-cols-5 h-16 items-stretch">
          {renderMobileNavBtn("dashboard", "Home", LayoutDashboard)}
          {renderMobileNavBtn("nutrition", "Nutrition", Utensils)}

          <div className="flex items-center justify-center relative">
            <button
              type="button"
              onClick={onOpenQuickActions}
              aria-label="Quick actions"
              className="-mt-6 w-14 h-14 rounded-full bg-[#0085FF] hover:bg-[#1A94FF] text-white border-4 border-[#000000] shadow-xl shadow-[#0085FF]/40 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-7 h-7 stroke-[2.75]" />
            </button>
          </div>

          {renderMobileNavBtn("workout", "Workout", Dumbbell)}
          {renderMobileNavBtn("social", "Social", Users)}
        </div>
      </nav>
    </div>
  );
}
