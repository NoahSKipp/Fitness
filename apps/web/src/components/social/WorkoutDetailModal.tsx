import { useMemo, useState } from "react";
import { ChevronRight, Flame, Heart, Pencil, Share2, StickyNote, Trophy } from "lucide-react";
import { MUSCLE_GROUP_LABELS, formatDuration, formatWeight, type MuscleGroup } from "@anvil/shared";
import type { SocialPost, SocialPostExercise } from "../../lib/types";
import { Modal } from "../ui/primitives";
import { cardFromPost } from "../../lib/share-card";
import { ShareCardModal } from "./ShareCardModal";
import { ExerciseThumbnail } from "../workout/ExerciseMedia";
import { ExerciseDetailModal } from "../workout/ExerciseDetailModal";
import { PrLine } from "../workout/PrLine";
import { SetTypeMark } from "../workout/SetTypeMark";
import { HeartRateTimelineChart } from "../workout/HeartRateTimelineChart";

type PostWorkout = NonNullable<SocialPost["workout"]>;

function setNumbers(sets: NonNullable<SocialPostExercise["sets"]>): number[] {
  let n = 0;
  return sets.map((s) => (s.set_type === "normal" ? ++n : n));
}

function setValue(s: NonNullable<SocialPostExercise["sets"]>[number], unit: "kg" | "lb"): string {
  if (s.distance_km != null) {
    const t = s.duration_seconds ? ` · ${formatDuration(s.duration_seconds)}` : "";
    return `${s.distance_km} km${t}`;
  }
  const w = s.weight_kg ?? 0;
  const r = s.reps ?? 0;
  if (w > 0 && r > 0) return `${Math.round(formatWeight(w, unit) * 10) / 10} ${unit} × ${r}`;
  if (r > 0) return `${r} reps`;
  if (s.duration_seconds) return formatDuration(s.duration_seconds);
  return "–";
}

