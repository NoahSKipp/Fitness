import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Scale } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { RANK_LIFT_LABELS, formatWeight, type RankLift, type RankTier } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import type { PublicProfile, SocialUser } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { RankBadge } from "../ui/RankBadge";
import { Card, Modal } from "../ui/primitives";

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  return Math.round(n).toLocaleString();
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-[#8a8178]">{label}</div>
      <div className="text-lg font-bold text-white tabular-nums leading-tight truncate">
        {value}
        {sub && <span className="text-xs font-semibold text-[#a39a91] ml-1">{sub}</span>}
      </div>
    </div>
  );
}

/** Hevy-style profile summary: counts, weekly hours chart, compare entry point. */
export function ProfileStatsPanel({
  profile,
  weightUnit,
  onCompare,
}: {
  profile: PublicProfile;
  weightUnit: "kg" | "lb";
  onCompare: () => void;
}) {
  const s = profile.stats;
  const weeks = (s.weekly_hours ?? []).map((w) => ({
    label: w.week_start.slice(5),
    hours: w.hours,
  }));
  const total12 = weeks.reduce((a, w) => a + w.hours, 0);
  const avg = weeks.length ? total12 / weeks.length : 0;
  const best = weeks.reduce((a, w) => Math.max(a, w.hours), 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Workouts" value={s.total_workouts} />
        <Stat label="Followers" value={s.followers_count ?? 0} />
        <Stat label="Following" value={s.following_count ?? 0} />
      </div>

      <Card className="p-3.5 space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <Stat
            label="Total volume"
            value={compact(formatWeight(s.total_volume_kg, weightUnit))}
            sub={weightUnit}
          />
          <Stat label="This week" value={s.weekly_workouts} sub="workouts" />
          <Stat label="Avg / week" value={avg.toFixed(1)} sub="h" />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <div className="text-[11px] text-[#8a8178]">Hours per week · last 12 weeks</div>
            <div className="text-[11px] text-[#8a8178]">Best {best.toFixed(1)} h</div>
          </div>
          <div className="h-24 mt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeks} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="label" hide />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.05)" }}
                  contentStyle={{ background: "#14120f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v) => [`${v} h`, "Training"]}
                  labelFormatter={(l) => `Week of ${l}`}
                />
                <Bar dataKey="hours" fill="var(--color-accent)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Card>

      {profile.friendship_status !== "self" && (
        <button
          type="button"
          onClick={onCompare}
          className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0d0c0a] px-4 py-3 text-left hover:border-accent/40 cursor-pointer"
        >
          <span className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-accent/15 text-accent-soft flex items-center justify-center">
              <Scale className="w-4.5 h-4.5" />
            </span>
            <span>
              <span className="block text-sm font-semibold text-white">Compare</span>
              <span className="block text-xs text-[#8a8178]">Your lifts and stats side by side</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#8a8178]" />
        </button>
      )}
    </div>
  );
}

interface CompareSide {
  user: SocialUser;
  workouts: number;
  volume_kg: number;
  hours: number;
  sets: number;
  workouts_last_30d: number;
  bodyweight_kg: number | null;
  lifts: Array<{ lift: RankLift; best_1rm_kg: number | null; ratio: number | null; tier: string | null }>;
}
interface CompareResponse {
  me: CompareSide;
  them: CompareSide;
}

