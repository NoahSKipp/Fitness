import { useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Ban, Flag } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import type { SocialUser } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { SuspendModal, useModeration } from "../settings/ModerationCard";
import { Button, Modal, Textarea, cn, useToast } from "../ui/primitives";

export type ReportTarget = {
  type: "user" | "post" | "comment" | "challenge";
  id: string;
  /** Author of the reported content, offered as a block option. */
  authorId: string;
  authorName: string;
};

const REASONS = [
  { id: "spam", label: "Spam or scam" },
  { id: "harassment", label: "Harassment or hate" },
  { id: "inappropriate", label: "Inappropriate content" },
  { id: "impersonation", label: "Impersonation" },
  { id: "other", label: "Something else" },
] as const;

function invalidateSocial(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("social-"),
  });
}

const TARGET_LABEL = { user: "profile", post: "post", comment: "comment", challenge: "challenge" } as const;

/** Report content and/or block its author. Required for apps with user-generated content. */
export function SafetyDialog({
  target,
  onClose,
  onBlocked,
}: {
  target: ReportTarget | null;
  onClose: () => void;
  onBlocked?: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<(typeof REASONS)[number]["id"]>("inappropriate");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const isAdmin = useAuthStore((s) => Boolean(s.user?.is_admin));
  const moderation = useModeration();
  const [suspending, setSuspending] = useState<{ id: string; name: string } | null>(null);

  const done = () => {
    setDetails("");
    setReason("inappropriate");
    onClose();
  };

  const submitReport = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await apiPost("/api/v1/social/reports", {
        target_type: target.type,
        target_id: target.id,
        reason,
        details: details.trim() || undefined,
      });
      toast("Thanks. We'll review this report.", "success");
      done();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not send report", "error");
    } finally {
      setBusy(false);
    }
  };

  const block = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await apiPost(`/api/v1/social/blocks/${target.authorId}`, {});
      await invalidateSocial(queryClient);
      toast(`${target.authorName} is blocked`, "success");
      done();
      onBlocked?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not block", "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!target || !(await moderation.remove(target.type, target.id))) return;
    done();
    if (target.type !== "comment") onBlocked?.();
  };

  return (
    <>
    <Modal
      open={Boolean(target)}
      onOpenChange={(o) => !o && done()}
      title={target ? `Report ${TARGET_LABEL[target.type]}` : "Report"}
      description={target ? `By ${target.authorName}` : undefined}
    >
      <div className="space-y-4">
        <div className="space-y-1.5" role="radiogroup" aria-label="Reason">
          {REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={reason === r.id}
              onClick={() => setReason(r.id)}
              className={cn(
                "press w-full text-left rounded-xl border px-3.5 py-3 text-sm font-medium cursor-pointer",
                reason === r.id
                  ? "border-ink/40 bg-ink/10 text-ink"
                  : "border-ink/[0.08] text-ink-soft"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <Textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Add details (optional)"
          maxLength={1000}
          rows={3}
        />
        <Button className="w-full" disabled={busy} onClick={() => void submitReport()}>
          <Flag className="w-4 h-4" /> Send report
        </Button>
        <Button
          className="w-full"
          variant="outline"
          disabled={busy}
          onClick={() => void block()}
        >
          <Ban className="w-4 h-4" /> Block {target?.authorName}
        </Button>
        <p className="text-xs text-ink-faint">
          Blocking removes them as a friend and hides you and your posts from each other. You can
          unblock anyone from My Profile.
        </p>
        {isAdmin && target && (
          <div className="space-y-2 border-t border-ink/[0.08] pt-4">
            <p className="text-sm font-semibold text-ink">As administrator</p>
            <Button className="w-full" variant="danger" disabled={moderation.busy} onClick={() => void remove()}>
              {target.type === "user" ? "Remove photo and bio" : `Remove ${target.type}`}
            </Button>
            <Button
              className="w-full"
              variant="outline"
              onClick={() => {
                setSuspending({ id: target.authorId, name: target.authorName });
                done();
              }}
            >
              Suspend {target.authorName}
            </Button>
          </div>
        )}
      </div>
    </Modal>
    <SuspendModal account={suspending} onClose={() => setSuspending(null)} />
    </>
  );
}

/** Lists blocked athletes with an unblock action. */
export function BlockedUsersList() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["social-blocks"],
    queryFn: () => apiGet<{ users: SocialUser[] }>("/api/v1/social/blocks"),
  });
  const list = data?.users ?? [];

  const unblock = async (id: string) => {
    try {
      await apiDelete(`/api/v1/social/blocks/${id}`);
      await invalidateSocial(queryClient);
      toast("Unblocked", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not unblock", "error");
    }
  };

  if (list.length === 0) {
    return <p className="text-sm text-ink-faint">You haven't blocked anyone.</p>;
  }
  return (
    <ul className="space-y-2">
      {list.map((u) => (
        <li
          key={u.id}
          className="flex items-center justify-between gap-3 rounded-xl bg-well px-3.5 py-3"
        >
          <span className="text-sm font-semibold text-ink truncate">{u.display_name}</span>
          <Button size="sm" variant="secondary" onClick={() => void unblock(u.id)}>
            Unblock
          </Button>
        </li>
      ))}
    </ul>
  );
}
