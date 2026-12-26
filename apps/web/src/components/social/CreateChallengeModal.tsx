import { useCallback, useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, Globe, Lock, Plus, X } from "lucide-react";
import {
  CHALLENGE_METRIC_IDS,
  CHALLENGE_METRICS,
  challengeAccepts,
  MAX_CHALLENGE_EXERCISES,
  todayIsoDate,
  type ChallengeMetric,
} from "@anvil/shared";
import { apiPost } from "../../lib/api";
import { daysFrom, goalInput } from "../../lib/challenges";
import type { Challenge, Exercise } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Input, Label, Modal, SegmentedTabs, cn, useToast } from "../ui/primitives";
import { ExercisePickerModal } from "../workout/ExercisePickerModal";
import { MetricIcon } from "./ChallengeCard";

const ABOUT: Record<ChallengeMetric, string> = {
  workouts: "Every finished workout counts once.",
  active_days: "Days with at least one workout.",
  streak: "The most training days in a row.",
  duration: "Total time of all workouts.",
  volume: "Weight times reps, warm-ups left out.",
  sets: "Every completed set, warm-ups included.",
  reps: "Every completed rep, warm-ups left out.",
  distance: "Kilometres run, rowed or cycled.",
  exercise_time: "Time held or spent on the exercises you choose.",
  heaviest: "The heaviest set of each exercise you choose, added up.",
  one_rm: "The best estimated 1 rep max of each exercise, added up.",
  one_rm_gain: "How far the estimated 1 rep max rises above the best from before the start.",
  one_rm_gain_pct: "The same in percent, so lighter and stronger lifters compete evenly.",
};
const LENGTHS = [
  { id: "7", label: "1 week" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "own", label: "Custom" },
] as const;

export function CreateChallengeModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: Challenge) => void }) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="New challenge" fullScreenMobile>
      <Form onCreated={onCreated} />
    </Modal>
  );
}

