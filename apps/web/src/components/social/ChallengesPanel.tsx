import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Crown, Plus, Trophy } from "lucide-react";
import { formatWeight } from "@anvil/shared";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import type { Challenge } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { UserAvatar } from "../layout/AppShell";
import { Badge, Button, Card, EmptyState, Input, Label, Modal, SelectNative, Skeleton, cn, useToast } from "../ui/primitives";

const METRIC_LABEL: Record<Challenge["metric"], string> = {
  workouts: "Most workouts",
  volume: "Most volume lifted",
  sets: "Most sets",
  active_days: "Most active days",
};

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function ChallengesPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<Challenge["metric"]>("workouts");
  const [start, setStart] = useState(iso(new Date()));
  const [end, setEnd] = useState(iso(new Date(Date.now() + 30 * 86400000)));

  const { data, isLoading } = useQuery({
    queryKey: ["challenges"],
    queryFn: () => apiGet<{ challenges: Challenge[] }>("/api/v1/challenges"),
  });

  const create = useMutation({
    mutationFn: () => apiPost<Challenge>("/api/v1/challenges", { title, metric, start_date: start, end_date: end }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["challenges"] });
      setCreateOpen(false);
      setTitle("");
      toast("Challenge created. Share the invite code to bring people in.", "success");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const join = useMutation({
    mutationFn: () => apiPost<Challenge>("/api/v1/challenges/join", { code: code.trim() }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["challenges"] });
      setCode("");
      toast(`Joined "${c.title}"`, "success");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const leave = useMutation({
    mutationFn: (id: string) => apiDelete(`/api/v1/challenges/${id}/leave`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["challenges"] });
      toast("Left challenge", "info");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const fmtScore = (c: Challenge, n: number) =>
    c.metric === "volume" ? `${Math.round(formatWeight(n, unit)).toLocaleString()} ${unit}` : String(n);

  const challenges = data?.challenges ?? [];

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite code" className="flex-1 uppercase" maxLength={16} />
        <Button variant="secondary" disabled={code.trim().length < 4 || join.isPending} onClick={() => join.mutate()}>
          Join
        </Button>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" /> New
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : challenges.length === 0 ? (
        <EmptyState
          icon={<Trophy className="w-6 h-6" />}
          title="No challenges yet"
          description="Start one with friends: most workouts, volume, sets or active days over a date range. Everyone joins with an invite code."
        />
      ) : (
        challenges.map((c) => (
          <Card key={c.id} className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-white">{c.title}</h3>
                <p className="text-xs text-[#8a8178]">
                  {METRIC_LABEL[c.metric]} · {c.start_date} to {c.end_date}
                </p>
              </div>
              <Badge tone={c.status === "active" ? "emerald" : c.status === "upcoming" ? "blue" : "neutral"}>{c.status}</Badge>
            </div>

            <ol className="space-y-1.5">
              {c.standings.map((s) => (
                <li key={s.user_id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
                  <span className={cn("w-5 text-center text-sm font-bold tabular-nums", s.rank === 1 ? "text-amber-300" : "text-[#a39a91]")}>
                    {s.rank === 1 ? <Crown className="mx-auto h-4 w-4" /> : s.rank}
                  </span>
                  <UserAvatar name={s.display_name} avatarUrl={s.avatar_url} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm text-white">{s.display_name}</span>
                  <span className="text-sm font-bold tabular-nums text-white">{fmtScore(c, s.score)}</span>
                </li>
              ))}
            </ol>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(c.invite_code);
                  toast("Invite code copied", "success");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 font-mono text-xs text-[#d8d0c8] cursor-pointer hover:bg-white/10"
              >
                <Copy className="w-3.5 h-3.5" /> {c.invite_code}
              </button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (window.confirm(c.is_owner ? "Delete this challenge for everyone?" : "Leave this challenge?")) leave.mutate(c.id);
                }}
              >
                {c.is_owner ? "Delete" : "Leave"}
              </Button>
            </div>
          </Card>
        ))
      )}

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="New challenge" maxWidth="max-w-md">
        <div className="space-y-3">
          <div>
            <Label>Name</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="January grind" maxLength={60} />
          </div>
          <div>
            <Label>Who wins</Label>
            <SelectNative value={metric} onChange={(e) => setMetric(e.target.value as Challenge["metric"])}>
              {Object.entries(METRIC_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Start</Label>
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div>
              <Label>End</Label>
              <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <Button className="w-full" disabled={title.trim().length < 2 || end < start || create.isPending} onClick={() => create.mutate()}>
            Create challenge
          </Button>
        </div>
      </Modal>
    </div>
  );
}
