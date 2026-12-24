import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Download,
  Dumbbell,
  LayoutDashboard,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { formatDuration } from "@anvil/shared";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "../ui/primitives";
import { usePullToRefresh } from "../../lib/pull-to-refresh";
import { autoSyncHealth } from "../../lib/health-sync";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { checkForAppUpdate } from "../../lib/updater";
import { FEATURES } from "../../lib/build-channel";
import { useModeFlags } from "../../lib/app-mode";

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
      ? "w-7 h-7 text-xs"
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
          "rounded-full object-cover border border-ink/15 bg-raised-hover shrink-0",
          dims,
          className
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        "rounded-full bg-raised-hover border border-ink/10 flex items-center justify-center font-bold text-ink-soft shrink-0",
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
  onOpenNotifications,
  unreadNotifications,
  onOpenUpdateSettings,
  headerAction,
  children,
}: {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onOpenQuickActions: () => void;
  onOpenNotifications: () => void;
  unreadNotifications: number;
  onOpenUpdateSettings?: () => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  const flags = useModeFlags();
  const { workout, sheetOpen, openSheet } = useActiveWorkoutStore();
  const [elapsed, setElapsed] = useState(0);
  const [availableTag, setAvailableTag] = useState<string | null>(null);
  const qc = useQueryClient();
  const { pull, refreshing } = usePullToRefresh(async () => {
    await Promise.allSettled([
      qc.refetchQueries({ type: "active" }),
      autoSyncHealth(qc, true),
    ]);
  }, !(workout && sheetOpen));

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
    if (!FEATURES.inAppApkUpdater) return;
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

  const unreadBadge = unreadNotifications > 0 && (
    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-on-accent tabular-nums">
      {unreadNotifications > 99 ? "99+" : unreadNotifications}
    </span>
  );
  const bellLabel = unreadNotifications > 0 ? `Notifications, ${unreadNotifications} new` : "Notifications";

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
          "relative flex flex-col items-center justify-center gap-1 text-xs font-semibold transition-colors cursor-pointer press",
          active ? "text-ink" : "text-ink-muted"
        )}
      >
        {active && (
          <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-ink" />
        )}
        <Icon className={cn("w-6 h-6 transition-transform duration-300", active ? "text-ink -translate-y-px scale-110" : "")} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-ink/[0.07] bg-canvas">
        <div className="px-3 pt-5 pb-1">
          <button
            type="button"
            onClick={onOpenQuickActions}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover text-on-primary font-semibold text-sm h-10  transition-all active:scale-[0.98] cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Quick Log
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1">
          {DESKTOP_NAV_ITEMS.filter(
            (item) =>
              (item.id !== "nutrition" || flags.nutrition) &&
              ((item.id !== "workout" && item.id !== "social" && item.id !== "analytics") || flags.workouts)
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer",
                  active
                    ? "bg-ink/10 text-ink"
                    : "text-ink-muted hover:text-ink hover:bg-ink/[0.05]"
                )}
              >
                <Icon className={cn("w-4 h-4", active ? "text-ink" : "text-ink-faint")} />
                {item.label}
              </button>
            );
          })}
          {flags.workouts && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={bellLabel}
              className="w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-muted hover:text-ink hover:bg-ink/[0.05] transition-all cursor-pointer"
            >
              <Bell className="w-4 h-4 text-ink-faint" />
              Notifications
              <span className="ml-auto">{unreadBadge}</span>
            </button>
          )}
        </nav>

        {workout && !sheetOpen && (
          <div className="px-3 pb-3">
            <button
              onClick={openSheet}
              className="w-full flex items-center justify-between rounded-xl bg-primary px-3.5 py-3 text-left text-on-primary hover:bg-primary-hover transition-colors cursor-pointer "
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-on-primary/70">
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
          className="border-t border-ink/[0.07] px-4 py-3.5 flex items-center gap-3 text-left hover:bg-ink/[0.04] transition-colors cursor-pointer"
        >
          <UserAvatar name={user?.display_name} avatarUrl={user?.avatar_url} size="sm" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-ink">
              {user?.display_name ?? "Athlete"}
            </div>
            <div className="truncate text-xs text-ink-muted">
              {user?.username ? `@${user.username}` : user?.email}
            </div>
          </div>
        </button>
      </aside>

      {/* Pull-to-refresh indicator */}
      {(pull > 0 || refreshing) && (
        <div
          className="pointer-events-none fixed inset-x-0 z-40 flex justify-center lg:hidden"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 44px)", opacity: Math.min(1, pull / 40) }}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/10 bg-raised shadow-lg">
            <RefreshCw
              className={cn("h-4 w-4 text-ink", refreshing && "animate-spin")}
              style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)` }}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 min-h-screen flex flex-col">
        {/* Mobile Top Brand Header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2 bg-canvas  border-b border-ink/[0.07] safe-pt">
          <span className="font-display text-2xl font-bold text-ink truncate">
            {DESKTOP_NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? ""}
          </span>

          <div className="flex items-center gap-1">
            {headerAction}
            {flags.workouts && (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label={bellLabel}
                className="relative w-9 h-9 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-ink/[0.06] transition-colors cursor-pointer"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadBadge && <span className="absolute right-0 top-0">{unreadBadge}</span>}
              </button>
            )}
            {flags.workouts && <button
              type="button"
              onClick={() => onTabChange("analytics")}
              aria-label="Analytics"
              className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer",
                activeTab === "analytics"
                  ? "bg-ink/10 text-ink"
                  : "text-ink-muted hover:text-ink hover:bg-ink/[0.06]"
              )}
            >
              <BarChart3 className="w-[18px] h-[18px]" />
            </button>}
            <button
              type="button"
              onClick={() => onTabChange("settings")}
              aria-label="Settings & Profile"
              className={cn(
                "flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 border transition-colors cursor-pointer ml-0.5",
                activeTab === "settings"
                  ? "border-ink/40 bg-ink/10"
                  : "border-ink/10 bg-raised hover:border-ink/20"
              )}
            >
              <UserAvatar name={user?.display_name} avatarUrl={user?.avatar_url} size="xs" />
              <Settings className="w-3.5 h-3.5 text-ink-muted" />
            </button>
          </div>
        </header>

        {/* Dismissible In-App Update Banner */}
        {availableTag && (
          <div className="bg-ink/10 border-b border-ink/40 px-4 py-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => (onOpenUpdateSettings ? onOpenUpdateSettings() : onTabChange("settings"))}
              className="flex items-center gap-2 text-xs text-ink-soft hover:text-ink cursor-pointer text-left min-w-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0 text-ink" />
              <span className="truncate">
                Update <strong className="font-mono text-ink">{availableTag}</strong> is available — tap to update in Settings
              </span>
            </button>
            <button
              type="button"
              aria-label="Dismiss update banner"
              onClick={dismissBanner}
              className="p-1 text-ink-muted hover:text-ink cursor-pointer shrink-0"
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
          <div
            key={activeTab}
            className="animate-fade-up"
            style={pull > 0 ? { transform: `translateY(${pull * 0.6}px)`, transition: refreshing ? "transform 0.2s" : undefined } : undefined}
          >
            {children}
          </div>
        </div>
      </main>

      {/* Mobile Active Workout Floating Bar */}
      {workout && !sheetOpen && (
        <div className="lg:hidden fixed bottom-[76px] inset-x-3 z-40">
          <button
            onClick={openSheet}
            className="w-full flex items-center justify-between rounded-xl bg-accent hover:bg-accent-hover px-4 py-3 text-on-accent  active:scale-[0.99] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-on-accent animate-pulse shrink-0" />
              <div className="min-w-0 text-left">
                <div className="truncate text-sm font-semibold">{workout.title}</div>
                <div className="text-xs text-on-accent/70 tabular-nums">
                  {completedSets} sets done
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-xs font-semibold tabular-nums bg-black/25 rounded-md px-2 py-1">
                {formatDuration(elapsed)}
              </span>
              <Play className="w-4 h-4 fill-current" />
            </div>
          </button>
        </div>
      )}

      {/* Mobile Bottom Tab Bar with Raised Center + FAB */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-ink/[0.07] bg-canvas  safe-pb">
        <div className="flex h-16 items-stretch">
          <div className="flex-1 grid grid-flow-col auto-cols-fr items-stretch">
            {renderMobileNavBtn("dashboard", "Home", LayoutDashboard)}
            {flags.nutrition
              ? renderMobileNavBtn("nutrition", "Nutrition", Utensils)
              : renderMobileNavBtn("workout", "Workout", Dumbbell)}
          </div>

          <div className="w-20 shrink-0 flex items-center justify-center relative">
            <button
              type="button"
              onClick={onOpenQuickActions}
              aria-label="Quick actions"
              className="-mt-6 w-14 h-14 rounded-full bg-primary hover:bg-primary-hover text-on-primary border-4 border-canvas  flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-7 h-7 stroke-[2.75]" />
            </button>
          </div>

          <div className="flex-1 grid grid-flow-col auto-cols-fr items-stretch">
            {flags.workouts && flags.nutrition && renderMobileNavBtn("workout", "Workout", Dumbbell)}
            {flags.workouts && !flags.nutrition && renderMobileNavBtn("analytics", "Progress", BarChart3)}
            {flags.workouts
              ? renderMobileNavBtn("social", "Social", Users)
              : renderMobileNavBtn("settings", "Settings", Settings)}
          </div>
        </div>
      </nav>
    </div>
  );
}
