import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Flame } from "lucide-react";
import { MEAL_SLOTS, addDaysIsoDate, todayIsoDate, type MealSlot } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import { UserAvatar } from "../layout/AppShell";
import { Card, Modal, cn } from "../ui/primitives";

interface Macros {
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}
interface FriendUser {
  id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
}
interface Overview {
  user: FriendUser;
  target: Macros;
  totals: Macros;
  entry_count: number;
}
interface Detail extends Overview {
  date: string;
  meals: Record<MealSlot, Array<Macros & { name: string; brand: string | null }>>;
}

const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

function calColor(total: number, target: number) {
  if (target <= 0 || total === 0) return "var(--color-ink-faint)";
  const r = total / target;
  if (r > 1.1) return "var(--color-danger)";
  if (r >= 0.85) return "var(--color-success)";
  return "var(--color-warning)";
}

function MacroBar({ label, value, target, color }: { label: string; value: number; target: number; color: string }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-ink-muted">{label}</span>
        <span className="font-mono tabular-nums text-ink">
          {Math.round(value)}
          {target > 0 && <span className="text-ink-faint">/{Math.round(target)}g</span>}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-ink/[0.07] overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

export function FriendsNutritionSection() {
  const [openId, setOpenId] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["friends-nutrition"],
    queryFn: () => apiGet<{ friends: Array<Overview & { date: string }> }>("/api/v1/nutrition/friends"),
  });
  const list = data?.friends ?? [];
  if (list.length === 0) return null;

  return (
    <>
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
          <Flame className="w-3.5 h-3.5 text-warning" /> Friends' nutrition today
        </div>
        <div className="grid gap-2.5">
          {list.map((f) => {
            const pct = f.target.calories_kcal > 0 ? Math.min(100, (f.totals.calories_kcal / f.target.calories_kcal) * 100) : 0;
            const color = calColor(f.totals.calories_kcal, f.target.calories_kcal);
            return (
              <button
                key={f.user.id}
                type="button"
                onClick={() => setOpenId(f.user.id)}
                className="text-left rounded-xl bg-well border border-ink/[0.06] hover:border-ink/[0.14] p-3 space-y-2.5 cursor-pointer transition-colors press"
              >
                <div className="flex items-center gap-3">
                  <UserAvatar name={f.user.display_name} avatarUrl={f.user.avatar_url} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-ink truncate">{f.user.display_name}</div>
                    <div className="text-xs text-ink-faint">
                      {f.entry_count === 0 ? "Nothing logged yet" : `${f.entry_count} item${f.entry_count === 1 ? "" : "s"} logged`}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-base font-bold" style={{ color }}>
                      {Math.round(f.totals.calories_kcal)}
                    </div>
                    <div className="text-xs text-ink-faint">
                      / {Math.round(f.target.calories_kcal)} kcal
                    </div>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-ink/[0.07] overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
                </div>
                <div className="flex gap-4 text-xs font-mono tabular-nums text-ink-muted">
                  <span>P <b className="text-ink-soft">{Math.round(f.totals.protein_g)}g</b></span>
                  <span>C <b className="text-water">{Math.round(f.totals.carbs_g)}g</b></span>
                  <span>F <b className="text-warning">{Math.round(f.totals.fat_g)}g</b></span>
                </div>
              </button>
            );
          })}
        </div>
      </Card>
      <FriendNutritionModal userId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

export function FriendNutritionModal({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const [date, setDate] = useState(todayIsoDate());
  const { data, isLoading, isError } = useQuery({
    queryKey: ["friend-nutrition", userId, date],
    queryFn: () => apiGet<Detail>(`/api/v1/nutrition/friends/${userId}?date=${date}`),
    enabled: Boolean(userId),
  });
  const today = todayIsoDate();
  const pct = data && data.target.calories_kcal > 0 ? Math.min(100, (data.totals.calories_kcal / data.target.calories_kcal) * 100) : 0;
  const color = data ? calColor(data.totals.calories_kcal, data.target.calories_kcal) : "var(--color-ink-faint)";

  return (
    <Modal
      open={Boolean(userId)}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          setDate(todayIsoDate());
        }
      }}
      title={data?.user.display_name ?? "Nutrition"}
      description="Shared nutrition"
      maxWidth="max-w-md"
      fullScreenMobile
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl bg-well border border-ink/[0.06] px-2 py-1.5">
          <button type="button" onClick={() => setDate(addDaysIsoDate(date, -1))} className="p-2 text-ink-muted hover:text-ink cursor-pointer" aria-label="Previous day">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-sm font-semibold text-ink">{date === today ? "Today" : date}</div>
          <button
            type="button"
            disabled={date >= today}
            onClick={() => setDate(addDaysIsoDate(date, 1))}
            className="p-2 text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
            aria-label="Next day"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-xs text-ink-faint">Loading…</div>
        ) : isError || !data ? (
          <div className="py-10 text-center text-xs text-ink-faint">This friend isn't sharing nutrition with you.</div>
        ) : (
          <>
            <div className="rounded-2xl bg-well border border-ink/[0.08] p-4 space-y-3">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-3xl font-bold font-mono tabular-nums" style={{ color }}>
                    {Math.round(data.totals.calories_kcal)}
                  </div>
                  <div className="text-xs text-ink-faint">of {Math.round(data.target.calories_kcal)} kcal</div>
                </div>
                <div className="text-xs text-ink-muted font-mono tabular-nums">
                  {Math.max(0, Math.round(data.target.calories_kcal - data.totals.calories_kcal))} left
                </div>
              </div>
              <div className="h-2 rounded-full bg-ink/[0.07] overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
              </div>
              <div className="grid gap-2.5 pt-1">
                <MacroBar label="Protein" value={data.totals.protein_g} target={data.target.protein_g} color="var(--color-ink-soft)" />
                <MacroBar label="Carbs" value={data.totals.carbs_g} target={data.target.carbs_g} color="var(--color-water)" />
                <MacroBar label="Fat" value={data.totals.fat_g} target={data.target.fat_g} color="var(--color-warning)" />
              </div>
            </div>

            {data.entry_count === 0 ? (
              <div className="text-center text-xs text-ink-faint py-4">Nothing logged this day.</div>
            ) : (
              MEAL_SLOTS.filter((s) => data.meals[s].length > 0).map((slot) => {
                const items = data.meals[slot];
                const kcal = items.reduce((a, i) => a + i.calories_kcal, 0);
                return (
                  <div key={slot} className="rounded-xl bg-surface overflow-hidden">
                    <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-ink/[0.06]">
                      <span className="text-sm font-semibold text-ink">{SLOT_LABEL[slot]}</span>
                      <span className="text-xs font-mono tabular-nums text-ink-muted">{Math.round(kcal)} kcal</span>
                    </div>
                    <div className="divide-y divide-ink/[0.05]">
                      {items.map((it, i) => (
                        <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2">
                          <div className="min-w-0">
                            <div className="text-sm text-ink-soft truncate">{it.name}</div>
                            <div className="text-xs font-mono text-ink-faint">
                              P {Math.round(it.protein_g)} · C {Math.round(it.carbs_g)} · F {Math.round(it.fat_g)}
                            </div>
                          </div>
                          <div className={cn("text-sm font-mono tabular-nums shrink-0 text-ink")}>{it.calories_kcal}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
