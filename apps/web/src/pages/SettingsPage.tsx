import React, { useEffect, useMemo, useState } from "react";
import { PhoneNotificationsRow } from "../components/notifications/PhoneNotificationsRow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Mail,
  Flag,
  ArrowLeft,
  ArrowUpDown,
  Calculator,
  ChevronDown,
  ChevronRight,
  Copy,
  Dumbbell,
  ExternalLink,
  HeartPulse,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Plus,
  Pause,
  Palette,
  Ruler,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  User as UserIcon,
  Utensils,
  Watch,
} from "lucide-react";
import { API_KEY_SCOPES, type AiProvider, type ApiKeyScope } from "@anvil/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../lib/api";
import { triggerAnvilBack, useBackHandler } from "../lib/back-navigation";
import {
  APP_VERSION,
  getPublicBaseUrl,
  HEALTH_APP,
  isNativeApp,
  isNativeIos,
  resolveApiUrl,
} from "../lib/platform";
import type { AiSettings, ApiKeyItem, NutritionGoal } from "../lib/types";
import { getConnectedWearNodes, isWearSyncSupported } from "../lib/wear-sync";
import { useWorkoutPrefs } from "../lib/workout-prefs";
import { useAuthStore } from "../stores/auth-store";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import {
  Badge,
  Button,
  Card,
  Toggle,
  Input,
  Label,
  Modal,
  PageHeader,
  SegmentedTabs,
  SelectNative,
  Textarea,
  cn,
  useToast,
} from "../components/ui/primitives";
import { HevyImportExportCard } from "../components/settings/HevyImportExportCard";
import { HevyCrosspostCard } from "../components/settings/HevyCrosspostCard";
import { HealthConnectCard } from "../components/settings/HealthConnectCard";
import { WearOsCard } from "../components/settings/WearOsCard";
import { BreakCard } from "../components/settings/BreakCard";
import { breakDay, useMyBreak } from "../lib/breaks";
import { PrivacyLegalCard } from "../components/settings/PrivacyLegalCard";
import { FOOD_REGIONS, type FoodRegionId } from "@anvil/shared";
import { APP_MODES, useModeFlags } from "../lib/app-mode";
import { FEATURES } from "../lib/build-channel";
import { AndroidWidgetsCard } from "../components/settings/AndroidWidgetsCard";
import { AppUpdateCard } from "../components/settings/AppUpdateCard";
import { AppearanceCard } from "../components/settings/AppearanceCard";
import { useAppearance } from "../lib/appearance";
import { AccountSecurityRow } from "../components/settings/AccountSecurityRow";
import { GoogleAccountRow } from "../components/settings/GoogleAccountRow";
import { EmailCard } from "../components/settings/EmailCard";
import { ModerationCard } from "../components/settings/ModerationCard";
import { SignInMethodsCard } from "../components/settings/SignInMethodsCard";
import { FoodDatabasesCard, FoodProvidersCard } from "../components/settings/FoodDatabasesCard";
import { AvatarUploader } from "../components/social/AvatarUploader";
import { NutritionTargetCalculatorModal } from "../components/nutrition/NutritionTargetCalculatorModal";

export type SettingsSectionId =
  | "profile"
  | "mode"
  | "privacy"
  | "break"
  | "workouts"
  | "appearance"
  | "units"
  | "nutrition"
  | "ai"
  | "wear"
  | "health"
  | "widgets"
  | "data"
  | "hevy"
  | "api"
  | "updates"
  | "legal"
  | "signin"
  | "mail"
  | "moderation";

interface MenuItem {
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  hint?: string;
}

interface MenuGroup {
  title: string;
  items: MenuItem[];
}

const SECTION_TITLES: Record<SettingsSectionId, string> = {
  profile: "Profile",
  mode: "What I Track",
  privacy: "Privacy & Social",
  break: "Take a Break",
  workouts: "Workouts",
  appearance: "Appearance",
  units: "Units",
  nutrition: "Nutrition Targets",
  ai: "AI Meal Parser",
  wear: "Wear OS Companion",
  health: HEALTH_APP,
  widgets: "Home Screen Widgets",
  data: "Export & Import Data",
  hevy: "Hevy Crosspost",
  api: "API Keys & Developer",
  updates: FEATURES.inAppApkUpdater ? "App Updates & Server" : "Server & About",
  legal: "Privacy & Legal",
  signin: "Sign-in & Registration",
  mail: "Email",
  moderation: "Reports & Accounts",
};

const REST_PRESETS = [60, 90, 120, 180];

