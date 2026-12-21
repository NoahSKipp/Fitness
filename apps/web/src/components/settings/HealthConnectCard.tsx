import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, HeartPulse, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { apiGet, apiPost } from "../../lib/api";
import { isNativeAndroid } from "../../lib/platform";
import {
  HealthConnectNative,
  checkHealthConnectPermissions,
  getHealthConnectPrefs,
  isHealthConnectAvailable,
  setHealthConnectPrefs,
  type HealthConnectPrefs,
} from "../../lib/health-connect";
import type { HealthConnectSummary } from "../../lib/types";
import { Badge, Button, Card, useToast } from "../ui/primitives";

export function HealthConnectCard() {
  const native = isNativeAndroid();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [availability, setAvailability] = useState<string>(native ? "checking" : "web");
  const [grantedCount, setGrantedCount] = useState(0);
  const [totalRequired, setTotalRequired] = useState(0);
  const [allGranted, setAllGranted] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [prefs, setPrefs] = useState<HealthConnectPrefs>(() => getHealthConnectPrefs());

  const { data: summary } = useQuery({
    queryKey: ["health-connect", 7],
    queryFn: () => apiGet<HealthConnectSummary>("/api/v1/health-connect/summary?days=7"),
  });

  const refreshStatus = async () => {
    if (!native) return;
    const avail = await isHealthConnectAvailable();
    setAvailability(avail.status);
    if (avail.available) {
      const perms = await checkHealthConnectPermissions();
      setGrantedCount(perms.permissions.length);
      setTotalRequired(perms.totalRequired);
      setAllGranted(perms.granted);
    }
  };

  useEffect(() => {
    void refreshStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native]);

  const handleRequestPermissions = async () => {
    try {
      const res = await HealthConnectNative.requestPermissions();
      setGrantedCount(res.permissions.length);
      setTotalRequired(res.totalRequired);
      setAllGranted(res.granted);
      toast(
        res.permissions.length > 0
          ? `Granted ${res.permissions.length}/${res.totalRequired} Health Connect permissions`
          : "No permissions granted",
        res.permissions.length > 0 ? "success" : "info"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to request permissions", "error");
    }
  };

  const handleSync = async (lookback = 7) => {
    setSyncing(true);
    try {
      const raw = await HealthConnectNative.readDailySummary({ days: lookback });
      const days = raw.days.map((d) => ({
        date: d.date,
        steps: d.steps ?? 0,
        active_calories_kcal: d.active_calories_kcal ?? 0,
        total_calories_kcal: d.total_calories_kcal ?? 0,
        sleep_minutes: d.sleep_minutes ?? 0,
        resting_heart_rate_bpm: d.resting_hr_bpm ?? null,
        avg_heart_rate_bpm: d.avg_hr_bpm ?? null,
        max_heart_rate_bpm: d.max_hr_bpm ?? null,
        distance_meters: d.distance_m ?? 0,
        source: "health_connect",
      }));
      const weights = raw.days
        .filter((d) => typeof d.weight_kg === "number" && d.weight_kg > 0)
        .map((d) => ({
          date: d.date,
          weight_kg: d.weight_kg!,
          body_fat_pct: d.body_fat_pct ?? null,
        }));

      const res = await apiPost<{ synced_days: number; synced_weights: number; synced_at: string }>(
        "/api/v1/health-connect/sync",
        { days, weights }
      );
      setPrefs(setHealthConnectPrefs({ lastSyncedAt: res.synced_at }));
      queryClient.invalidateQueries({ queryKey: ["health-connect"] });
      queryClient.invalidateQueries({ queryKey: ["body-metrics"] });
      toast(
        `Synced ${res.synced_days} days & ${res.synced_weights} weight entr${res.synced_weights === 1 ? "y" : "ies"}!`,
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Health Connect sync failed", "error");
    } finally {
      setSyncing(false);
    }
  };

  const togglePref = (key: keyof Pick<HealthConnectPrefs, "autoWriteWorkouts" | "autoWriteNutrition" | "autoWriteHydration" | "autoWriteWeight">) => {
    setPrefs(setHealthConnectPrefs({ [key]: !prefs[key] }));
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeartPulse className="w-4 h-4 text-[#10B981]" />
          <div>
            <h2 className="text-base font-semibold text-white">Android Health Connect</h2>
            <p className="text-xs text-[#a39a91]">
              Sync steps, sleep, resting HR, calories, workouts, hydration & body weight.
            </p>
          </div>
        </div>
        <Badge tone={allGranted ? "emerald" : native ? "amber" : "neutral"}>
          {native
            ? availability === "available"
              ? allGranted
                ? "Connected"
                : `${grantedCount}/${totalRequired || 15} Perms`
              : availability === "update_required"
              ? "Update Required"
              : "Unavailable"
            : "Android App Only"}
        </Badge>
      </div>

      {!native ? (
        <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3.5 flex items-start gap-3 text-xs text-[#a39a91]">
          <Smartphone className="w-4 h-4 text-accent-soft shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>
              Direct Health Connect sync runs inside the <strong className="text-white">Anvil Android APK</strong>. Once synced from your phone, your data appears automatically here and on your Dashboard.
            </div>
            {summary?.last_synced_at && (
              <div className="text-xs text-[#34D399]">
                Last server sync: {new Date(summary.last_synced_at).toLocaleString()}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void handleRequestPermissions()}>
              <ShieldCheck className="w-3.5 h-3.5" />
              {allGranted ? "Review Permissions" : "Connect Permissions"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={syncing || grantedCount === 0}
              onClick={() => void handleSync()}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Last 7 Days"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={syncing || grantedCount === 0}
              onClick={() => void handleSync(90)}
              title="Pull older history (needs the history permission, otherwise Android limits this to ~30 days)"
            >
              Import History (90 d)
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void HealthConnectNative.openHealthConnectSettings()}
            >
              <ExternalLink className="w-3.5 h-3.5" /> OS Settings
            </Button>
          </div>

          <label className="flex items-start gap-2 text-xs text-[#d8d0c8] cursor-pointer rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3.5">
            <input
              type="checkbox"
              checked={prefs.offerWatchWorkouts}
              onChange={() => setPrefs(setHealthConnectPrefs({ offerWatchWorkouts: !prefs.offerWatchWorkouts }))}
              className="accent-accent mt-0.5"
            />
            <span>
              <span className="font-semibold text-white">Offer watch workouts.</span> When your watch records a
              run, walk or other session, ask on the Dashboard whether to add it as a workout (with heart rate
              and calories) and optionally post it.
            </span>
          </label>

          <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#a39a91]">
              Auto-Write to Health Connect
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-xs text-[#d8d0c8]">
              {([
                ["autoWriteWorkouts", "Completed workouts"],
                ["autoWriteNutrition", "Logged meals & macros"],
                ["autoWriteHydration", "Water intake logs"],
                ["autoWriteWeight", "Body weight entries"],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs[key]}
                    onChange={() => togglePref(key)}
                    className="accent-accent"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {(prefs.lastSyncedAt || summary?.last_synced_at) && (
            <div className="text-xs text-[#8a8178]">
              Last synced:{" "}
              {new Date(prefs.lastSyncedAt ?? summary!.last_synced_at!).toLocaleString()}
            </div>
          )}
        </div>
      )}

      {summary?.today && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-2.5">
            <div className="text-xs text-[#8a8178] ">Steps</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums">
              {summary.today.steps.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-2.5">
            <div className="text-xs text-[#8a8178] ">Active kcal</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums">
              {summary.today.active_calories_kcal.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-2.5">
            <div className="text-xs text-[#8a8178] ">Sleep</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums">
              {summary.today.sleep_minutes > 0
                ? `${Math.floor(summary.today.sleep_minutes / 60)}h ${summary.today.sleep_minutes % 60}m`
                : "—"}
            </div>
          </div>
          <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-2.5">
            <div className="text-xs text-[#8a8178] ">Resting HR</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums">
              {summary.today.resting_heart_rate_bpm
                ? `${summary.today.resting_heart_rate_bpm} bpm`
                : "—"}
            </div>
            {summary.today.avg_heart_rate_bpm ? (
              <div className="text-[11px] text-[#8a8178] mt-0.5">
                avg {summary.today.avg_heart_rate_bpm}
                {summary.today.max_heart_rate_bpm ? ` · max ${summary.today.max_heart_rate_bpm}` : ""}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  );
}
