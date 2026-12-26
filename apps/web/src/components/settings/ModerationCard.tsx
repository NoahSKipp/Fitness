import { useDeferredValue, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import { Button, Card, Input, Label, Modal, Skeleton, useToast } from "../ui/primitives";

interface Account {
  id: string;
  email: string;
  display_name: string;
  username: string | null;
  is_admin: boolean;
  suspended_at: string | null;
  suspended_reason: string | null;
}
interface ReportedItem {
  target_type: "user" | "post" | "comment" | "challenge";
  target_id: string;
  author: Account | null;
  content: { text: string; photo_url: string | null; photo_urls?: string[] } | null;
  reports: Array<{ reason: string; details: string | null; reporter: string; created_at: string }>;
}

const BASE = "/api/v1/admin/moderation";
const NAME = { user: "Profile", post: "Post", comment: "Comment", challenge: "Challenge" } as const;
const REASON: Record<string, string> = {
  spam: "Spam or scam",
  harassment: "Harassment or hate",
  inappropriate: "Inappropriate content",
  impersonation: "Impersonation",
  other: "Something else",
};

/** Runs an administrator's action and refreshes everything it may have changed. */
export function useModeration() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({
        predicate: (q) => /^(social-|admin-moderation)/.test(String(q.queryKey[0])),
      });
      toast(done, "success");
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work", "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    remove: (type: ReportedItem["target_type"], id: string) =>
      act(() => apiDelete(`${BASE}/content/${type}/${id}`), type === "user" ? "Photo and bio removed" : `${NAME[type]} removed`),
    dismiss: (type: ReportedItem["target_type"], id: string) => act(() => apiPost(`${BASE}/dismiss/${type}/${id}`), "Report closed"),
    suspend: (id: string, reason: string) => act(() => apiPost(`${BASE}/users/${id}/suspend`, { reason }), "Account suspended"),
    unsuspend: (id: string) => act(() => apiDelete(`${BASE}/users/${id}/suspend`), "Suspension lifted"),
  };
}

export function SuspendModal({ account, onClose }: { account: { id: string; name: string } | null; onClose: () => void }) {
  const { busy, suspend } = useModeration();
  const [reason, setReason] = useState("");
  const close = () => {
    setReason("");
    onClose();
  };
  return (
    <Modal
      open={Boolean(account)}
      onOpenChange={(o) => !o && close()}
      title={`Suspend ${account?.name ?? ""}?`}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-ink-muted">
          They are signed out everywhere, can't sign in, and nobody sees their profile, posts or comments. You can lift it at
          any time; nothing is deleted.
        </p>
        <div>
          <Label>Reason (they see it when signing in)</Label>
          <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </div>
        <Button
          variant="danger"
          className="w-full"
          disabled={busy}
          onClick={() => account && void suspend(account.id, reason).then((ok) => ok && close())}
        >
          Suspend account
        </Button>
      </div>
    </Modal>
  );
}

/** Admin only: reported content, and accounts to suspend. */
export function ModerationCard() {
  const { busy, remove, dismiss, unsuspend } = useModeration();
  const [suspending, setSuspending] = useState<{ id: string; name: string } | null>(null);
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const { data: reports } = useQuery({
    queryKey: ["admin-moderation", "reports"],
    queryFn: () => apiGet<{ items: ReportedItem[] }>(`${BASE}/reports`),
  });
  const { data: accounts } = useQuery({
    queryKey: ["admin-moderation", "users", q],
    queryFn: () => apiGet<{ users: Account[] }>(`${BASE}/users?q=${encodeURIComponent(q)}`),
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-ink">Open reports</h2>
        {!reports ? (
          <Skeleton className="h-32 rounded-2xl" />
        ) : reports.items.length === 0 ? (
          <Card className="p-5 text-sm text-ink-muted">Nothing to review.</Card>
        ) : (
          reports.items.map((item) => (
            <Card key={`${item.target_type}:${item.target_id}`} className="space-y-3 p-5">
              <div>
                <div className="text-sm font-semibold text-ink">
                  {NAME[item.target_type]} by {item.author?.display_name ?? "a deleted account"}
                </div>
                {item.author && <div className="truncate text-xs text-ink-faint">{item.author.email}</div>}
              </div>
              {item.content ? (
                <div className="space-y-2 rounded-xl bg-well p-3">
                  <p className="whitespace-pre-line break-words text-sm text-ink-soft">{item.content.text || "No text"}</p>
                  <div className="flex gap-2 overflow-x-auto">
                    {(item.content.photo_urls ?? [item.content.photo_url]).map(
                      (src, i) => src && <img key={i} src={src} alt="Reported photo" className="max-h-64 shrink-0 rounded-lg object-contain" />
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-ink-muted">Already deleted.</p>
              )}
              <ul className="space-y-1 text-xs text-ink-muted">
                {item.reports.map((r, i) => (
                  <li key={i} className="break-words">
                    <span className="font-semibold text-ink-soft">{REASON[r.reason] ?? r.reason}</span>, reported by {r.reporter}
                    {r.details && `: ${r.details}`}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {item.content && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void remove(item.target_type, item.target_id)}>
                    {item.target_type === "user" ? "Remove photo and bio" : `Remove ${item.target_type}`}
                  </Button>
                )}
                {item.author && !item.author.is_admin && !item.author.suspended_at && (
                  <Button size="sm" variant="secondary" onClick={() => setSuspending({ id: item.author!.id, name: item.author!.display_name })}>
                    Suspend account
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void dismiss(item.target_type, item.target_id)}>
                  Close report
                </Button>
              </div>
            </Card>
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-ink">{q ? "Accounts" : "Suspended accounts"}</h2>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" aria-label="Search accounts" />
        <Card className="divide-y divide-ink/[0.07] p-0">
          {(accounts?.users ?? []).map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-ink">{u.display_name}</div>
                <div className="truncate text-xs text-ink-faint">{u.email}</div>
                {u.suspended_at && (
                  <div className="text-xs text-danger">Suspended{u.suspended_reason ? `: ${u.suspended_reason}` : ""}</div>
                )}
              </div>
              {u.is_admin ? (
                <span className="text-xs text-ink-faint">Administrator</span>
              ) : u.suspended_at ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void unsuspend(u.id)}>
                  Lift
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setSuspending({ id: u.id, name: u.display_name })}>
                  Suspend
                </Button>
              )}
            </div>
          ))}
          {accounts?.users.length === 0 && (
            <p className="p-5 text-sm text-ink-muted">{q ? "No account found." : "None. Search to find an account."}</p>
          )}
        </Card>
      </section>
      <SuspendModal account={suspending} onClose={() => setSuspending(null)} />
    </div>
  );
}