export function SettingsPage({
  initialSection,
  onInitialSectionConsumed,
}: {
  initialSection?: SettingsSectionId | null;
  onInitialSectionConsumed?: () => void;
}) {
  const { user, updatePreferences, logout } = useAuthStore();
  const clearWorkoutLocal = useActiveWorkoutStore((s) => s.clearLocal);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const appearance = useAppearance();
  const modeNow = useModeFlags().mode;
  const myBreak = useMyBreak().data?.break ?? undefined;

  const [activeSection, setActiveSection] = useState<SettingsSectionId | null>(
    initialSection ?? null
  );

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      onInitialSectionConsumed?.();
    }
  }, [initialSection, onInitialSectionConsumed]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeSection]);

  // Android / hardware back closes an open settings sub-page before leaving Settings
  useBackHandler(activeSection !== null, () => {
    setActiveSection(null);
    return true;
  });

  // Profile Draft State
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatar_url ?? null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.display_name ?? "");
      setUsername(user.username ?? "");
      setBio(user.bio ?? "");
      setAvatarUrl(user.avatar_url ?? null);
    }
  }, [user]);

  // Workout Draft State
  const [defaultRest, setDefaultRest] = useState(String(user?.default_rest_seconds ?? 90));
  useEffect(() => {
    if (user?.default_rest_seconds != null) {
      setDefaultRest(String(user.default_rest_seconds));
    }
  }, [user?.default_rest_seconds]);

  const { data: reportData } = useQuery({
    queryKey: ["admin-moderation", "reports"],
    queryFn: () => apiGet<{ items: unknown[] }>("/api/v1/admin/moderation/reports"),
    enabled: Boolean(user?.is_admin),
  });
  const openReports = reportData?.items.length ?? 0;

  // Subtle Wear OS status hint on menu row
  const [wearSummary, setWearSummary] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!isWearSyncSupported()) return;
    let cancelled = false;
    void getConnectedWearNodes()
      .then((nodes) => {
        if (cancelled) return;
        if (nodes.length === 0) {
          setWearSummary("Not paired");
        } else if (nodes.some((n) => n.hasAnvilApp)) {
          setWearSummary("Ready");
        } else {
          setWearSummary("Install app");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Nutrition Targets
  const targetMode: "same" | "split" = user?.nutrition_target_mode ?? "split";
  const [targetCalcOpen, setTargetCalcOpen] = useState(false);
  const { prefs: workoutUiPrefs, update: updateWorkoutUiPref } = useWorkoutPrefs();
  const { data: goalsData } = useQuery({
    queryKey: ["nutrition", "goals"],
    queryFn: () => apiGet<{ goals: NutritionGoal[] }>("/api/v1/nutrition/goals"),
  });
  const [goalsDraft, setGoalsDraft] = useState<NutritionGoal[]>([]);
  useEffect(() => {
    if (goalsData?.goals?.length) {
      const order = ["default", "training", "rest"];
      const sorted = goalsData.goals
        .slice()
        .sort((a, b) => order.indexOf(a.day_type) - order.indexOf(b.day_type));
      setGoalsDraft(sorted);
    }
  }, [goalsData]);

  // AI Settings (Server Admin + Personal Override)
  const { data: aiData } = useQuery({
    queryKey: ["settings", "ai"],
    queryFn: () => apiGet<AiSettings>("/api/v1/settings/ai"),
  });
  const [srvProvider, setSrvProvider] = useState<AiProvider>("gemini");
  const [srvBaseUrl, setSrvBaseUrl] = useState("");
  const [srvModel, setSrvModel] = useState("");
  const [srvApiKey, setSrvApiKey] = useState("");

  const [aiProvider, setAiProvider] = useState<AiProvider>("gemini");
  const [aiBaseUrl, setAiBaseUrl] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [aiApiKey, setAiApiKey] = useState("");
  const [showPersonalOverride, setShowPersonalOverride] = useState(false);

  useEffect(() => {
    if (aiData) {
      setAiProvider(aiData.provider);
      setAiBaseUrl(aiData.base_url ?? "");
      setAiModel(aiData.model ?? "");
      if (aiData.server_provider) setSrvProvider(aiData.server_provider);
      setSrvBaseUrl(aiData.server_base_url ?? "");
      setSrvModel(aiData.server_source === "admin_db" ? aiData.server_model ?? "" : "");
      if (aiData.has_personal_override) setShowPersonalOverride(true);
    }
  }, [aiData]);

  // Scoped API Keys
  const { data: keysData } = useQuery({
    queryKey: ["api-keys"],
    queryFn: () => apiGet<{ keys: ApiKeyItem[] }>("/api/v1/api-keys"),
  });
  const [newKeyName, setNewKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
    "nutrition:read",
    "workouts:read",
    "routines:write",
    "analytics:read",
  ]);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const activeKeyCount = useMemo(
    () => (keysData?.keys ?? []).filter((k) => !k.revoked_at).length,
    [keysData]
  );

  // Instant preference update helper
  const patchPreference = async (
    patch: Parameters<typeof updatePreferences>[0],
    successMessage: string
  ) => {
    try {
      await updatePreferences(patch);
      toast(successMessage, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save preference", "error");
    }
  };

  const handleSetTargetMode = async (mode: "same" | "split") => {
    if (mode === targetMode) return;
    try {
      await updatePreferences({ nutrition_target_mode: mode });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        mode === "same"
          ? "Using the same daily nutrition target for all days"
          : "Using separate training & rest day targets",
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update target mode", "error");
    }
  };

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      updatePreferences({
        display_name: displayName.trim() || user?.display_name,
        username: username.trim() || undefined,
        bio: bio.trim() || null,
        avatar_url: avatarUrl,
      }),
    onSuccess: () => toast("Profile saved!", "success"),
    onError: (err: Error) => toast(err.message, "error"),
  });

  const saveRestTimerMutation = useMutation({
    mutationFn: (seconds: number) =>
      updatePreferences({
        default_rest_seconds: Math.max(5, Math.min(900, Math.round(seconds) || 90)),
      }),
    onSuccess: (updated) => {
      setDefaultRest(String(updated.default_rest_seconds));
      toast(`Default rest timer set to ${updated.default_rest_seconds}s`, "success");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const saveGoalsMutation = useMutation({
    mutationFn: () => apiPut("/api/v1/nutrition/goals", { goals: goalsDraft }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast("Nutrition targets updated!", "success");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const saveServerAiMutation = useMutation({
    mutationFn: (opts?: { clear?: boolean }) =>
      apiPut(
        "/api/v1/settings/server/ai",
        opts?.clear
          ? { provider: srvProvider, use_server_default: true }
          : {
              provider: srvProvider,
              base_url: srvBaseUrl.trim() || null,
              model: srvModel.trim() || null,
              api_key: srvApiKey.trim() || undefined,
            }
      ),
    onSuccess: (_, opts) => {
      setSrvApiKey("");
      queryClient.invalidateQueries({ queryKey: ["settings", "ai"] });
      toast(
        opts?.clear ? "Cleared server AI override." : "Server-wide AI settings saved!",
        "success"
      );
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  // Administrators always, others unless it was switched off
  const personalAi = Boolean(user?.is_admin) || aiData?.personal_allowed !== false;
  const personalAiMutation = useMutation({
    mutationFn: (allowed: boolean) => apiPut<AiSettings>("/api/v1/settings/server/ai/personal", { allowed }),
    onSuccess: (data) => {
      queryClient.setQueryData(["settings", "ai"], data);
      toast(data.personal_allowed ? "Users can use their own AI key" : "Everyone uses the server's AI now", "success");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const saveAiMutation = useMutation({
    mutationFn: (opts?: { reset?: boolean }) =>
      apiPut(
        "/api/v1/settings/ai",
        opts?.reset
          ? { provider: aiProvider, use_server_default: true }
          : {
              provider: aiProvider,
              base_url: aiBaseUrl.trim() || null,
              model: aiModel.trim() || null,
              api_key: aiApiKey.trim() || undefined,
            }
      ),
    onSuccess: (_, opts) => {
      setAiApiKey("");
      queryClient.invalidateQueries({ queryKey: ["settings", "ai"] });
      toast(
        opts?.reset ? "Reset to server-wide AI default!" : "Personal AI override saved!",
        "success"
      );
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      apiPost<{ key: string }>("/api/v1/api-keys", {
        name: newKeyName.trim(),
        scopes: selectedScopes,
      }),
    onSuccess: (res) => {
      setRevealedKey(res.key);
      setNewKeyName("");
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const menuGroups: MenuGroup[] = useMemo(
    () => [
      {
        title: "Account",
        items: [
          {
            id: "profile",
            label: "Profile",
            icon: UserIcon,
            hint: user?.username ? `@${user.username}` : user?.display_name,
          },
          {
            id: "mode",
            label: "What I Track",
            icon: Dumbbell,
            hint: APP_MODES.find((m) => m.id === modeNow)?.title,
          },
          {
            id: "privacy",
            label: "Privacy & Social",
            icon: Shield,
            hint: user?.is_private ? "Private" : "Public",
          },
          {
            id: "break",
            label: "Take a Break",
            icon: Pause,
            hint: myBreak && (myBreak.status === "upcoming" ? "Planned" : myBreak.end_date ? `Until ${breakDay(myBreak.end_date)}` : "On a break"),
          },
        ],
      },
      {
        title: "Preferences",
        items: [
          {
            id: "workouts",
            label: "Workouts",
            icon: Dumbbell,
            hint: `${user?.default_rest_seconds ?? 90}s · ${(user?.rpe_mode ?? "rpe").toUpperCase()}`,
          },
          {
            id: "appearance",
            label: "Appearance",
            icon: Palette,
            hint: { system: "System", dark: "Dark", light: "Light" }[appearance.mode],
          },
          {
            id: "units",
            label: "Units",
            icon: Ruler,
            hint: `${user?.weight_unit ?? "kg"} · ${user?.measurement_unit ?? "cm"} · ${user?.water_unit ?? "ml"}`,
          },
          {
            id: "nutrition",
            label: "Nutrition Targets",
            icon: Utensils,
            hint: targetMode === "same" ? "All Days" : "Split",
          },
          {
            id: "ai",
            label: "AI Meal Parser",
            icon: Sparkles,
            hint: aiData?.effective_configured ? aiData.effective_provider : "Not set",
          },
        ],
      },
      {
        title: "Devices & Integrations",
        items: [
          {
            id: "wear",
            label: "Wear OS Companion",
            icon: Watch,
            hint: isWearSyncSupported() ? wearSummary : "Android",
          },
          {
            id: "health",
            label: HEALTH_APP,
            icon: HeartPulse,
            hint: isNativeApp() ? "Sync" : "Phone app",
          },
          {
            id: "widgets",
            label: "Home Screen Widgets",
            icon: LayoutGrid,
            hint: "3 widgets",
          },
        ],
      },
      {
        title: "Data & App",
        items: [
          {
            id: "data",
            label: "Export & Import Data",
            icon: ArrowUpDown,
          },
          {
            id: "hevy",
            label: "Hevy Crosspost",
            icon: RefreshCw,
          },
          {
            id: "api",
            label: "API Keys & Developer",
            icon: KeyRound,
            hint: activeKeyCount > 0 ? `${activeKeyCount} active` : undefined,
          },
          {
            id: "legal",
            label: "Privacy & Legal",
            icon: Shield,
          },
          {
            id: "updates",
            label: FEATURES.inAppApkUpdater ? "App Updates & Server" : "Server & About",
            icon: Smartphone,
            hint: `v${APP_VERSION}`,
          },
        ],
      },
      ...(user?.is_admin
        ? [{ title: "Server Admin", items: [
            { id: "moderation" as const, label: "Reports & Accounts", icon: Flag, hint: openReports > 0 ? `${openReports} open` : undefined },
            { id: "signin" as const, label: "Sign-in & Registration", icon: KeyRound },
            { id: "mail" as const, label: "Email", icon: Mail },
          ] }]
        : []),
    ],
    [user, targetMode, aiData, wearSummary, activeKeyCount, openReports, myBreak]
  );

  const modeFlags = useModeFlags();
  const hiddenByMode = new Set<SettingsSectionId>([
    // Wear OS watches pair with Android phones only
    ...(isNativeIos() ? (["wear"] as const) : []),
    ...(modeFlags.nutrition ? [] : (["nutrition", "ai"] as SettingsSectionId[])),
    ...(modeFlags.workouts ? [] : (["workouts", "wear", "break"] as SettingsSectionId[])),
  ]);
  const visibleMenuGroups = menuGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => !hiddenByMode.has(i.id)) }))
    .filter((g) => g.items.length > 0);

  // Desktop always shows a panel; mobile starts on root menu when activeSection === null
  const desktopSection: SettingsSectionId = activeSection ?? "profile";

  const renderSignOut = async () => {
    clearWorkoutLocal();
    await logout();
  };

  const renderMenu = () => (
    <div className="space-y-5">
      {visibleMenuGroups.map((group) => (
        <section key={group.title} className="space-y-2">
          <h2 className="px-1 sm:px-0 text-lg font-bold tracking-tight text-ink">
            {group.title}
          </h2>
          <div className="-mx-4 sm:mx-0 bg-surface divide-y divide-ink/[0.07] border-y border-ink/[0.07] sm:rounded-2xl sm:border sm:border-ink/[0.07] overflow-hidden">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isDesktopSelected = desktopSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={cn(
                    "w-full flex items-center gap-4 px-4 min-h-[56px] py-3.5 text-left transition-colors cursor-pointer hover:bg-ink/[0.04] active:bg-ink/[0.07]",
                    isDesktopSelected && "lg:bg-ink/10"
                  )}
                >
                  <Icon
                    className={cn(
                      "w-[21px] h-[21px] shrink-0 stroke-[1.75] transition-colors",
                      isDesktopSelected ? "text-ink-soft lg:text-ink" : "text-ink-soft"
                    )}
                  />
                  <span
                    className={cn(
                      "flex-1 text-base font-medium truncate",
                      isDesktopSelected ? "text-ink lg:text-ink lg:font-medium" : "text-ink"
                    )}
                  >
                    {item.label}
                  </span>
                  {item.hint && (
                    <span className="text-xs text-ink-muted truncate max-w-[120px] shrink-0">
                      {item.hint}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-ink-faint shrink-0" />
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {/* Sign Out */}
      <div className="pt-1">
        <div className="-mx-4 sm:mx-0 bg-surface border-y border-ink/[0.07] sm:rounded-2xl sm:border sm:border-ink/[0.07] overflow-hidden">
          <button
            type="button"
            onClick={() => void renderSignOut()}
            className="w-full flex items-center gap-4 px-4 min-h-[54px] py-3 text-left transition-colors cursor-pointer hover:bg-danger/10 active:bg-danger/15"
          >
            <LogOut className="w-[21px] h-[21px] text-danger shrink-0 stroke-[1.75]" />
            <span className="flex-1 text-sm font-medium text-danger">Sign Out</span>
          </button>
        </div>
        <div className="text-center text-xs font-mono text-ink-faint pt-4 pb-1">
          Anvil v{APP_VERSION}
        </div>
      </div>
    </div>
  );

  const renderSectionContent = (section: SettingsSectionId) => {
    switch (section) {
      case "signin":
        return user?.is_admin ? <SignInMethodsCard /> : null;

      case "mail":
        return user?.is_admin ? <EmailCard /> : null;

      case "moderation":
        return user?.is_admin ? <ModerationCard /> : null;

      case "profile":
        return (
          <Card className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">Profile</h2>
                <p className="text-xs text-ink-muted">
                  How you appear on your workouts, profile, and social feed.
                </p>
              </div>
              {user?.is_admin && (
                <Badge tone="blue">
                  <Shield className="w-3 h-3" /> Server Admin
                </Badge>
              )}
            </div>

            <AvatarUploader
              name={displayName || user?.display_name}
              value={avatarUrl}
              onChange={(url) => setAvatarUrl(url)}
              size="md"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label>Display Name</Label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div>
                <Label>Username (@handle)</Label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="athlete_name"
                />
              </div>
              <div>
                <Label>Sex (for strength rank standards)</Label>
                <SelectNative
                  value={user?.sex ?? ""}
                  onChange={(e) =>
                    void patchPreference(
                      { sex: (e.target.value || null) as "male" | "female" | null },
                      "Saved. Strength ranks use this to pick the standards."
                    )
                  }
                >
                  <option value="">Not set</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </SelectNative>
                <p className="text-xs text-ink-faint mt-1">Only used to calculate your lift ranks and badges.</p>
              </div>
              <div className="sm:col-span-2">
                <Label>Profile Bio</Label>
                <Textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Training goals, split, or favorite lift..."
                />
              </div>
            </div>

            <GoogleAccountRow className="pt-4 border-t border-ink/[0.06]" />
            <AccountSecurityRow className="pt-4 border-t border-ink/[0.06]" />

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-ink/[0.06]">
              <span className="text-xs text-ink-faint truncate">{user?.email}</span>
              <Button
                size="sm"
                onClick={() => saveProfileMutation.mutate()}
                disabled={saveProfileMutation.isPending}
              >
                {saveProfileMutation.isPending ? "Saving..." : "Save Profile"}
              </Button>
            </div>
          </Card>
        );

      case "break":
        return <BreakCard />;

      case "privacy":
        return (
          <Card className="overflow-hidden divide-y divide-ink/[0.07]">
            <div className="p-5 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-ink/10 text-ink-soft flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Private Profile</div>
                  <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                    Default all newly logged workouts to private and hide your profile and feed posts from non-friends.
                  </p>
                </div>
              </div>
              <Toggle
                checked={Boolean(user?.is_private)}
                onChange={(checked) =>
                  void patchPreference(
                    { is_private: checked },
                    checked ? "Profile set to private" : "Profile set to public"
                  )
                }
                ariaLabel="Private profile"
              />
            </div>

            <div className="p-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Share my nutrition with friends</div>
                <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                  Friends are people you follow who also follow you. They can see what you log each day: meals, calories and macros. On for new accounts.
                </p>
              </div>
              <Toggle
                checked={Boolean(user?.share_nutrition)}
                onChange={(checked) =>
                  void patchPreference(
                    { share_nutrition: checked },
                    checked ? "Your friends can see your nutrition" : "Nutrition is private again"
                  )
                }
                ariaLabel="Share nutrition with friends"
              />
            </div>

            <PhoneNotificationsRow className="p-5" />

            <div className="p-5 bg-well/60 text-xs text-ink-muted space-y-2 leading-relaxed">
              <div className="font-semibold text-ink-soft">How privacy works on Anvil</div>
              <ul className="list-disc pl-4 space-y-1">
                <li>You can still toggle visibility individually when finishing any workout.</li>
                <li>Private workouts never appear in the public feed and stay visible only to you.</li>
                <li>Accepted friends can still view your shared workouts if you choose to post them.</li>
              </ul>
            </div>
          </Card>
        );

      case "workouts":
        return (
          <Card className="overflow-hidden divide-y divide-ink/[0.07]">
            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">Track RPE / RIR</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Show an effort column on every set. Off by default.
                </p>
              </div>
              <Toggle
                checked={workoutUiPrefs.showRpe}
                onChange={(next) => updateWorkoutUiPref("showRpe", next)}
                ariaLabel="Track RPE or RIR"
              />
            </div>
            <div className="p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Effort Scale</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Choose whether sets track RPE (Rate of Perceived Exertion) or RIR (Reps in Reserve).
                </p>
              </div>
              <SegmentedTabs
                items={[
                  { id: "rpe", label: "RPE (6–10)" },
                  { id: "rir", label: "RIR (0–4)" },
                ]}
                value={user?.rpe_mode ?? "rpe"}
                onChange={(mode) => {
                  if (mode === (user?.rpe_mode ?? "rpe")) return;
                  void patchPreference(
                    { rpe_mode: mode },
                    `Effort scale set to ${mode.toUpperCase()}`
                  );
                }}
              />
            </div>

            <div className="p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Default Rest Timer</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Used for exercises without a custom rest timer set in the routine.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REST_PRESETS.map((sec) => {
                  const active = Number(defaultRest) === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setDefaultRest(String(sec));
                        saveRestTimerMutation.mutate(sec);
                      }}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-xs font-mono border cursor-pointer transition-colors",
                        active
                          ? "bg-ink/10 border-ink/40 text-ink-soft"
                          : "bg-raised border-ink/[0.08] text-ink-muted hover:text-ink"
                      )}
                    >
                      {sec}s
                    </button>
                  );
                })}
              </div>
              <form
                className="flex gap-2 max-w-xs"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveRestTimerMutation.mutate(Number(defaultRest) || 90);
                }}
              >
                <Input
                  type="number"
                  min={5}
                  max={900}
                  value={defaultRest}
                  onChange={(e) => setDefaultRest(e.target.value)}
                  className="font-code"
                />
                <Button
                  type="submit"
                  size="md"
                  variant="secondary"
                  disabled={saveRestTimerMutation.isPending}
                >
                  Save
                </Button>
              </form>
            </div>

            <div className="p-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Rest Timer Sound</div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Play an audio chime when your rest timer reaches zero.
                </p>
              </div>
              <Toggle
                checked={user?.rest_timer_sound ?? true}
                onChange={(checked) =>
                  void patchPreference(
                    { rest_timer_sound: checked },
                    checked ? "Rest timer chime enabled" : "Rest timer chime muted"
                  )
                }
                ariaLabel="Rest timer sound"
              />
            </div>
          </Card>
        );

      case "mode":
        return (
          <Card className="p-5 space-y-3">
            <p className="text-sm text-ink-muted">
              Choose which parts of Anvil you see. Your data is never deleted when you switch.
            </p>
            <div className="space-y-2.5" role="radiogroup" aria-label="What I track">
              {APP_MODES.map((m) => {
                const selected = modeNow === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      if (!selected) void patchPreference({ app_mode: m.id }, `Now tracking: ${m.title}`);
                    }}
                    className={cn(
                      "press w-full rounded-2xl border p-4 text-left cursor-pointer transition-colors",
                      selected
                        ? "border-ink/40 bg-ink/10"
                        : "border-ink/[0.08] bg-well hover:border-ink/20"
                    )}
                  >
                    <span className="block text-base font-semibold text-ink">{m.title}</span>
                    <span className="block text-sm text-ink-muted">{m.blurb}</span>
                  </button>
                );
              })}
            </div>
          </Card>
        );

      case "appearance":
        return <AppearanceCard />;

      case "units":
        return (
          <Card className="overflow-hidden divide-y divide-ink/[0.07]">
            <div className="p-5 space-y-2.5">
              <div>
                <h2 className="text-sm font-semibold text-ink">Weight</h2>
                <p className="text-xs text-ink-muted">
                  Applies to workouts, plates, volume totals, and body weight.
                </p>
              </div>
              <SegmentedTabs
                items={[
                  { id: "kg", label: "Kilograms (kg)" },
                  { id: "lb", label: "Pounds (lb)" },
                ]}
                value={user?.weight_unit ?? "kg"}
                onChange={(u) => {
                  if (u === (user?.weight_unit ?? "kg")) return;
                  void patchPreference({ weight_unit: u }, `Weight unit set to ${u}`);
                }}
              />
            </div>

            <div className="p-5 space-y-2.5">
              <div>
                <h2 className="text-sm font-semibold text-ink">Body Measurements</h2>
                <p className="text-xs text-ink-muted">
                  Used for circumference and body progress tracking.
                </p>
              </div>
              <SegmentedTabs
                items={[
                  { id: "cm", label: "Centimeters (cm)" },
                  { id: "in", label: "Inches (in)" },
                ]}
                value={user?.measurement_unit ?? "cm"}
                onChange={(u) => {
                  if (u === (user?.measurement_unit ?? "cm")) return;
                  void patchPreference({ measurement_unit: u }, `Measurements set to ${u}`);
                }}
              />
            </div>

            <div className="p-5 space-y-2.5">
              <div>
                <h2 className="text-sm font-semibold text-ink">Hydration</h2>
                <p className="text-xs text-ink-muted">
                  Displayed on daily water tracking and quick-log buttons.
                </p>
              </div>
              <SegmentedTabs
                items={[
                  { id: "ml", label: "Milliliters (ml)" },
                  { id: "oz", label: "Fluid Ounces (oz)" },
                ]}
                value={user?.water_unit ?? "ml"}
                onChange={(u) => {
                  if (u === (user?.water_unit ?? "ml")) return;
                  void patchPreference({ water_unit: u }, `Hydration unit set to ${u}`);
                }}
              />
            </div>
          </Card>
        );

      case "nutrition":
        return (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">Daily Nutrition Targets</h2>
                <p className="text-xs text-ink-muted">
                  {targetMode === "same"
                    ? "Using one unified calorie and macro target every day."
                    : "Training day targets apply automatically on days you complete a workout."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setTargetCalcOpen(true)}
                >
                  <Calculator className="w-3.5 h-3.5" /> Auto-Calculate
                </Button>
                <Button
                  size="sm"
                  onClick={() => saveGoalsMutation.mutate()}
                  disabled={saveGoalsMutation.isPending}
                >
                  Save Targets
                </Button>
              </div>
            </div>

            <SegmentedTabs
              items={[
                { id: "same", label: "All Days Same" },
                { id: "split", label: "Training / Rest Split" },
              ]}
              value={targetMode}
              onChange={(mode) => void handleSetTargetMode(mode)}
              className="max-w-sm"
            />

            <div className="rounded-xl bg-well border border-ink/[0.06] p-4 space-y-2.5">
              <div>
                <div className="text-sm font-semibold text-ink">Food database region</div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Food search shows products sold in your country first, with local names. Barcodes work everywhere.
                </p>
              </div>
              <SelectNative
                value={user?.food_region ?? "world"}
                onChange={(e) =>
                  void patchPreference({ food_region: e.target.value as FoodRegionId }, "Food region updated")
                }
              >
                {FOOD_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </SelectNative>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl bg-well border border-ink/[0.06] p-4">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Add burned calories to my goal</div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Adds today's active calories from {HEALTH_APP} to your calorie target. Off by default.
                </p>
              </div>
              <Toggle
                checked={Boolean(user?.add_burned_calories)}
                onChange={async (checked) => {
                  await patchPreference(
                    { add_burned_calories: checked },
                    checked ? "Burned calories now count toward your goal" : "Burned calories no longer count"
                  );
                  queryClient.invalidateQueries({ queryKey: ["nutrition"] });
                }}
                ariaLabel="Add burned calories to goal"
              />
            </div>

            <div className={cn("grid gap-3", targetMode === "same" ? "grid-cols-1" : "md:grid-cols-3")}>
              {goalsDraft
                .filter((g) => (targetMode === "same" ? g.day_type === "default" : true))
                .map((g) => {
                  const realIdx = goalsDraft.findIndex((row) => row.day_type === g.day_type);
                  return (
                    <div key={g.day_type} className="rounded-xl bg-well border border-ink/[0.06] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          {targetMode === "same" ? "Daily Target (All Days)" : `${g.day_type} Day`}
                        </span>
                        <Badge tone={g.day_type === "training" ? "blue" : g.day_type === "rest" ? "emerald" : "neutral"}>
                          {Math.round(g.calories_kcal)} kcal
                        </Badge>
                      </div>
                      <div className={cn("grid gap-2", targetMode === "same" ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2")}>
                        {(
                          [
                            ["calories_kcal", "Calories"],
                            ["protein_g", "Protein (g)"],
                            ["carbs_g", "Carbs (g)"],
                            ["fat_g", "Fat (g)"],
                            ["fiber_g", "Fiber (g)"],
                            ["sugar_g", "Sugar (g)"],
                            ["sodium_mg", "Sodium (mg)"],
                            ["water_ml", "Water (ml)"],
                          ] as const
                        ).map(([field, label]) => (
                          <div key={field}>
                            <Label className="text-xs mb-0.5">{label}</Label>
                            <Input
                              type="number"
                              value={g[field]}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setGoalsDraft((prev) =>
                                  prev.map((row, i) => (i === realIdx ? { ...row, [field]: val } : row))
                                );
                              }}
                              className="h-8 text-xs font-code px-2"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </Card>
        );

      case "ai":
        return (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-ink-soft" />
                <h2 className="text-base font-semibold text-ink">AI Meal Parser Provider</h2>
              </div>
              <Badge tone={aiData?.effective_configured ? "emerald" : "amber"}>
                {aiData?.effective_configured
                  ? `${
                      aiData.effective_source === "user"
                        ? "Personal"
                        : aiData.effective_source === "server_admin"
                        ? "Server Admin"
                        : "Server Env"
                    }: ${aiData.effective_provider} (${aiData.effective_model})`
                  : "Not Configured"}
              </Badge>
            </div>

            {aiData?.is_admin && (
              <div className="rounded-xl bg-well border border-ink/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-ink" />
                    <div>
                      <div className="text-sm font-semibold text-ink">Server-Wide AI Provider (Admin)</div>
                      <div className="text-xs text-ink-muted">
                        Shared automatically with all users on this server. API keys are encrypted and never exposed to non-admins.
                      </div>
                    </div>
                  </div>
                  {aiData.server_source === "admin_db" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={saveServerAiMutation.isPending}
                      onClick={() => saveServerAiMutation.mutate({ clear: true })}
                    >
                      Clear Override
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Provider</Label>
                    <SelectNative value={srvProvider} onChange={(e) => setSrvProvider(e.target.value as AiProvider)}>
                      <option value="gemini">Google Gemini API</option>
                      <option value="openai_compatible">OpenAI-Compatible (OpenAI / OpenRouter / Groq)</option>
                      <option value="ollama">Local Ollama (Vision / Text)</option>
                    </SelectNative>
                  </div>
                  <div>
                    <Label>Model Name (optional)</Label>
                    <Input
                      value={srvModel}
                      onChange={(e) => setSrvModel(e.target.value)}
                      placeholder={
                        srvProvider === "gemini"
                          ? "gemini-2.5-flash"
                          : srvProvider === "ollama"
                          ? "llava:latest"
                          : "gpt-4o-mini"
                      }
                    />
                  </div>
                  <div>
                    <Label>Base URL (Ollama / custom endpoints)</Label>
                    <Input
                      value={srvBaseUrl}
                      onChange={(e) => setSrvBaseUrl(e.target.value)}
                      placeholder={
                        srvProvider === "ollama"
                          ? "http://host.docker.internal:11434"
                          : "https://api.openai.com/v1"
                      }
                    />
                  </div>
                  <div>
                    <Label>
                      Server API Key{" "}
                      {aiData.server_api_key_preview
                        ? `(Saved: ${aiData.server_api_key_preview})`
                        : "(encrypted at rest)"}
                    </Label>
                    <Input
                      type="password"
                      value={srvApiKey}
                      onChange={(e) => setSrvApiKey(e.target.value)}
                      placeholder={srvProvider === "ollama" ? "Optional for Ollama" : "Paste shared API key"}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    size="sm"
                    onClick={() => saveServerAiMutation.mutate(undefined)}
                    disabled={saveServerAiMutation.isPending}
                  >
                    {saveServerAiMutation.isPending ? "Saving..." : "Save Server AI Config"}
                  </Button>
                </div>
              </div>
            )}

            {aiData?.is_admin && aiData.personal_allowed !== undefined && (
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">Personal AI keys</div>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Users can enter their own key and model for themselves. When off, everyone uses the server's AI.
                    Administrators can always use their own key.
                  </p>
                </div>
                <Toggle
                  checked={aiData.personal_allowed}
                  disabled={personalAiMutation.isPending}
                  onChange={(allowed) => personalAiMutation.mutate(allowed)}
                  ariaLabel="Allow personal AI keys"
                />
              </div>
            )}

            {aiData?.is_admin && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-ink" />
                  <div className="text-sm font-semibold text-ink">Food databases (Admin)</div>
                </div>
                <FoodDatabasesCard />
                <FoodProvidersCard />
              </div>
            )}

            {!aiData?.is_admin && (
              <div className="rounded-xl bg-well border border-ink/[0.06] p-3.5 text-xs">
                {aiData?.server_configured ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-success">Configured by Server Admin</div>
                      <div className="text-ink-muted">
                        AI meal logging uses <span className="text-ink font-mono">{aiData.server_provider}</span> ({aiData.server_model}) automatically — no personal API key required.
                      </div>
                    </div>
                    {personalAi && aiData.has_personal_override && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => saveAiMutation.mutate({ reset: true })}
                      >
                        Use Server Default
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="text-ink-muted">
                    {personalAi
                      ? "No server-wide AI provider is configured yet. Ask your server admin to enable one, or configure your own personal key below."
                      : "No AI is set up on this server yet. Ask your administrator to add one."}
                  </div>
                )}
              </div>
            )}

            {personalAi && <div className="border-t border-ink/[0.06] pt-3">
              <button
                type="button"
                onClick={() => setShowPersonalOverride((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
              >
                {showPersonalOverride ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Use Personal API Key Override (Optional)
              </button>

              {showPersonalOverride && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label>Provider</Label>
                      <SelectNative value={aiProvider} onChange={(e) => setAiProvider(e.target.value as AiProvider)}>
                        <option value="gemini">Google Gemini API</option>
                        <option value="openai_compatible">OpenAI-Compatible (OpenAI / OpenRouter / Groq)</option>
                        {(user?.is_admin || aiProvider === "ollama") && <option value="ollama">Local Ollama (Vision / Text)</option>}
                      </SelectNative>
                    </div>
                    <div>
                      <Label>Model Name (optional override)</Label>
                      <Input
                        value={aiModel}
                        onChange={(e) => setAiModel(e.target.value)}
                        placeholder={
                          aiProvider === "gemini"
                            ? "gemini-2.5-flash"
                            : aiProvider === "ollama"
                            ? "llava:latest"
                            : "gpt-4o-mini"
                        }
                      />
                    </div>
                    <div>
                      <Label>Base URL</Label>
                      <Input
                        value={aiBaseUrl}
                        onChange={(e) => setAiBaseUrl(e.target.value)}
                        placeholder={
                          aiProvider === "ollama"
                            ? "http://host.docker.internal:11434"
                            : "https://api.openai.com/v1"
                        }
                      />
                      {!user?.is_admin && (
                        <p className="mt-1 text-xs text-ink-faint">
                          Well-known providers work here. For your own server, ask the administrator to allow it.
                        </p>
                      )}
                    </div>
                    <div>
                      <Label>
                        Personal API Key{" "}
                        {aiData?.has_api_key ? `(Saved: ${aiData.api_key_preview})` : "(encrypted at rest)"}
                      </Label>
                      <Input
                        type="password"
                        value={aiApiKey}
                        onChange={(e) => setAiApiKey(e.target.value)}
                        placeholder={aiProvider === "ollama" ? "Optional for local Ollama" : "Paste personal API key"}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    {aiData?.has_personal_override && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saveAiMutation.isPending}
                        onClick={() => saveAiMutation.mutate({ reset: true })}
                      >
                        Use Server Default
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => saveAiMutation.mutate(undefined)}
                      disabled={saveAiMutation.isPending}
                    >
                      Save Personal Override
                    </Button>
                  </div>
                </div>
              )}
            </div>}
          </Card>
        );

      case "wear":
        return <WearOsCard />;

      case "health":
        return <HealthConnectCard />;

      case "widgets":
        return <AndroidWidgetsCard />;

      case "data":
        return <HevyImportExportCard />;

      case "hevy":
        return <HevyCrosspostCard />;

      case "api":
        return (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-success" />
                <div>
                  <h2 className="text-base font-semibold text-ink">Scoped API Keys & AI Coach Access</h2>
                  <p className="text-xs text-ink-muted">
                    Grant external AI agents, MCP servers, or n8n workflows scoped access to your data.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={resolveApiUrl("/api/docs")}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-raised border border-ink/10 px-3 py-1.5 text-xs font-medium text-ink-soft hover:bg-raised-hover"
                >
                  API Docs <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={resolveApiUrl("/api/openapi.json")}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-well border border-ink/10 px-3 py-1.5 text-xs font-mono text-ink-muted hover:text-ink"
                >
                  OpenAPI 3.1
                </a>
              </div>
            </div>

            <form
              className="rounded-xl bg-well border border-ink/[0.06] p-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newKeyName.trim() || selectedScopes.length === 0) return;
                createKeyMutation.mutate();
              }}
            >
              <div className="flex gap-2">
                <Input
                  placeholder="Key name (e.g. AI Coach / n8n Sync)"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  required
                />
                <Button type="submit" size="md" disabled={createKeyMutation.isPending || selectedScopes.length === 0}>
                  <Plus className="w-4 h-4" /> Create
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {API_KEY_SCOPES.map((scope) => {
                  const active = selectedScopes.includes(scope);
                  return (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => toggleScope(scope)}
                      className={`rounded-md px-2.5 py-1 text-xs font-mono border cursor-pointer transition-colors ${
                        active
                          ? "bg-success/20 border-success/40 text-success"
                          : "bg-surface border-ink/[0.08] text-ink-faint hover:text-ink"
                      }`}
                    >
                      {scope}
                    </button>
                  );
                })}
              </div>
            </form>

            <div className="divide-y divide-ink/[0.06]">
              {(keysData?.keys ?? []).map((k) => (
                <div key={k.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ink">{k.name}</span>
                      <span className="font-code text-xs text-ink-faint">{k.key_prefix}••••</span>
                      {k.revoked_at && <Badge tone="rose">Revoked</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.map((s) => (
                        <Badge key={s} tone="neutral">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  {!k.revoked_at && (
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Revoke key"
                      onClick={async () => {
                        await apiDelete(`/api/v1/api-keys/${k.id}`);
                        queryClient.invalidateQueries({ queryKey: ["api-keys"] });
                        toast("API key revoked", "info");
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-danger" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        );

      case "updates":
        return <AppUpdateCard />;

      case "legal":
        return <PrivacyLegalCard />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Mobile centered back header */}
      <div className="lg:hidden -mx-4 -mt-3.5 px-3 h-12 bg-canvas border-b border-ink/[0.07] flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            if (activeSection !== null) {
              setActiveSection(null);
            } else {
              triggerAnvilBack();
            }
          }}
          aria-label={activeSection ? "Back to Settings" : "Back"}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-ink hover:bg-ink/[0.08] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-semibold text-ink truncate px-2">
          {activeSection ? SECTION_TITLES[activeSection] : "Settings"}
        </h1>
        <div className="w-9 shrink-0" />
      </div>

      {/* Desktop Header */}
      <div className="hidden lg:block">
        <PageHeader title="Settings" />
      </div>

      {/* Mobile: Root Menu OR Drill-Down Sub-Page */}
      <div className="lg:hidden">
        {activeSection === null ? renderMenu() : renderSectionContent(activeSection)}
      </div>

      {/* Desktop: Two-Column Menu + Detail Panel */}
      <div className="hidden lg:grid lg:grid-cols-[288px_minmax(0,1fr)] lg:gap-6 lg:items-start">
        {renderMenu()}
        <div className="min-w-0">{renderSectionContent(desktopSection)}</div>
      </div>

      {/* One-time API Key Reveal Modal */}
      <Modal
        open={Boolean(revealedKey)}
        onOpenChange={(o) => !o && setRevealedKey(null)}
        title="Copy Your New API Key"
        description="This secret token will only be displayed once. Store it securely."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-well border border-success/30 p-3">
            <code className="text-xs font-code text-success break-all flex-1">
              {revealedKey}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (revealedKey) void navigator.clipboard.writeText(revealedKey);
                toast("Copied API key!", "success");
              }}
            >
              <Copy className="w-3.5 h-3.5" />
            </Button>
          </div>
          <pre className="rounded-xl bg-well border border-ink/[0.06] p-3 text-xs font-code text-ink-muted overflow-x-auto">
{`curl -H "Authorization: Bearer ${revealedKey}" \\
  ${getPublicBaseUrl()}/api/v1/workouts/analytics/summary?days=30`}
          </pre>
          <Button className="w-full" onClick={() => setRevealedKey(null)}>
            I&apos;ve Saved It
          </Button>
        </div>
      </Modal>

      <NutritionTargetCalculatorModal
        open={targetCalcOpen}
        onOpenChange={setTargetCalcOpen}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["nutrition", "goals"] });
          queryClient.invalidateQueries({ queryKey: ["nutrition"] });
        }}
      />
    </div>
  );
}
