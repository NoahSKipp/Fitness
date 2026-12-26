import {
  CalendarCheck, Dumbbell, Flame, Hash, Layers, Lock, MapPin, Medal, Repeat, Timer, TrendingUp, Trophy, Users, Weight, type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { challengeTime, exercisesText, metricLabel, raceText, scoreText } from "../../lib/challenges";
import type { Challenge, ChallengeSummary } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Card, cn } from "../ui/primitives";

const ICON: Record<string, LucideIcon> = {
  workouts: Dumbbell,
  active_days: CalendarCheck,
  streak: Flame,
  duration: Timer,
  volume: Weight,
  sets: Layers,
  reps: Repeat,
  distance: MapPin,
  exercise_time: Timer,
  heaviest: Medal,
  one_rm: Trophy,
  one_rm_gain: TrendingUp,
  one_rm_gain_pct: TrendingUp,
};

export function MetricIcon({ metric, className }: { metric: string; className?: string }) {
  const Icon = ICON[metric] ?? Hash;
  return <Icon className={className} />;
}

export function TimeBar({ challenge }: { challenge: ChallengeSummary }) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-ink/10" aria-hidden="true">
      <div
        className={cn("h-full rounded-full", challenge.status === "active" ? "bg-accent" : "bg-ink/30")}
        style={{ width: `${Math.max(challenge.status === "active" ? 3 : 0, challengeTime(challenge).done * 100)}%` }}
      />
    </div>
  );
}

/** A challenge in a list. With standings it shows how the user is doing. */
export function ChallengeCard({ challenge: c, onOpen, footer }: { challenge: ChallengeSummary | Challenge; onOpen: () => void; footer?: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const unit = user?.weight_unit ?? "kg";
  const me = user?.id ?? "";
  const mine = "standings" in c ? c.standings.find((s) => s.user_id === me) : undefined;
  const race = "standings" in c ? raceText(c, me, unit) : null;
  const exercises = exercisesText(c);
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={onOpen} className="block w-full cursor-pointer p-4 text-left transition-colors hover:bg-ink/[0.03]">
        <span className="flex items-start gap-3">
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
              c.status === "active" ? "bg-accent/15 text-accent" : "bg-raised text-ink-muted"
            )}
          >
            <MetricIcon metric={c.metric} className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-xl font-bold leading-tight text-ink">{c.title}</span>
            <span className="mt-0.5 block text-sm leading-snug text-ink-muted">
              {metricLabel(c.metric)}
              {exercises && ` · ${exercises}`}
            </span>
          </span>
          {mine && c.status !== "upcoming" && (
            <span className="shrink-0 text-right">
              <span className={cn("block font-display text-3xl font-bold leading-none tabular-nums", mine.rank === 1 && mine.score > 0 ? "text-warning" : "text-ink")}>
                {mine.score > 0 ? `#${mine.rank}` : "–"}
              </span>
              <span className="mt-1 block text-xs font-medium tabular-nums text-ink-muted">{scoreText(c.metric, mine.score, unit)}</span>
            </span>
          )}
        </span>
        {race && <span className="mt-3 block text-sm font-medium text-ink-soft">{race}</span>}
        <span className="mt-3 block">
          <TimeBar challenge={c} />
        </span>
        <span className="mt-2 flex items-center justify-between gap-3 text-xs font-medium text-ink-muted">
          <span>{challengeTime(c).text}</span>
          <span className="flex items-center gap-3">
            {c.visibility === "private" && (
              <span className="flex items-center gap-1">
                <Lock className="h-3.5 w-3.5" /> Private
              </span>
            )}
            <span className="flex items-center gap-1 tabular-nums" aria-label={`${c.member_count} taking part`}>
              <Users className="h-3.5 w-3.5" /> {c.member_count}
            </span>
          </span>
        </span>
      </button>
      {footer && <div className="flex gap-2 border-t border-ink/[0.07] px-4 py-3">{footer}</div>}
    </Card>
  );
}
