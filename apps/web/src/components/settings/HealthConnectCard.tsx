import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, HeartPulse, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { apiGet } from "../../lib/api";
import { syncHealthConnect } from "../../lib/health-sync";
import { HEALTH_APP, isNativeApp, isNativeIos } from "../../lib/platform";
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
  const native = isNativeApp();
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
          ? isNativeIos()
            ? "Apple Health is connected"
            : `Granted ${res.permissions.length}/${res.totalRequired} Health Connect permissions`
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
      const res = await syncHealthConnect(queryClient, lookback);
      setPrefs(getHealthConnectPrefs());
      toast(
        `Synced ${res.synced_days} days & ${res.synced_weights} weight entr${res.synced_weights === 1 ? "y" : "ies"}!`,
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : `${HEALTH_APP} sync failed`, "error");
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
          <HeartPulse className="w-4 h-4 text-success" />
          <div>
            <h2 className="text-base font-semibold text-ink">{native ? HEALTH_APP : "Health Connect & Apple Health"}</h2>
            <p className="text-xs text-ink-muted">
              Sync steps, sleep, resting HR, calories, workouts, hydration & body weight.
            </p>
          </div>
        </div>
        <Badge tone={allGranted ? "emerald" : native ? "amber" : "neutral"}>
          {native
            ? availability === "available"
              ? allGranted
                ? "Connected"
                : isNativeIos()
                ? "Not connected"
                : `${grantedCount}/${totalRequired || 15} Perms`
              : availability === "update_required"
              ? "Update Required"
              : "Unavailable"
            : "Phone app only"}
        </Badge>
      </div>

      {!native ? (
        <div className="rounded-xl bg-well border border-ink/[0.06] p-3.5 flex items-start gap-3 text-xs text-ink-muted">
          <Smartphone className="w-4 h-4 text-ink-soft shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>
              The sync runs in the <strong className="text-ink">Anvil app</strong> for Android and iPhone. Once synced from your phone, your data appears automatically here and on your Dashboard.
            </div>
            {summary?.last_synced_at && (
              <div className="text-xs text-success">
                Last server sync: {new Date(summary.last_synced_at).toLocaleString()}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {availability === "not_signed" && (
            <p className="rounded-xl bg-warning/10 border border-warning/30 p-3 text-xs text-ink-soft">
              This copy of Anvil was signed without access to Apple Health. Sideload stores leave it out with many free
              Apple accounts. Everything else in the app works.
            </p>
          )}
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
              title={isNativeIos() ? "Pull older history" : "Pull older history (needs the history permission, otherwise Android limits this to ~30 days)"}
            >
              Import History (90 d)
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void HealthConnectNative.openHealthConnectSettings()}
            >
              <ExternalLink className="w-3.5 h-3.5" /> {isNativeIos() ? "Open Health" : "OS Settings"}
            </Button>
          </div>

          <label className="flex items-start gap-2 text-xs text-ink-soft cursor-pointer rounded-xl bg-well border border-ink/[0.06] p-3.5">
            <input
              type="checkbox"
              checked={prefs.offerWatchWorkouts}
              onChange={() => setPrefs(setHealthConnectPrefs({ offerWatchWorkouts: !prefs.offerWatchWorkouts }))}
              className="accent-accent mt-0.5"
            />
            <span>
              <span className="font-semibold text-ink">Offer watch workouts.</span> When your watch records a
              run, walk or other session, ask on the Dashboard whether to add it as a workout (with heart rate
              and calories) and optionally post it.
            </span>
          </label>

          <div className="rounded-xl bg-well border border-ink/[0.06] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-ink-muted">
              Auto-Write to {HEALTH_APP}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-ink-soft">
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
            <div className="text-xs text-ink-faint">
              Last synced:{" "}
              {new Date(prefs.lastSyncedAt ?? summary!.last_synced_at!).toLocaleString()}
            </div>
          )}
        </div>
      )}

      {summary?.today && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <div className="rounded-lg bg-well border border-ink/[0.06] p-2.5">
            <div className="text-xs text-ink-faint ">Steps</div>
            <div className="font-mono text-sm font-bold text-ink tabular-nums">
              {summary.today.steps.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-well border border-ink/[0.06] p-2.5">
            <div className="text-xs text-ink-faint ">Active kcal</div>
            <div className="font-mono text-sm font-bold text-ink tabular-nums">
              {summary.today.active_calories_kcal.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-well border border-ink/[0.06] p-2.5">
            <div className="text-xs text-ink-faint ">Sleep</div>
            <div className="font-mono text-sm font-bold text-ink tabular-nums">
              {summary.today.sleep_minutes > 0
                ? `${Math.floor(summary.today.sleep_minutes / 60)}h ${summary.today.sleep_minutes % 60}m`
                : "—"}
            </div>
          </div>
          <div className="rounded-lg bg-well border border-ink/[0.06] p-2.5">
            <div className="text-xs text-ink-faint ">Resting HR</div>
            <div className="font-mono text-sm font-bold text-ink tabular-nums">
              {summary.today.resting_heart_rate_bpm
                ? `${summary.today.resting_heart_rate_bpm} bpm`
                : "—"}
            </div>
            {summary.today.avg_heart_rate_bpm ? (
              <div className="text-xs text-ink-faint mt-0.5">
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
