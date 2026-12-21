import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bike, Footprints, HeartPulse, Mountain, Timer, Waves, Watch } from "lucide-react";
import { apiGet, apiPost } from "../../lib/api";
import {
  HealthConnectNative,
  getHealthConnectPrefs,
  type HealthConnectSession,
} from "../../lib/health-connect";
import { isNativeAndroid } from "../../lib/platform";
import type { Workout } from "../../lib/types";
import { Button, Card, Modal, cn, useToast } from "../ui/primitives";

const HANDLED_KEY = "anvil_hc_handled_sessions_v1";

const KIND_META: Record<
  HealthConnectSession["kind"],
  { label: string; slug: string; icon: React.ComponentType<{ className?: string }> }
> = {
  run: { label: "Run", slug: "outdoor-run", icon: Footprints },
  walk: { label: "Walk", slug: "walking", icon: Footprints },
  bike: { label: "Ride", slug: "outdoor-cycling", icon: Bike },
  hike: { label: "Hike", slug: "hiking", icon: Mountain },
  swim: { label: "Swim", slug: "swimming", icon: Waves },
  other: { label: "Workout", slug: "other-activity", icon: Timer },
};

function loadHandled(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HANDLED_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}
function markHandled(id: string) {
  try {
    const next = [id, ...loadHandled().filter((x) => x !== id)].slice(0, 300);
    localStorage.setItem(HANDLED_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
}

type Visibility = "private" | "friends" | "public";

/**
 * Offers to turn workouts recorded by a watch (via Health Connect) into Anvil workouts,
 * optionally posting them. Nothing is imported without the user's say-so.
 */
export function WatchWorkoutPrompt() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [sessions, setSessions] = useState<HealthConnectSession[]>([]);
  const [active, setActive] = useState<HealthConnectSession | null>(null);
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [saving, setSaving] = useState(false);

  const { data: recent } = useQuery({
    queryKey: ["workouts", "watch-dedupe"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=30"),
    enabled: isNativeAndroid(),
  });

  const refresh = useCallback(async () => {
    if (!isNativeAndroid() || !getHealthConnectPrefs().offerWatchWorkouts) {
      setSessions([]);
      return;
    }
    try {
      const perm = await HealthConnectNative.checkPermissions();
      if (!perm.anyGranted) return;
      const res = await HealthConnectNative.readExerciseSessions({ days: 7 });
      setSessions(res.sessions ?? []);
    } catch {
      setSessions([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("anvilAppResume", refresh);
    return () => window.removeEventListener("anvilAppResume", refresh);
  }, [refresh]);

  const handled = new Set(loadHandled());
  const existingStarts = (recent?.workouts ?? []).map((w) => new Date(w.start_time).getTime());
  const pending = sessions
    .filter((s) => !handled.has(s.id))
    // Skip anything that overlaps a workout already in Anvil (±15 min)
    .filter((s) => {
      const t = new Date(s.start).getTime();
      return !existingStarts.some((x) => Math.abs(x - t) < 15 * 60_000);
    })
    .sort((a, b) => b.start.localeCompare(a.start));
  const next = pending[0];
  if (!next) return null;

  const meta = KIND_META[next.kind] ?? KIND_META.other;
  const Icon = meta.icon;
  const mins = Math.round(next.duration_seconds / 60);
  const km = next.distance_m ? (next.distance_m / 1000).toFixed(2) : null;

  const openAdd = () => {
    setActive(next);
    setTitle(next.title || `${meta.label} from watch`);
    setVisibility("private");
  };

  const dismiss = (s: HealthConnectSession) => {
    markHandled(s.id);
    setSessions((prev) => prev.filter((x) => x.id !== s.id));
  };

  const confirm = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const m = KIND_META[active.kind] ?? KIND_META.other;
      await apiPost("/api/v1/workouts", {
        title: title.trim() || `${m.label} from watch`,
        start_time: active.start,
        end_time: active.end,
        duration_seconds: active.duration_seconds,
        visibility,
        avg_heart_rate_bpm: active.avg_hr_bpm ?? null,
        max_heart_rate_bpm: active.max_hr_bpm ?? null,
        min_heart_rate_bpm: active.min_hr_bpm ?? null,
        active_calories_kcal: active.active_calories_kcal ?? null,
        wear_device_name: "Watch (Health Connect)",
        exercises: [
          {
            exercise_slug: m.slug,
            sets: [
              {
                set_type: "normal",
                distance_km: active.distance_m ? active.distance_m / 1000 : null,
                duration_seconds: active.duration_seconds,
                is_completed: true,
              },
            ],
          },
        ],
      });
      markHandled(active.id);
      setSessions((prev) => prev.filter((x) => x.id !== active.id));
      setActive(null);
      qc.invalidateQueries({ queryKey: ["workouts"] });
      qc.invalidateQueries({ queryKey: ["analytics"] });
      qc.invalidateQueries({ queryKey: ["social"] });
      toast(visibility === "private" ? "Workout added" : "Workout added and posted", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not add workout", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Card className="p-4 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-accent/20 text-accent-soft flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs text-[#8a8178]">
            <Watch className="w-3 h-3" /> Recorded on your watch
            {pending.length > 1 && <span>· +{pending.length - 1} more</span>}
          </div>
          <div className="text-sm font-semibold text-white truncate">
            {next.title || meta.label} · {mins} min{km ? ` · ${km} km` : ""}
            {next.avg_hr_bpm ? ` · ${next.avg_hr_bpm} bpm` : ""}
          </div>
          <div className="text-xs text-[#8a8178]">
            {new Date(next.start).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          <Button size="sm" onClick={openAdd}>
            Add
          </Button>
          <button
            type="button"
            onClick={() => dismiss(next)}
            className="text-xs text-[#8a8178] hover:text-white cursor-pointer"
          >
            Not now
          </button>
        </div>
      </Card>

      <Modal
        open={Boolean(active)}
        onOpenChange={(o) => !o && setActive(null)}
        title="Add watch workout"
        description="Creates a workout in your history with this heart rate and calorie data."
      >
        {active && (
          <div className="space-y-4">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              className="w-full rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2.5 text-sm text-white outline-none focus:border-accent/60"
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#a39a91]">
              <span>{Math.round(active.duration_seconds / 60)} min</span>
              {active.distance_m ? <span>{(active.distance_m / 1000).toFixed(2)} km</span> : null}
              {active.active_calories_kcal ? <span>{active.active_calories_kcal} kcal</span> : null}
              {active.avg_hr_bpm ? (
                <span className="inline-flex items-center gap-1">
                  <HeartPulse className="w-3.5 h-3.5 text-[#F43F5E]" />
                  avg {active.avg_hr_bpm}
                  {active.max_hr_bpm ? ` · max ${active.max_hr_bpm}` : ""} bpm
                </span>
              ) : null}
            </div>
            <div>
              <div className="text-xs font-semibold text-[#8a8178] mb-1.5">Who can see the post</div>
              <div className="grid grid-cols-3 gap-2">
                {(["private", "friends", "public"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVisibility(v)}
                    className={cn(
                      "rounded-full py-2 text-sm font-semibold capitalize cursor-pointer transition-colors",
                      visibility === v ? "bg-accent text-on-accent" : "bg-white/[0.06] text-[#a39a91] hover:text-white"
                    )}
                  >
                    {v === "private" ? "Only me" : v}
                  </button>
                ))}
              </div>
            </div>
            <Button className="w-full" onClick={confirm} disabled={saving}>
              {saving ? "Adding..." : "Add workout"}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