export function WorkoutDetailModal({
  open,
  onOpenChange,
  title,
  workout,
  unit,
  onEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  workout: PostWorkout;
  unit: "kg" | "lb";
  /** Set for your own workouts: opens the editor. */
  onEdit?: () => void;
}) {
  const [allMuscles, setAllMuscles] = useState(false);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const shareData = useMemo(() => cardFromPost(title, workout, unit), [title, workout, unit]);

  const split = useMemo(() => {
    const m = new Map<string, number>();
    let total = 0;
    for (const ex of workout.exercises) {
      m.set(ex.primary_muscle, (m.get(ex.primary_muscle) ?? 0) + ex.sets_count);
      total += ex.sets_count;
    }
    return Array.from(m.entries())
      .map(([muscle, sets]) => ({ muscle, pct: total ? Math.round((sets / total) * 100) : 0 }))
      .sort((a, b) => b.pct - a.pct);
  }, [workout.exercises]);
  const shownSplit = allMuscles ? split : split.slice(0, 3);

  const hasHr = Boolean(workout.avg_heart_rate_bpm || (workout.heart_rate_samples?.length ?? 0) > 0);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      maxWidth="max-w-xl"
      fullScreenMobile
      bodyClassName="px-0 sm:px-0 py-0"
    >
      <div className="px-4 py-4 space-y-6">
        <div className="flex justify-end gap-2">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ink/[0.06] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" /> Edit workout
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ink/[0.06] cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Share card
          </button>
        </div>
        <ExerciseDetailModal exerciseId={exerciseId} onClose={() => setExerciseId(null)} />
        <ShareCardModal open={shareOpen} onOpenChange={setShareOpen} data={shareData} />
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <Stat label="Time">{formatDuration(workout.duration_seconds)}</Stat>
          <Stat label="Volume">
            {Math.round(formatWeight(workout.total_volume_kg, unit)).toLocaleString()} {unit}
          </Stat>
          <Stat label="Sets">{workout.total_sets}</Stat>
          {workout.pr_count > 0 && (
            <Stat label="Records">
              <span className="flex items-center gap-1 text-warning">
                <Trophy className="w-4 h-4 text-warning" />
                {workout.pr_count}
              </span>
            </Stat>
          )}
          {workout.avg_heart_rate_bpm ? (
            <Stat label="Avg HR">
              <span className="flex items-center gap-1 text-heart">
                <Heart className="w-3.5 h-3.5 fill-heart text-heart" />
                {workout.avg_heart_rate_bpm}
              </span>
            </Stat>
          ) : null}
          {workout.active_calories_kcal ? (
            <Stat label="Calories">
              <span className="flex items-center gap-1 text-warning">
                <Flame className="w-4 h-4" />
                {Math.round(workout.active_calories_kcal)}
              </span>
            </Stat>
          ) : null}
        </div>

        {split.length > 0 && (
          <section>
            <h3 className="text-lg font-bold text-ink mb-3">Muscle split</h3>
            <div className="space-y-3">
              {shownSplit.map((r) => (
                <div key={r.muscle}>
                  <div className="text-sm text-ink-soft mb-1">
                    {MUSCLE_GROUP_LABELS[r.muscle as MuscleGroup] ?? r.muscle}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-3 rounded-sm bg-ink" style={{ width: `${Math.max(4, r.pct * 0.8)}%` }} />
                    <span className="text-sm text-ink-muted tabular-nums">{r.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
            {split.length > 3 && (
              <button
                type="button"
                onClick={() => setAllMuscles((v) => !v)}
                className="mt-3 text-sm font-medium text-ink cursor-pointer"
              >
                {allMuscles ? "Show less" : `Show ${split.length - 3} more`}
              </button>
            )}
          </section>
        )}

        {hasHr && (
          <HeartRateTimelineChart
            avgBpm={workout.avg_heart_rate_bpm}
            maxBpm={workout.max_heart_rate_bpm}
            minBpm={workout.min_heart_rate_bpm}
            activeCaloriesKcal={null}
            deviceName={workout.wear_device_name}
            startTime={workout.start_time}
            durationSeconds={workout.duration_seconds}
            samples={workout.heart_rate_samples}
            timeline={workout.exercise_timeline}
          />
        )}
      </div>

      <section className="pb-6">
        <h3 className="px-4 text-lg font-bold text-ink mb-1">Workout</h3>
        {workout.exercises.map((ex, i) => {
          const numbers = setNumbers(ex.sets ?? []);
          return (
            <div key={`${ex.exercise_id}-${i}`} className="border-t border-ink/[0.06] first:border-t-0 pt-4">
              <button
                type="button"
                onClick={() => setExerciseId(ex.exercise_id)}
                className="flex w-full items-center gap-3 px-4 text-left cursor-pointer active:opacity-70"
              >
                <ExerciseThumbnail name={ex.name} imageUrls={ex.image_urls} className="w-10 h-10 rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold text-ink-soft">{ex.name}</div>
                  <PrLine prs={ex.prs} unit={unit} className="mt-0.5" />
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 text-ink-faint" />
              </button>
              {ex.notes && (
                <div className="flex gap-2 px-4 mt-2 text-sm text-ink-muted">
                  <StickyNote className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line">{ex.notes}</span>
                </div>
              )}
              <div className="grid grid-cols-[3rem_1fr] px-4 mt-3 text-xs uppercase tracking-wide text-ink-faint">
                <span className="w-7 text-center">Set</span>
                <span>Weight &amp; reps</span>
              </div>
              <div className="mt-1">
                {(ex.sets ?? []).length === 0 ? (
                  <div className="px-4 py-3 text-sm text-ink-muted">
                    {ex.sets_count} sets{ex.best_set_label ? ` · best ${ex.best_set_label}` : ""}
                  </div>
                ) : (
                  (ex.sets ?? []).map((s, j) => (
                    <div
                      key={j}
                      className={`grid grid-cols-[3rem_1fr] items-center px-4 py-3 text-base ${j % 2 === 0 ? "bg-ink/[0.04]" : ""}`}
                    >
                      <span className="w-7 text-center font-bold tabular-nums text-ink">
                        <SetTypeMark type={s.set_type} number={numbers[j]} />
                      </span>
                      <span className="text-ink tabular-nums">
                        {setValue(s, unit)}
                        {s.rpe ? <span className="ml-2 text-xs text-ink-faint">RPE {s.rpe}</span> : null}
                        <PrLine prs={s.prs} unit={unit} className="mt-0.5" />
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </section>
    </Modal>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-ink-faint">{label}</div>
      <div className="text-base font-bold text-ink tabular-nums leading-tight">{children}</div>
    </div>
  );
}
