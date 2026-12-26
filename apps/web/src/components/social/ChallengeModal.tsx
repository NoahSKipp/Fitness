import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Crown, Flag, Globe, Lock, UserPlus } from "lucide-react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../lib/api";
import { challengeTime, metricLabel, scoreText } from "../../lib/challenges";
import type { Challenge, ChallengeStanding, SocialUser } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { UserAvatar } from "../layout/AppShell";
import { Button, ConfirmModal, Modal, Skeleton, Toggle, cn, useToast } from "../ui/primitives";
import { TimeBar } from "./ChallengeCard";
import type { ReportTarget } from "./SafetyDialog";

const URL = "/api/v1/challenges";
const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

interface Handlers {
  onOpenProfile: (id: string) => void;
  onReport: (target: ReportTarget) => void;
}

export function ChallengeModal({ id, onClose, ...handlers }: { id: string | null; onClose: () => void } & Handlers) {
  const { data, isError } = useQuery({
    queryKey: ["social-challenges", "one", id],
    queryFn: () => apiGet<Challenge>(`${URL}/${id}`),
    enabled: id !== null,
    retry: false,
  });
  return (
    <Modal open={id !== null} onOpenChange={(o) => !o && onClose()} title={data?.title ?? "Challenge"} fullScreenMobile>
      {isError ? (
        <p className="py-10 text-center text-sm text-ink-muted">This challenge is no longer available.</p>
      ) : data ? (
        <Detail key={data.id} c={data} onClose={onClose} {...handlers} />
      ) : (
        <Skeleton className="h-72 rounded-2xl" />
      )}
    </Modal>
  );
}

