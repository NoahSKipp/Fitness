import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarCheck, Flag, Heart, MessageCircle, Reply, Trophy, UserCheck, UserPlus } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import { clearShownNotifications } from "../../lib/social-notifications";
import { ordinal } from "../../lib/challenges";
import { timeAgo } from "../../lib/time-ago";
import type { AppNotification } from "../../lib/types";
import { UserAvatar } from "../layout/AppShell";
import { Button, EmptyState, Modal, Skeleton, cn, useToast } from "../ui/primitives";
import { PhoneNotificationsRow } from "./PhoneNotificationsRow";

const UNREAD_KEY = ["notifications", "unread"];

/** Unread count for the bell, checked every 30 seconds while the app is in front. */
export function useUnreadNotifications(enabled: boolean): number {
  const { data } = useQuery({
    queryKey: UNREAD_KEY,
    queryFn: () => apiGet<{ unread_count: number }>("/api/v1/notifications/unread-count"),
    enabled,
    // A server from before 0.51.0 has no notifications: don't keep asking
    refetchInterval: (q) => (q.state.status === "error" ? false : 30_000),
  });
  return data?.unread_count ?? 0;
}

const ABOUT: Record<AppNotification["type"], { text: string; icon: React.ReactNode }> = {
  like: { text: "liked your workout", icon: <Heart className="h-3 w-3 fill-current" /> },
  comment: { text: "commented on", icon: <MessageCircle className="h-3 w-3" /> },
  comment_like: { text: "liked your comment on", icon: <Heart className="h-3 w-3 fill-current" /> },
  comment_reply: { text: "answered you on", icon: <Reply className="h-3 w-3" /> },
  follow: { text: "follows you", icon: <UserPlus className="h-3 w-3" /> },
  follow_request: { text: "wants to follow you", icon: <UserPlus className="h-3 w-3" /> },
  follow_accepted: { text: "accepted your follow request", icon: <UserCheck className="h-3 w-3" /> },
  challenge_invite: { text: "invites you to", icon: <Trophy className="h-3 w-3" /> },
  challenge_result: { text: "in", icon: <Flag className="h-3 w-3" /> },
  year_review: { text: "is ready. Take a look back.", icon: <CalendarCheck className="h-3 w-3" /> },
};

function headline(n: AppNotification): string {
  if (n.type === "year_review") return `Your ${n.year} in Iron`;
  if (n.type === "challenge_result") return n.place === 1 ? "You won: first place" : `You finished ${ordinal(n.place ?? 0)}`;
  return n.actor.display_name;
}

function Row({ n, onOpen, onChanged }: { n: AppNotification; onOpen: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work", "error");
    } finally {
      setBusy(false);
    }
  };
  const about = ABOUT[n.type];
  return (
    <li className={cn("px-4 py-3.5 sm:px-5", !n.read && "bg-ink/[0.05]")}>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 text-left cursor-pointer">
        <span className="relative shrink-0">
          <UserAvatar name={n.actor.display_name} avatarUrl={n.actor.avatar_url} size="md" />
          <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-on-accent ring-2 ring-surface">
            {about.icon}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug text-ink-soft">
            <strong className="font-semibold text-ink">{headline(n)}</strong> {about.text}
            {(n.post ?? n.challenge) && <strong className="font-semibold text-ink"> {(n.post ?? n.challenge)?.title}</strong>}
          </span>
          {n.comment && <span className="mt-1 line-clamp-2 text-sm text-ink">“{n.comment}”</span>}
          <span className="mt-0.5 block text-xs text-ink-muted">{timeAgo(n.created_at)}</span>
        </span>
        {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="New" />}
      </button>
      {n.type === "follow_request" && (
        <div className="mt-2.5 flex gap-2 pl-14">
          <Button size="sm" disabled={busy} onClick={() => void act(() => apiPost(`/api/v1/social/friends/${n.friendship_id}/accept`))}>
            Approve
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(() => apiDelete(`/api/v1/social/friends/${n.friendship_id}`))}>
            Decline
          </Button>
        </div>
      )}
      {n.type === "follow" && n.following === null && (
        <div className="mt-2.5 pl-14">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(() => apiPost("/api/v1/social/friends/request", { user_id: n.actor.id }))}>
            Follow back
          </Button>
        </div>
      )}
    </li>
  );
}

interface Handlers {
  onOpenPost: (id: string, comments?: { focus: string | null }) => void;
  onOpenProfile: (id: string) => void;
  onOpenYear: (year: number) => void;
  onOpenChallenge: (id: string) => void;
}

function NotificationList({ onOpenPost, onOpenProfile, onOpenYear, onOpenChallenge }: Handlers) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => apiGet<{ unread_count: number; notifications: AppNotification[] }>("/api/v1/notifications?limit=50"),
    staleTime: 0,
  });

  // Seeing the list counts as reading it. The rows keep their mark until the list is opened again.
  useEffect(() => {
    const ids = (data?.notifications ?? []).filter((n) => !n.read).map((n) => n.id);
    if (ids.length === 0) return;
    clearShownNotifications();
    void apiPost<{ unread_count: number }>("/api/v1/notifications/read", { ids })
      .then((res) => qc.setQueryData(UNREAD_KEY, res))
      .catch(() => {});
  }, [data, qc]);

  if (isLoading) {
    return (
      <div className="space-y-3 p-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="space-y-3 p-8 text-center text-sm text-ink-muted">
        <p>Couldn't load your notifications. Check your connection, and that your server runs 0.51.0 or newer.</p>
        <Button size="sm" variant="secondary" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  // A newer server may send kinds this version does not know
  const list = (data?.notifications ?? []).filter((n) => n.type in ABOUT);
  if (list.length === 0) {
    return (
      <div className="p-4">
        <EmptyState icon={<Bell className="h-6 w-6" />} title="Nothing yet" description="New followers, likes, comments and challenge invitations show up here." />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-ink/[0.07]">
      {list.map((n) => (
        <Row
          key={n.id}
          n={n}
          onOpen={() => (n.year ? onOpenYear(n.year) : n.challenge ? onOpenChallenge(n.challenge.id) : n.post ? onOpenPost(n.post.id, n.comment !== null ? { focus: n.comment_id ?? null } : undefined) : onOpenProfile(n.actor.id))}
          onChanged={() => {
            void refetch();
            void qc.invalidateQueries({ queryKey: ["social-friends"] });
            void qc.invalidateQueries({ queryKey: ["social-feed"] });
          }}
        />
      ))}
    </ul>
  );
}

export function NotificationsModal({
  open,
  onOpenChange,
  ...handlers
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & Handlers) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Notifications" fullScreenMobile bodyClassName="p-0 sm:p-0">
      <PhoneNotificationsRow className="border-b border-ink/[0.07] px-4 py-4 sm:px-5" />
      <NotificationList {...handlers} />
    </Modal>
  );
}
