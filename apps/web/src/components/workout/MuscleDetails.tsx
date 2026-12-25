import { Trophy } from "lucide-react";
import { formatWeight } from "@anvil/shared";
import { useAuthStore } from "../../stores/auth-store";
import { worksWholeRegion, type MuscleRegion } from "./MuscleMap";

/** Answer of /workouts/analytics/muscle-days?details=1. A server before 0.54 leaves the last two out. */
export interface MuscleDays {
  days: Array<{ date: string; muscles: Record<string, number> }>;
  exercises?: Record<string, { name: string; primary: string; secondary: string[] }>;
  entries?: Array<{ date: string; workout_id: string; exercise_id: string; sets: number; volume_kg: number; records: number }>;
}

/** The figures of one muscle over the days that `include` lets through. */
export function muscleStats(data: MuscleDays | undefined, region: MuscleRegion, include: (date: string) => boolean) {
  const workouts = new Set<string>();
  const byExercise = new Map<string, { name: string; sets: number }>();
  let sets = 0;
  let volumeKg = 0;
  let records = 0;
  let assistSets = 0;
  let last = "";
  const inRegion = (m: string) => region.muscles.some((x) => x === m);
  for (const e of data?.entries ?? []) {
    const exercise = data?.exercises?.[e.exercise_id];
    if (!exercise || !include(e.date)) continue;
    if (inRegion(exercise.primary)) {
      workouts.add(e.workout_id);
      const seen = byExercise.get(e.exercise_id) ?? { name: exercise.name, sets: 0 };
      seen.sets += e.sets;
      byExercise.set(e.exercise_id, seen);
      sets += e.sets;
      volumeKg += e.volume_kg;
      records += e.records;
      if (e.date > last) last = e.date;
    } else if (exercise.secondary.some(inRegion) || worksWholeRegion(exercise.primary, region)) {
      assistSets += e.sets;
    }
  }
  const exercises = [...byExercise.values()].sort((a, b) => b.sets - a.sets);
  return { workouts: workouts.size, sets, volumeKg, records, assistSets, last, exercises };
}

function Figure({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="font-stat text-xl font-semibold leading-tight text-ink tabular-nums">{value}</div>
    </div>
  );
}

export function MuscleDetails({
  region,
  data,
  include,
}: {
  region: MuscleRegion;
  data: MuscleDays | undefined;
  include: (date: string) => boolean;
}) {
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const s = muscleStats(data, region, include);
  const more = s.exercises.length - 3;
  return (
    <div className="space-y-2.5">
      <div>
        <div className="text-sm font-semibold text-ink">{region.label}</div>
        {s.last && (
          <div className="text-xs text-ink-muted">
            Last trained {new Date(`${s.last}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
          </div>
        )}
      </div>
      {s.sets > 0 ? (
        <>
          <div className="grid grid-cols-3 gap-x-3 gap-y-2">
            <Figure label="Workouts" value={s.workouts} />
            <Figure label="Exercises" value={s.exercises.length} />
            <Figure label="Sets" value={s.sets} />
            <div className="col-span-2">
              <Figure label={`Volume (${unit})`} value={Math.round(formatWeight(s.volumeKg, unit)).toLocaleString()} />
            </div>
            <Figure
              label="Records"
              value={
                <span className={s.records > 0 ? "inline-flex items-center gap-1 text-warning" : undefined}>
                  {s.records > 0 && <Trophy className="h-3.5 w-3.5" />}
                  {s.records}
                </span>
              }
            />
          </div>
          <ul className="space-y-0.5 border-t border-ink/10 pt-2 text-xs">
            {s.exercises.slice(0, 3).map((e) => (
              <li key={e.name} className="flex justify-between gap-2">
                <span className="truncate text-ink-soft">{e.name}</span>
                <span className="shrink-0 text-ink-muted tabular-nums">{e.sets} {e.sets === 1 ? "set" : "sets"}</span>
              </li>
            ))}
            {more > 0 && <li className="text-ink-muted">and {more} more</li>}
          </ul>
        </>
      ) : (
        <div className="text-xs text-ink-soft">No exercises aimed at this muscle in this period.</div>
      )}
      {s.assistSets > 0 && (
        <div className="text-xs text-ink-muted">
          Also worked in {s.assistSets} {s.assistSets === 1 ? "set" : "sets"} of other exercises.
        </div>
      )}
    </div>
  );
}