function Detail({ c, onClose, onOpenProfile, onReport }: { c: Challenge; onClose: () => void } & Handlers) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const unit = user?.weight_unit ?? "kg";
  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["social-challenges"] }),
    onError: (e: Error) => toast(e.message, "error"),
  });
  const mine = c.standings.find((s) => s.user_id === user?.id);
  const score = (s: ChallengeStanding) => scoreText(c.metric, s.score, unit);
  const podium = c.status !== "upcoming" && c.standings.length >= 3 && c.standings[2].score > 0;
  const open = c.status !== "finished";

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <p className="font-display text-2xl font-bold leading-tight text-ink">{metricLabel(c.metric)}</p>
          <p className="text-sm font-semibold text-ink-soft">{challengeTime(c).text}</p>
        </div>
        <TimeBar challenge={c} />
        <p className="text-sm text-ink-muted">
          {longDate(c.start_date)} to {longDate(c.end_date)} · {c.visibility === "public" ? "public" : "private"}, by{" "}
          {c.is_owner ? "you" : c.owner.display_name}
        </p>
        {c.exercises.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Exercises that count">
            {c.exercises.map((e) => (
              <li key={e.id} className="rounded-lg bg-raised px-2.5 py-1 text-sm font-medium text-ink-soft">
                {e.name}
              </li>
            ))}
          </ul>
        )}
        {c.metric.startsWith("one_rm_gain") && (
          <p className="text-xs leading-relaxed text-ink-muted">
            Counts from the best before the start. Someone new to an exercise starts from their first workout with it.
          </p>
        )}
      </section>

      {c.goal !== null && (
        <section>
          <div className="mb-1.5 flex justify-between text-sm">
            <span className="font-semibold text-ink">Goal {scoreText(c.metric, c.goal, unit)}</span>
            {mine && <span className="font-medium tabular-nums text-ink-muted">{Math.min(100, Math.floor((mine.score / c.goal) * 100))}%</span>}
          </div>
          {mine && (
            <div className="h-2 overflow-hidden rounded-full bg-ink/10">
              <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, (mine.score / c.goal) * 100)}%` }} />
            </div>
          )}
        </section>
      )}

      {!c.is_member && open && (
        <Button
          className="w-full"
          disabled={act.isPending}
          onClick={() => act.mutate(() => apiPost(`${URL}/${c.id}/join`).then(() => toast(`Joined "${c.title}"`, "success")))}
        >
          Join challenge
        </Button>
      )}

      <section>
        <h3 className="mb-2 flex items-baseline justify-between font-display text-lg font-bold text-ink">
          Standings
          <span className="font-sans text-xs font-medium text-ink-muted">
            {c.member_count} taking part
          </span>
        </h3>
        {podium && (
          <div className="mb-3 grid grid-cols-3 items-end gap-2">
            {[1, 0, 2].map((i) => {
              const s = c.standings[i];
              return (
                <button key={s.user_id} type="button" onClick={() => onOpenProfile(s.user_id)} className="min-w-0 cursor-pointer text-center">
                  <UserAvatar name={s.display_name} avatarUrl={s.avatar_url} size={i === 0 ? "lg" : "md"} className="mx-auto" />
                  <span className="mt-1.5 block truncate text-sm font-semibold text-ink">{s.display_name}</span>
                  <span
                    className={cn(
                      "mt-1.5 flex flex-col items-center justify-center rounded-t-lg px-1",
                      s.rank === 1 ? "bg-warning/20 text-warning" : "bg-raised text-ink-soft",
                      i === 0 ? "h-24" : i === 1 ? "h-[4.5rem]" : "h-14"
                    )}
                  >
                    <span className="font-display text-2xl font-bold leading-none">{s.rank}</span>
                    <span className="mt-1 text-xs font-semibold tabular-nums">{score(s)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <ol className="divide-y divide-ink/[0.06] overflow-hidden rounded-xl bg-raised/50">
          {c.standings.slice(podium ? 3 : 0).map((s) => (
            <li key={s.user_id}>
              <button
                type="button"
                onClick={() => onOpenProfile(s.user_id)}
                className={cn("flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left", s.user_id === user?.id && "bg-ink/10")}
              >
                <span className="w-6 text-center text-sm font-bold tabular-nums text-ink-muted">
                  {s.rank === 1 && s.score > 0 ? <Crown className="mx-auto h-4 w-4 text-warning" aria-label="1" /> : s.score > 0 ? s.rank : "–"}
                </span>
                <UserAvatar name={s.display_name} avatarUrl={s.avatar_url} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{s.user_id === user?.id ? "You" : s.display_name}</span>
                <span className="text-sm font-bold tabular-nums text-ink">{score(s)}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      {c.is_member && open && c.invite_code && (
        <section className="space-y-2.5">
          <h3 className="font-display text-lg font-bold text-ink">Bring people in</h3>
          <Button className="w-full" variant="secondary" onClick={() => setInviting(true)}>
            <UserPlus className="h-4 w-4" /> Invite friends
          </Button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(c.invite_code ?? "");
              toast("Invite code copied", "success");
            }}
            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-ink/20 px-3.5 py-3 text-left"
          >
            <span className="text-sm text-ink-muted">Invite code</span>
            <span className="flex items-center gap-2 font-mono text-base font-semibold tracking-wider text-ink">
              {c.invite_code} <Copy className="h-4 w-4 text-ink-muted" />
            </span>
          </button>
        </section>
      )}

      {c.is_owner && open && (
        <section className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {c.visibility === "public" ? <Globe className="h-5 w-5 shrink-0 text-ink-muted" /> : <Lock className="h-5 w-5 shrink-0 text-ink-muted" />}
            <div>
              <div className="text-sm font-semibold text-ink">Public</div>
              <p className="text-xs text-ink-muted">Listed for everyone here, and anyone can join.</p>
            </div>
          </div>
          <Toggle
            checked={c.visibility === "public"}
            disabled={act.isPending}
            ariaLabel="Public"
            onChange={(on) => act.mutate(() => apiPatch(`${URL}/${c.id}`, { visibility: on ? "public" : "private" }))}
          />
        </section>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-ink/[0.07] pt-4">
        {!c.is_owner && (
          <Button variant="ghost" size="sm" onClick={() => onReport({ type: "challenge", id: c.id, authorId: c.owner.id, authorName: c.owner.display_name })}>
            <Flag className="h-4 w-4" /> Report
          </Button>
        )}
        {(c.is_member || c.is_owner) && (
          <Button variant="ghost" size="sm" onClick={() => setLeaving(true)}>
            {c.is_owner ? "Delete challenge" : "Leave challenge"}
          </Button>
        )}
      </div>

      <InviteFriends id={c.id} open={inviting} onClose={() => setInviting(false)} />
      <ConfirmModal
        open={leaving}
        onOpenChange={setLeaving}
        title={c.is_owner ? "Delete this challenge?" : "Leave this challenge?"}
        description={c.is_owner ? "It disappears for everyone, with its standings. Your workouts stay." : "You disappear from the standings. Your workouts stay."}
        confirmLabel={c.is_owner ? "Delete" : "Leave"}
        onConfirm={async () => {
          try {
            await apiDelete(`${URL}/${c.id}/leave`);
            onClose();
            // All but this one, which may be gone or hidden now
            await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "social-challenges" && q.queryKey[2] !== c.id });
            qc.removeQueries({ queryKey: ["social-challenges", "one", c.id] });
          } catch (e) {
            toast(e instanceof Error ? e.message : "That didn't work", "error");
          }
        }}
      />
    </div>
  );
}

type Friend = Pick<SocialUser, "id" | "display_name" | "username" | "avatar_url"> & { state: "member" | "invited" | null };

function InviteFriends({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const key = ["social-challenges", "friends", id];
  const { data, isError } = useQuery({ queryKey: key, queryFn: () => apiGet<{ friends: Friend[] }>(`${URL}/${id}/friends`), enabled: open });
  const invite = useMutation({
    mutationFn: (userId: string) => apiPost(`${URL}/${id}/invites`, { user_ids: [userId] }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (e: Error) => toast(e.message, "error"),
  });
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Invite friends" maxWidth="max-w-md">
      {isError ? (
        <p className="py-6 text-center text-sm text-ink-muted">Your friends could not be loaded.</p>
      ) : !data ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : data.friends.length === 0 ? (
        <p className="py-6 text-center text-sm leading-relaxed text-ink-muted">
          You can invite people who follow you and whom you follow back. For anyone else, send the invite code.
        </p>
      ) : (
        <ul className="divide-y divide-ink/[0.06]">
          {data.friends.map((f) => (
            <li key={f.id} className="flex items-center gap-3 py-2.5">
              <UserAvatar name={f.display_name} avatarUrl={f.avatar_url} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{f.display_name}</span>
              {f.state ? (
                <span className="flex items-center gap-1 text-sm text-ink-muted">
                  <Check className="h-4 w-4" /> {f.state === "member" ? "Taking part" : "Invited"}
                </span>
              ) : (
                <Button size="sm" variant="secondary" disabled={invite.isPending} onClick={() => invite.mutate(f.id)}>
                  Invite
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
