import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Compass, Plus, Trophy } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import type { Challenge, ChallengeSummary } from "../../lib/types";
import { Button, Card, EmptyState, Input, SegmentedTabs, Skeleton, useToast } from "../ui/primitives";
import { ChallengeCard } from "./ChallengeCard";
import { ChallengeModal } from "./ChallengeModal";
import { CreateChallengeModal } from "./CreateChallengeModal";
import type { ReportTarget } from "./SafetyDialog";

const URL = "/api/v1/challenges";
const KEY = ["social-challenges"];

export function ChallengesPanel({
  openId,
  onOpen,
  onOpenProfile,
  onReport,
}: {
  openId: string | null;
  onOpen: (id: string | null) => void;
  onOpenProfile: (id: string) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<"mine" | "discover">("mine");
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState("");

  const mine = useQuery({
    queryKey: [...KEY, "mine"],
    queryFn: () => apiGet<{ challenges: Challenge[]; invites?: ChallengeSummary[] }>(URL),
    staleTime: 0,
  });
  // A server from before 0.55 only knows codes and four kinds, and would drop the rest without a word
  const oldServer = mine.data !== undefined && !mine.data.invites;
  const discover = useQuery({
    queryKey: [...KEY, "discover"],
    queryFn: () => apiGet<{ challenges: ChallengeSummary[] }>(`${URL}/discover`),
    enabled: view === "discover" && !oldServer,
    staleTime: 0,
  });

  const joined = (c: Challenge) => {
    void qc.invalidateQueries({ queryKey: KEY });
    setCode("");
    setView("mine");
    toast(`Joined "${c.title}"`, "success");
  };
  const failed = (e: Error) => toast(e.message, "error");
  const joinCode = useMutation({ mutationFn: () => apiPost<Challenge>(`${URL}/join`, { code: code.trim() }), onSuccess: joined, onError: failed });
  const join = useMutation({ mutationFn: (id: string) => apiPost<Challenge>(`${URL}/${id}/join`), onSuccess: joined, onError: failed });
  const decline = useMutation({
    mutationFn: (id: string) => apiDelete(`${URL}/${id}/invite`),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: failed,
  });

  if (oldServer) {
    return (
      <EmptyState
        icon={<Trophy className="h-6 w-6" />}
        title="Your server needs an update"
        description="Challenges in this version of the app need a server with version 0.55.0 or newer. Nothing is lost: yours are back after the update."
      />
    );
  }

  const list = mine.data?.challenges ?? [];
  const invites = mine.data?.invites ?? [];
  const groups = [
    { title: "Running", items: list.filter((c) => c.status === "active") },
    { title: "Coming up", items: list.filter((c) => c.status === "upcoming") },
    { title: "Finished", items: list.filter((c) => c.status === "finished") },
  ].filter((g) => g.items.length > 0);
  const heading = (text: string) => <h2 className="font-display text-lg font-bold text-ink">{text}</h2>;
  const problem = (what: string, retry: () => unknown) => (
    <Card className="space-y-3 p-6 text-center text-sm text-ink-muted">
      <p>{what} could not be loaded.</p>
      <Button size="sm" variant="secondary" onClick={() => void retry()}>
        Try again
      </Button>
    </Card>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <SegmentedTabs
          className="flex-1 sm:flex-none"
          items={[
            { id: "mine", label: invites.length > 0 ? `Mine (${invites.length})` : "Mine" },
            { id: "discover", label: "Discover" },
          ]}
          value={view}
          onChange={setView}
        />
        <Button className="h-11 shrink-0" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New
        </Button>
      </div>

      {view === "mine" ? (
        mine.isLoading ? (
          <Skeleton className="h-40 w-full rounded-2xl" />
        ) : mine.isError ? (
          problem("Your challenges", mine.refetch)
        ) : (
          <>
            {invites.length > 0 && (
              <section className="space-y-3">
                {heading("Invitations")}
                {invites.map((c) => (
                  <ChallengeCard
                    key={c.id}
                    challenge={c}
                    onOpen={() => onOpen(c.id)}
                    footer={
                      <>
                        <span className="min-w-0 flex-1 self-center truncate text-sm text-ink-muted">From {c.invited_by}</span>
                        <Button size="sm" variant="ghost" disabled={decline.isPending} onClick={() => decline.mutate(c.id)}>
                          Decline
                        </Button>
                        <Button size="sm" disabled={join.isPending} onClick={() => join.mutate(c.id)}>
                          Join
                        </Button>
                      </>
                    }
                  />
                ))}
              </section>
            )}
            {groups.map((g) => (
              <section key={g.title} className="space-y-3">
                {heading(g.title)}
                {g.items.map((c) => (
                  <ChallengeCard key={c.id} challenge={c} onOpen={() => onOpen(c.id)} />
                ))}
              </section>
            ))}
            {groups.length === 0 && invites.length === 0 && (
              <EmptyState
                icon={<Trophy className="h-6 w-6" />}
                title="No challenges yet"
                description="Join a public one, or start your own and pick what counts: workouts, volume, or the biggest 1 rep max increase."
                action={
                  <Button variant="secondary" onClick={() => setView("discover")}>
                    <Compass className="h-4 w-4" /> Find a challenge
                  </Button>
                }
              />
            )}
          </>
        )
      ) : discover.isLoading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : discover.isError ? (
        problem("Public challenges", discover.refetch)
      ) : (discover.data?.challenges ?? []).length === 0 ? (
        <EmptyState
          icon={<Compass className="h-6 w-6" />}
          title="No public challenges to join"
          description="Start one yourself: public challenges show up here for everyone."
        />
      ) : (
        <section className="space-y-3">
          {discover.data?.challenges.map((c) => (
            <ChallengeCard
              key={c.id}
              challenge={c}
              onOpen={() => onOpen(c.id)}
              footer={
                <>
                  <span className="min-w-0 flex-1 self-center truncate text-sm text-ink-muted">By {c.owner.display_name}</span>
                  <Button size="sm" disabled={join.isPending} onClick={() => join.mutate(c.id)}>
                    Join
                  </Button>
                </>
              }
            />
          ))}
        </section>
      )}

      <form
        className="flex gap-2 border-t border-ink/[0.07] pt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim().length >= 4) joinCode.mutate();
        }}
      >
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Got an invite code?"
          aria-label="Invite code"
          autoCapitalize="characters"
          autoComplete="off"
          className="flex-1"
          maxLength={16}
        />
        <Button type="submit" variant="secondary" disabled={code.trim().length < 4 || joinCode.isPending}>
          Join
        </Button>
      </form>

      <CreateChallengeModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(c) => {
          setCreating(false);
          setView("mine");
          void qc.invalidateQueries({ queryKey: KEY });
          onOpen(c.id);
        }}
      />
      <ChallengeModal id={openId} onClose={() => onOpen(null)} onOpenProfile={onOpenProfile} onReport={onReport} />
    </div>
  );
}
