import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calculator,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { API_KEY_SCOPES, type AiProvider, type ApiKeyScope } from "@anvil/shared";
import { apiDelete, apiGet, apiPost, apiPut } from "../lib/api";
import type { AiSettings, ApiKeyItem, NutritionGoal } from "../lib/types";
import { useAuthStore } from "../stores/auth-store";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import {
  Badge,
  Button,
  Card,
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
import { HealthConnectCard } from "../components/settings/HealthConnectCard";
import { WearOsCard } from "../components/settings/WearOsCard";
import { AppUpdateCard } from "../components/settings/AppUpdateCard";
import { AvatarUploader } from "../components/social/AvatarUploader";
import { NutritionTargetCalculatorModal } from "../components/nutrition/NutritionTargetCalculatorModal";
import { getPublicBaseUrl, resolveApiUrl } from "../lib/platform";

export function SettingsPage() {
  const { user, updatePreferences, logout } = useAuthStore();
  const clearWorkoutLocal = useActiveWorkoutStore((s) => s.clearLocal);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Profile Preferences
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatar_url ?? null);
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.is_private));
  const [weightUnit, setWeightUnit] = useState(user?.weight_unit ?? "kg");
  const [measUnit, setMeasUnit] = useState(user?.measurement_unit ?? "cm");
  const [waterUnit, setWaterUnit] = useState(user?.water_unit ?? "ml");
  const [rpeMode, setRpeMode] = useState(user?.rpe_mode ?? "rpe");
  const [defaultRest, setDefaultRest] = useState(String(user?.default_rest_seconds ?? 90));
  const [restSound, setRestSound] = useState(user?.rest_timer_sound ?? true);

  // Nutrition Targets
  const targetMode: "same" | "split" = user?.nutrition_target_mode ?? "split";
  const [targetCalcOpen, setTargetCalcOpen] = useState(false);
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

  const savePrefsMutation = useMutation({
    mutationFn: () =>
      updatePreferences({
        display_name: displayName.trim() || user?.display_name,
        username: username.trim() || undefined,
        bio: bio.trim() || null,
        avatar_url: avatarUrl,
        is_private: isPrivate,
        weight_unit: weightUnit,
        measurement_unit: measUnit,
        water_unit: waterUnit,
        rpe_mode: rpeMode,
        default_rest_seconds: Number(defaultRest) || 90,
        rest_timer_sound: restSound,
      }),
    onSuccess: () => toast("Preferences saved!", "success"),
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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              clearWorkoutLocal();
              await logout();
            }}
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </Button>
        }
      />

      {/* Preferences */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">Profile & Preferences</h2>
          {user?.is_admin && <Badge tone="blue"><Shield className="w-3 h-3" /> Server Admin</Badge>}
        </div>

        <AvatarUploader
          name={displayName || user?.display_name}
          value={avatarUrl}
          onChange={(url) => setAvatarUrl(url)}
          size="md"
        />

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <Label>Display Name</Label>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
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
            <Label>Weight Unit</Label>
            <SelectNative value={weightUnit} onChange={(e) => setWeightUnit(e.target.value as "kg" | "lb")}>
              <option value="kg">Kilograms (kg)</option>
              <option value="lb">Pounds (lb)</option>
            </SelectNative>
          </div>
          <div>
            <Label>Effort Scale</Label>
            <SelectNative value={rpeMode} onChange={(e) => setRpeMode(e.target.value as "rpe" | "rir")}>
              <option value="rpe">RPE (6–10)</option>
              <option value="rir">RIR (0–4)</option>
            </SelectNative>
          </div>
          <div>
            <Label>Measurements</Label>
            <SelectNative value={measUnit} onChange={(e) => setMeasUnit(e.target.value as "cm" | "in")}>
              <option value="cm">Centimeters (cm)</option>
              <option value="in">Inches (in)</option>
            </SelectNative>
          </div>
          <div>
            <Label>Hydration Unit</Label>
            <SelectNative value={waterUnit} onChange={(e) => setWaterUnit(e.target.value as "ml" | "oz")}>
              <option value="ml">Milliliters (ml)</option>
              <option value="oz">Fluid Ounces (oz)</option>
            </SelectNative>
          </div>
          <div>
            <Label>Default Rest Timer (sec)</Label>
            <Input type="number" value={defaultRest} onChange={(e) => setDefaultRest(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label>Profile Bio</Label>
            <Textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Training goals, split, or favorite lift..."
            />
          </div>
        </div>
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#1780EA]/15 text-[#60A5FA] flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">Private Profile</div>
                <div className="text-[11px] text-[#6B7280]">
                  Default new workouts to private and hide your profile & posts from non-friends.
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPrivate}
              onClick={() => setIsPrivate((v) => !v)}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer",
                isPrivate ? "bg-[#1780EA]" : "bg-[#222B3D]"
              )}
            >
              <span
                className={cn(
                  "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
                  isPrivate ? "translate-x-5" : "translate-x-0"
                )}
              />
            </button>
          </label>

          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={restSound}
                onChange={(e) => setRestSound(e.target.checked)}
                className="accent-[#1780EA]"
              />
              Play chime when rest timer finishes
            </label>
            <Button size="sm" onClick={() => savePrefsMutation.mutate()} disabled={savePrefsMutation.isPending}>
              Save Preferences
            </Button>
          </div>
        </div>
      </Card>

      {/* Nutrition Targets */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Daily Nutrition Targets</h2>
            <p className="text-xs text-[#9CA3AF]">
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

        {/* Mode Switcher */}
        <SegmentedTabs
          items={[
            { id: "same", label: "All Days Same" },
            { id: "split", label: "Training / Rest Split" },
          ]}
          value={targetMode}
          onChange={(mode) => void handleSetTargetMode(mode)}
          className="max-w-sm"
        />

        <div className={cn("grid gap-3", targetMode === "same" ? "grid-cols-1" : "md:grid-cols-3")}>
          {goalsDraft
            .filter((g) => (targetMode === "same" ? g.day_type === "default" : true))
            .map((g) => {
              const realIdx = goalsDraft.findIndex((row) => row.day_type === g.day_type);
              return (
                <div key={g.day_type} className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase text-white">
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
                        <Label className="text-[10px] mb-0.5">{label}</Label>
                        <Input
                          type="number"
                          value={g[field]}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setGoalsDraft((prev) =>
                              prev.map((row, i) => (i === realIdx ? { ...row, [field]: val } : row))
                            );
                          }}
                          className="h-8 text-xs font-mono px-2"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
        </div>
      </Card>

      {/* AI Provider Settings */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#60A5FA]" />
            <h2 className="text-base font-semibold text-white">AI Meal Parser Provider</h2>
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

        {/* Admin: Server-Wide AI Config */}
        {aiData?.is_admin && (
          <div className="rounded-xl bg-[#0B0E14] border border-[#1780EA]/35 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#1780EA]" />
                <div>
                  <div className="text-sm font-semibold text-white">Server-Wide AI Provider (Admin)</div>
                  <div className="text-[11px] text-[#9CA3AF]">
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

            <div className="grid sm:grid-cols-2 gap-3">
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

        {/* Non-admin status callout */}
        {!aiData?.is_admin && (
          <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5 text-xs">
            {aiData?.server_configured ? (
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#34D399]">Configured by Server Admin</div>
                  <div className="text-[#9CA3AF]">
                    AI meal logging uses <span className="text-white font-mono">{aiData.server_provider}</span> ({aiData.server_model}) automatically — no personal API key required.
                  </div>
                </div>
                {aiData.has_personal_override && (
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
              <div className="text-[#9CA3AF]">
                No server-wide AI provider is configured yet. Ask your server admin to enable one, or configure your own personal key below.
              </div>
            )}
          </div>
        )}

        {/* Collapsible Personal Override */}
        <div className="border-t border-white/[0.06] pt-3">
          <button
            type="button"
            onClick={() => setShowPersonalOverride((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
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
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <Label>Provider</Label>
                  <SelectNative value={aiProvider} onChange={(e) => setAiProvider(e.target.value as AiProvider)}>
                    <option value="gemini">Google Gemini API</option>
                    <option value="openai_compatible">OpenAI-Compatible (OpenAI / OpenRouter / Groq)</option>
                    <option value="ollama">Local Ollama (Vision / Text)</option>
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
        </div>
      </Card>

      <HealthConnectCard />

      <WearOsCard />

      <HevyImportExportCard />

      <AppUpdateCard />

      {/* Scoped API Keys & OpenAPI Developer Portal */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#10B981]" />
            <div>
              <h2 className="text-base font-semibold text-white">Scoped API Keys & AI Coach Access</h2>
              <p className="text-xs text-[#9CA3AF]">
                Grant external AI agents, MCP servers, or n8n workflows scoped access to your data.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={resolveApiUrl("/api/docs")}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1A2230] border border-white/10 px-3 py-1.5 text-xs font-medium text-[#60A5FA] hover:bg-[#243044]"
            >
              API Docs <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={resolveApiUrl("/api/openapi.json")}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B0E14] border border-white/10 px-3 py-1.5 text-xs font-mono text-[#9CA3AF] hover:text-white"
            >
              OpenAPI 3.1
            </a>
          </div>
        </div>

        {/* Create Key Form */}
        <form
          className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-4 space-y-3"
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
                  className={`rounded-md px-2.5 py-1 text-[11px] font-mono border cursor-pointer transition-colors ${
                    active
                      ? "bg-[#10B981]/20 border-[#10B981]/40 text-[#34D399]"
                      : "bg-[#121721] border-white/[0.08] text-[#6B7280] hover:text-white"
                  }`}
                >
                  {scope}
                </button>
              );
            })}
          </div>
        </form>

        {/* Keys List */}
        <div className="divide-y divide-white/[0.06]">
          {(keysData?.keys ?? []).map((k) => (
            <div key={k.id} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-white">{k.name}</span>
                  <span className="font-mono text-[11px] text-[#6B7280]">{k.key_prefix}••••</span>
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
                  <Trash2 className="w-4 h-4 text-[#FB7185]" />
                </Button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* One-time API Key Reveal Modal */}
      <Modal
        open={Boolean(revealedKey)}
        onOpenChange={(o) => !o && setRevealedKey(null)}
        title="Copy Your New API Key"
        description="This secret token will only be displayed once. Store it securely."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-[#0B0E14] border border-[#10B981]/30 p-3">
            <code className="text-xs font-mono text-[#34D399] break-all flex-1">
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
          <pre className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3 text-[11px] font-mono text-[#9CA3AF] overflow-x-auto">
{`curl -H "Authorization: Bearer ${revealedKey}" \\
  ${getPublicBaseUrl()}/api/v1/workouts/analytics/summary?days=30`}
          </pre>
          <Button className="w-full" onClick={() => setRevealedKey(null)}>
            I've Saved It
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