function Row({
  label,
  mine,
  theirs,
  fmt = (n: number) => n.toLocaleString(),
  unit,
}: {
  label: string;
  mine: number | null;
  theirs: number | null;
  fmt?: (n: number) => string;
  unit?: string;
}) {
  const m = mine ?? 0;
  const t = theirs ?? 0;
  const total = m + t;
  const mw = total > 0 ? (m / total) * 100 : 50;
  const meWins = m > t;
  const themWins = t > m;
  return (
    <div className="py-2.5">
      <div className="flex items-center justify-between text-sm tabular-nums">
        <span className={meWins ? "font-bold text-white" : "text-[#a39a91]"}>
          {mine === null ? "–" : fmt(m)}
          {mine !== null && unit && <span className="text-[11px] ml-0.5">{unit}</span>}
        </span>
        <span className="text-[11px] text-[#8a8178] px-2 text-center">{label}</span>
        <span className={themWins ? "font-bold text-white" : "text-[#a39a91]"}>
          {theirs === null ? "–" : fmt(t)}
          {theirs !== null && unit && <span className="text-[11px] ml-0.5">{unit}</span>}
        </span>
      </div>
      <div className="mt-1.5 flex h-1.5 rounded-full overflow-hidden bg-white/[0.05]">
        <div className={meWins ? "bg-accent" : "bg-accent/45"} style={{ width: `${mw}%` }} />
        <div className={themWins ? "bg-[#34D399]" : "bg-[#34D399]/45"} style={{ width: `${100 - mw}%` }} />
      </div>
    </div>
  );
}

export function CompareModal({
  other,
  weightUnit,
  onClose,
}: {
  other: SocialUser | null;
  weightUnit: "kg" | "lb";
  onClose: () => void;
}) {
  const me = useAuthStore((s) => s.user);
  const { data, isLoading, error } = useQuery({
    queryKey: ["social-compare", other?.id],
    queryFn: () => apiGet<CompareResponse>(`/api/v1/social/compare/${other!.id}`),
    enabled: Boolean(other),
  });

  return (
    <Modal
      open={Boolean(other)}
      onOpenChange={(o) => !o && onClose()}
      title="Compare"
      description={other ? `You vs ${other.display_name}` : undefined}
      maxWidth="max-w-md"
      fullScreenMobile
    >
      {isLoading || !data ? (
        <div className="py-10 text-center text-xs text-[#8a8178]">
          {error ? (error instanceof Error ? error.message : "Could not load comparison") : "Loading..."}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="text-accent-soft truncate max-w-[45%]">{me?.display_name ?? "You"}</span>
            <span className="text-[#34D399] truncate max-w-[45%]">{data.them.user.display_name}</span>
          </div>

          <div className="divide-y divide-white/[0.05]">
            <Row label="Workouts" mine={data.me.workouts} theirs={data.them.workouts} />
            <Row label="Volume" mine={Math.round(formatWeight(data.me.volume_kg, weightUnit))} theirs={Math.round(formatWeight(data.them.volume_kg, weightUnit))} unit={weightUnit} />
            <Row label="Hours trained" mine={data.me.hours} theirs={data.them.hours} fmt={(n) => n.toFixed(1)} unit="h" />
            <Row label="Sets" mine={data.me.sets} theirs={data.them.sets} />
            <Row label="Last 30 days" mine={data.me.workouts_last_30d} theirs={data.them.workouts_last_30d} />
          </div>

          <div>
            <div className="text-xs font-semibold text-[#a39a91] mb-1">Estimated 1RM</div>
            <div className="divide-y divide-white/[0.05]">
              {data.me.lifts.map((l, i) => {
                const t = data.them.lifts[i];
                return (
                  <div key={l.lift} className="flex items-center gap-2">
                    <div className="w-9 shrink-0 flex justify-center">
                      {(l.tier ?? t?.tier) && (
                        <RankBadge
                          tier={(l.tier ?? t?.tier) as RankTier}
                          size={26}
                          label={undefined}
                        />
                      )}
                    </div>
                    <div className="flex-1">
                      <Row
                        label={RANK_LIFT_LABELS[l.lift]}
                        mine={l.best_1rm_kg === null ? null : Math.round(formatWeight(l.best_1rm_kg, weightUnit))}
                        theirs={!t || t.best_1rm_kg === null ? null : Math.round(formatWeight(t.best_1rm_kg, weightUnit))}
                        unit={weightUnit}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