function Form({ onCreated }: { onCreated: (c: Challenge) => void }) {
  const { toast } = useToast();
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<ChallengeMetric>("workouts");
  const [choosing, setChoosing] = useState(false);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [picking, setPicking] = useState(false);
  const [start, setStart] = useState(todayIsoDate());
  const [length, setLength] = useState<(typeof LENGTHS)[number]["id"]>("30");
  const [ownEnd, setOwnEnd] = useState(daysFrom(todayIsoDate(), 30));
  const [goal, setGoal] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");

  const rule = CHALLENGE_METRICS[metric].exercises;
  const end = length === "own" ? ownEnd : start ? daysFrom(start, Number(length)) : "";
  const goalIn = goalInput(metric, unit);
  const goalNumber = Number(goal.replace(",", "."));
  const wrongGoal = goal.trim() !== "" && !(goalNumber > 0);
  const accepts = useCallback((e: Exercise) => !e.is_custom && challengeAccepts(metric, e.tracking_type), [metric]);

  // What was chosen for another kind may not fit this one
  useEffect(() => {
    setExercises((list) => (rule === "none" ? [] : list.filter(accepts)));
    setGoal("");
  }, [accepts, rule]);

  const create = useMutation({
    mutationFn: () =>
      apiPost<Challenge>("/api/v1/challenges", {
        title: title.trim(),
        metric,
        visibility,
        exercise_ids: exercises.map((e) => e.id),
        goal: goal.trim() ? goalIn.store(goalNumber) : null,
        start_date: start,
        end_date: end,
      }),
    onSuccess: onCreated,
    onError: (e: Error) => toast(e.message, "error"),
  });

  const missing =
    title.trim().length < 2
      ? "Give it a name"
      : rule === "required" && exercises.length === 0
        ? "Choose an exercise"
        : !start || !end || end < start
          ? "Check the dates"
          : wrongGoal
            ? "Check the goal"
            : null;

  return (
    <div className="space-y-6">
      <div>
        <Label htmlFor="challenge-name">Name</Label>
        <Input id="challenge-name" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bench press spring" maxLength={60} />
      </div>

      <div>
        <Label>What counts</Label>
        <div className="overflow-hidden rounded-xl border border-ink/[0.08]" role="radiogroup" aria-label="What counts">
          {(choosing ? CHALLENGE_METRIC_IDS : [metric]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === metric}
              onClick={() => {
                setMetric(id);
                setChoosing((c) => !c);
              }}
              className={cn(
                "flex w-full cursor-pointer items-center gap-3 border-b border-ink/[0.06] px-3.5 py-3 text-left last:border-b-0",
                id === metric ? "bg-ink/10" : "hover:bg-ink/[0.04]"
              )}
            >
              <MetricIcon metric={id} className={cn("h-5 w-5 shrink-0", id === metric ? "text-ink" : "text-ink-muted")} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{CHALLENGE_METRICS[id].label}</span>
                <span className="block text-xs leading-snug text-ink-muted">{ABOUT[id]}</span>
              </span>
              {!choosing && <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />}
            </button>
          ))}
        </div>
      </div>

      {rule !== "none" && (
        <div>
          <Label>Exercises</Label>
          {exercises.length === 0 ? (
            <p className="mb-2 text-sm text-ink-muted">
              {rule === "required" ? "Choose one, or several to add them up." : "All exercises count. Choose some to count only those."}
            </p>
          ) : (
            <ul className="mb-2 flex flex-wrap gap-2">
              {exercises.map((e) => (
                <li key={e.id} className="flex min-w-0 items-center gap-1 rounded-lg bg-raised py-1 pl-3 pr-1 text-sm font-medium text-ink">
                  <span className="truncate">{e.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${e.name}`}
                    onClick={() => setExercises((list) => list.filter((x) => x.id !== e.id))}
                    className="shrink-0 cursor-pointer rounded-md p-1.5 text-ink-muted hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="secondary" size="sm" disabled={exercises.length >= MAX_CHALLENGE_EXERCISES} onClick={() => setPicking(true)}>
            <Plus className="h-4 w-4" /> {exercises.length > 0 ? "Add more" : "Choose exercises"}
          </Button>
        </div>
      )}

      <div>
        <Label>How long</Label>
        <SegmentedTabs items={LENGTHS} value={length} onChange={setLength} />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="challenge-start">First day</Label>
            <Input id="challenge-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="challenge-end">Last day</Label>
            <Input
              id="challenge-end"
              type="date"
              value={end}
              min={start}
              onChange={(e) => {
                setOwnEnd(e.target.value);
                setLength("own");
              }}
            />
          </div>
        </div>
      </div>

      <div>
        <Label htmlFor="challenge-goal">Goal for everyone (optional)</Label>
        <div className="flex items-center gap-3">
          <Input id="challenge-goal" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="No goal" className="flex-1" />
          <span className="text-sm font-medium text-ink-muted">{goalIn.unit}</span>
        </div>
      </div>

      <div>
        <Label>Who can join</Label>
        <div className="space-y-2" role="radiogroup" aria-label="Who can join">
          {(
            [
              { id: "public", icon: Globe, label: "Public", text: "Listed for everyone here. Anyone can join and see the standings." },
              { id: "private", icon: Lock, label: "Private", text: "Only friends you invite and people with the code." },
            ] as const
          ).map(({ id, icon: Icon, label, text }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={visibility === id}
              onClick={() => setVisibility(id)}
              className={cn(
                "press flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left",
                visibility === id ? "border-ink/40 bg-ink/10" : "border-ink/[0.08]"
              )}
            >
              <Icon className={cn("h-5 w-5 shrink-0", visibility === id ? "text-ink" : "text-ink-muted")} />
              <span>
                <span className="block text-sm font-semibold text-ink">{label}</span>
                <span className="block text-xs leading-snug text-ink-muted">{text}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <Button className="w-full" disabled={missing !== null || create.isPending} onClick={() => create.mutate()}>
        {missing ?? "Create challenge"}
      </Button>

      <ExercisePickerModal
        open={picking}
        onOpenChange={setPicking}
        multiSelect
        title="Choose exercises"
        accepts={accepts}
        onSelectMultiple={(list) =>
          setExercises((now) => [...now, ...list.filter((e) => !now.some((x) => x.id === e.id))].slice(0, MAX_CHALLENGE_EXERCISES))
        }
      />
    </div>
  );
}
