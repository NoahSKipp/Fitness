import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Scale } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RANK_LIFT_LABELS, formatWeight, type RankLift, type RankTier } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import type { PublicProfile, SocialPost, SocialUser } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { RankBadge } from "../ui/RankBadge";
import { Card, Modal } from "../ui/primitives";
import { PostPhotos } from "./PostPhotos";

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  return Math.round(n).toLocaleString();
}

/** Photos from the user's posts, newest first, shown above the profile header. */
export function ProfileMediaStrip({ posts }: { posts: SocialPost[] }) {
  const [open, setOpen] = useState<SocialPost | null>(null);
  const withPhotos = posts.filter((p) => p.photo_url);
  if (withPhotos.length === 0) return null;
  return (
    <>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Posted photos">
        {withPhotos.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setOpen(p)}
            className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-ink/[0.05] cursor-pointer"
            aria-label={`Photo from ${p.title}`}
          >
            <img src={p.photo_url!} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      <Modal
        open={open !== null}
        onOpenChange={(o) => !o && setOpen(null)}
        title={open?.title ?? "Photo"}
        description={open ? new Date(open.created_at).toLocaleDateString() : undefined}
        maxWidth="max-w-lg"
      >
        {open?.review_year ? <PostPhotos post={open} /> : open?.photo_url && <img src={open.photo_url} alt={open.title} className="w-full rounded-xl" />}
        {open?.caption && <p className="mt-3 text-sm text-ink-soft">{open.caption}</p>}
      </Modal>
    </>
  );
}

function weekLabel(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-ink-faint">{label}</div>
      <div className="text-lg font-bold text-ink tabular-nums leading-tight truncate">
        {value}
        {sub && <span className="text-xs font-semibold text-ink-muted ml-1">{sub}</span>}
      </div>
    </div>
  );
}

/** Profile summary: counts, weekly hours chart, compare entry point. */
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
    label: w.week_start,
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
            <div className="text-xs text-ink-faint">Hours per week · last 12 weeks</div>
            <div className="text-xs text-ink-faint">Best {best.toFixed(1)} h</div>
          </div>
          <div className="h-36 mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeks} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  tickFormatter={weekLabel}
                  interval={2}
                  tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={12}
                />
                <YAxis
                  width={30}
                  tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }}
                  axisLine={false}
                  tickLine={false}
                  tickCount={3}
                  allowDecimals
                  tickFormatter={(v) => `${v}h`}
                />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.05)" }}
                  contentStyle={{ background: "#14120f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v) => [`${v} h`, "Training"]}
                  labelFormatter={(l) => `Week of ${weekLabel(String(l))}`}
                />
                <Bar dataKey="hours" fill="var(--color-accent)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 text-center text-xs text-ink-faint">Week starting · hours trained</div>
        </div>
      </Card>

      {profile.friendship_status !== "self" && (
        <button
          type="button"
          onClick={onCompare}
          className="w-full flex items-center justify-between gap-3 rounded-2xl border border-ink/[0.08] bg-well px-4 py-3 text-left hover:border-ink/40 cursor-pointer"
        >
          <span className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-ink/10 text-ink-soft flex items-center justify-center">
              <Scale className="w-4.5 h-4.5" />
            </span>
            <span>
              <span className="block text-sm font-semibold text-ink">Compare</span>
              <span className="block text-xs text-ink-faint">Your lifts and stats side by side</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-ink-faint" />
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
        <span className={meWins ? "font-bold text-ink" : "text-ink-muted"}>
          {mine === null ? "–" : fmt(m)}
          {mine !== null && unit && <span className="text-xs ml-0.5">{unit}</span>}
        </span>
        <span className="text-xs text-ink-faint px-2 text-center">{label}</span>
        <span className={themWins ? "font-bold text-ink" : "text-ink-muted"}>
          {theirs === null ? "–" : fmt(t)}
          {theirs !== null && unit && <span className="text-xs ml-0.5">{unit}</span>}
        </span>
      </div>
      <div className="mt-1.5 flex h-1.5 rounded-full overflow-hidden bg-ink/[0.05]">
        <div className={meWins ? "bg-ink" : "bg-ink/15"} style={{ width: `${mw}%` }} />
        <div className={themWins ? "bg-success" : "bg-success/45"} style={{ width: `${100 - mw}%` }} />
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
        <div className="py-10 text-center text-xs text-ink-faint">
          {error ? (error instanceof Error ? error.message : "Could not load comparison") : "Loading..."}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="text-ink-soft truncate max-w-[45%]">{me?.display_name ?? "You"}</span>
            <span className="text-success truncate max-w-[45%]">{data.them.user.display_name}</span>
          </div>

          <div className="divide-y divide-ink/[0.05]">
            <Row label="Workouts" mine={data.me.workouts} theirs={data.them.workouts} />
            <Row label="Volume" mine={Math.round(formatWeight(data.me.volume_kg, weightUnit))} theirs={Math.round(formatWeight(data.them.volume_kg, weightUnit))} unit={weightUnit} />
            <Row label="Hours trained" mine={data.me.hours} theirs={data.them.hours} fmt={(n) => n.toFixed(1)} unit="h" />
            <Row label="Sets" mine={data.me.sets} theirs={data.them.sets} />
            <Row label="Last 30 days" mine={data.me.workouts_last_30d} theirs={data.them.workouts_last_30d} />
          </div>

          <div>
            <div className="text-xs font-semibold text-ink-muted mb-1">Estimated 1RM</div>
            <div className="divide-y divide-ink/[0.05]">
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
