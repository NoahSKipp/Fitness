import { useQuery } from "@tanstack/react-query";
import { RANK_LABELS, RANK_LIFT_LABELS, formatWeight, type RankLift, type RankResult } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import { useAuthStore } from "../../stores/auth-store";
import { RankBadge } from "../ui/RankBadge";
import { Card, cn } from "../ui/primitives";

interface RanksResponse {
  sex: "male" | "female" | null;
  bodyweight_kg: number | null;
  needs: Array<"sex" | "bodyweight">;
  lifts: Array<{ lift: RankLift; best_1rm_kg: number | null; rank: RankResult | null }>;
  selected: RankLift[];
}

const SHORT: Record<RankLift, string> = { squat: "SQ", bench: "BP", deadlift: "DL", ohp: "OHP", row: "ROW" };

export function RanksCard() {
  const user = useAuthStore((s) => s.user);
  const update = useAuthStore((s) => s.updatePreferences);
  const unit = user?.weight_unit ?? "kg";
  const { data, refetch } = useQuery({
    queryKey: ["ranks"],
    queryFn: () => apiGet<RanksResponse>("/api/v1/ranks"),
  });
  if (!data) return null;

  const toggle = async (lift: RankLift) => {
    const cur = data.selected;
    const next = cur.includes(lift) ? cur.filter((l) => l !== lift) : [...cur, lift].slice(-3);
    await update({ profile_badges: next });
    await refetch();
  };

  return (
    <Card className="p-5 space-y-4">
      <div>
        <h3 className="text-lg font-bold text-white">Strength ranks</h3>
        <p className="text-sm text-[#8a8178]">
          Bronze to Champion, based on your best estimated 1RM relative to bodyweight and sex. Pick up to 3 to show on your profile.
        </p>
      </div>

      {data.needs.includes("sex") && (
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3 space-y-2">
          <p className="text-sm text-white">Standards differ by sex. Which table should we use?</p>
          <div className="flex gap-2">
            {(["male", "female"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={async () => {
                  await update({ sex: s });
                  await refetch();
                }}
                className="flex-1 rounded-full bg-white/[0.06] hover:bg-white/[0.1] py-2 text-sm font-semibold text-white cursor-pointer capitalize"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      {data.needs.includes("bodyweight") && (
        <p className="text-sm text-amber-300">Log your bodyweight (Dashboard → body weight) to unlock ranks.</p>
      )}

      <div className="divide-y divide-white/[0.06]">
        {data.lifts.map(({ lift, best_1rm_kg, rank }) => {
          const picked = data.selected.includes(lift);
          return (
            <div key={lift} className="flex items-center gap-3 py-3">
              <RankBadge tier={rank?.tier ?? null} size={56} label={rank?.tier ? SHORT[lift] : undefined} />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{RANK_LIFT_LABELS[lift]}</span>
                  <span className="text-xs text-[#8a8178] tabular-nums">
                    {best_1rm_kg ? `${formatWeight(best_1rm_kg, unit)} ${unit}` : "No 1RM yet"}
                  </span>
                </div>
                <div className="text-xs text-[#a39a91] mt-0.5">
                  {rank
                    ? `${rank.tier ? RANK_LABELS[rank.tier] : "Unranked"} · ${rank.ratio}× bodyweight`
                    : "Unranked"}
                </div>
                {rank && rank.next_tier && rank.next_target_kg && (
                  <>
                    <div className="h-1.5 rounded-full bg-white/[0.07] mt-1.5 overflow-hidden">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(rank.progress * 100)}%` }} />
                    </div>
                    <div className="text-[11px] text-[#6f675f] mt-1">
                      {formatWeight(rank.next_target_kg, unit)} {unit} for {RANK_LABELS[rank.next_tier]}
                    </div>
                  </>
                )}
              </div>
              {rank?.tier && (
                <button
                  type="button"
                  onClick={() => toggle(lift)}
                  aria-pressed={picked}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors",
                    picked ? "bg-accent text-on-accent" : "bg-white/[0.06] text-[#a39a91] hover:text-white"
                  )}
                >
                  {picked ? "Shown" : "Show"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
