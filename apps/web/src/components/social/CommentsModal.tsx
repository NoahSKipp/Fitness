import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ChevronRight, Flag, MessageCircle, Trash2, X } from "lucide-react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../lib/api";
import { toggleCommentLike } from "../../lib/likes";
import { timeAgo } from "../../lib/time-ago";
import type { SocialComment, SocialPost } from "../../lib/types";
import { UserAvatar } from "../layout/AppShell";
import { ConfirmModal, Modal, Skeleton, cn, useToast } from "../ui/primitives";
import { HeartButton, LikeButton } from "./LikeButton";
import type { ReportTarget } from "./SafetyDialog";

const QUICK = ["💪", "🔥", "👏", "🏆", "🙌", "😅", "❤️"];
/** Longer threads start folded to this many replies. */
const FOLDED = 2;

interface Props {
  post: SocialPost;
  currentUserId: string;
  /** The comment a notification was about. */
  focus: string | null;
  onOpenProfile: (id: string) => void;
  onOpenWorkout?: () => void;
  onChanged: () => void;
  onReport?: (target: ReportTarget) => void;
}

/** All comments of a post, with just enough of the post to know what they are about. */
export function CommentsModal({ open, onClose, ...rest }: Props & { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Comments"
      fullScreenMobile
      contentClassName="sm:h-[85vh]"
      bodyClassName="flex flex-col overflow-hidden p-0 sm:p-0"
    >
      <Comments {...rest} />
    </Modal>
  );
}

function Comments({ post, currentUserId, focus, onOpenProfile, onOpenWorkout, onChanged, onReport }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const key = ["social-comments", post.id];
  const { data, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: () => apiGet<{ comments: SocialComment[] }>(`/api/v1/social/posts/${post.id}/comments`),
    staleTime: 0,
  });
  const [text, setText] = useState("");
  const [answering, setAnswering] = useState<SocialComment | null>(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<SocialComment | null>(null);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  // The comment to scroll to: the one of the notification first, then what was just written
  const [target, setTarget] = useState(focus);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const all = data?.comments ?? [];
  const threads = all.filter((c) => !c.parent_id);
  const repliesTo = (id: string) => all.filter((c) => c.parent_id === id);
  const description = post.caption || post.workout?.description || null;

  const targetComment = target ? all.find((c) => c.id === target) : undefined;
  const targetId = targetComment?.id;
  useEffect(() => {
    if (!targetId) return;
    const row = list.current?.querySelector(`[data-comment="${targetId}"]`);
    row?.scrollIntoView({ block: "center" });
  }, [targetId]);

  // Grows with what is typed, up to a few lines
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  const answer = (c: SocialComment) => {
    setAnswering(c);
    input.current?.focus();
  };

  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      const { comment } = await apiPost<{ comment: SocialComment }>(`/api/v1/social/posts/${post.id}/comments`, {
        content,
        reply_to: answering?.id,
      });
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<{ comments: SocialComment[] }>(key, (now) => ({ comments: [...(now?.comments ?? []), comment] }));
      setText("");
      setAnswering(null);
      setTarget(comment.id);
      void refetch();
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Your comment could not be posted", "error");
    } finally {
      setSending(false);
    }
  };

  const row = (c: SocialComment, reply = false) => (
    <div key={c.id} data-comment={c.id} className={cn("flex gap-3 rounded-lg py-2.5", c.id === targetId && "comment-flash")}>
      <button type="button" onClick={() => onOpenProfile(c.author.id)} aria-label={c.author.display_name} className="shrink-0 cursor-pointer self-start">
        <UserAvatar name={c.author.display_name} avatarUrl={c.author.avatar_url} size={reply ? "xs" : "sm"} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm">
          <button type="button" onClick={() => onOpenProfile(c.author.id)} className="cursor-pointer truncate font-semibold text-ink">
            {c.author.display_name}
          </button>
          <span className="shrink-0 text-xs text-ink-muted">{timeAgo(c.created_at)}</span>
        </p>
        <p className="whitespace-pre-line break-words text-[15px] leading-snug text-ink-soft">
          {c.reply_to && <span className="font-semibold text-ink">@{c.reply_to} </span>}
          {c.content}
        </p>
        <div className="-mb-1.5 -ml-2 flex items-center text-xs font-semibold text-ink-muted">
          {/* A server from before 0.56 knows no replies and no likes here */}
          {c.like_count !== undefined && (
            <button type="button" onClick={() => answer(c)} className="cursor-pointer px-2 py-2 hover:text-ink">
              Reply
            </button>
          )}
          {c.author.id === currentUserId ? (
            <button type="button" aria-label="Delete comment" onClick={() => setRemoving(c)} className="cursor-pointer p-2 text-ink-faint hover:text-danger">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : (
            onReport && (
              <button
                type="button"
                aria-label="Report comment"
                onClick={() => onReport({ type: "comment", id: c.id, authorId: c.author.id, authorName: c.author.display_name })}
                className="cursor-pointer p-2 text-ink-faint hover:text-ink"
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>
      </div>
      {c.like_count !== undefined && (
        <div className="-mr-2 shrink-0">
          <HeartButton
            small
            liked={c.liked_by_me ?? false}
            count={c.like_count}
            label="Like comment"
            onTap={() =>
              toggleCommentLike(qc, post.id, c, (wanted) =>
                wanted ? apiPut(`/api/v1/social/comments/${c.id}/like`) : apiDelete(`/api/v1/social/comments/${c.id}/like`)
              ).catch((err: unknown) => toast(err instanceof Error ? err.message : "Your like could not be saved", "error"))
            }
          />
        </div>
      )}
    </div>
  );

  const about = (
    <>
      <span className="flex items-center gap-3">
        <UserAvatar name={post.author.display_name} avatarUrl={post.author.avatar_url} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink">{post.author.display_name}</span>
          <span className="block text-xs text-ink-muted">
            {new Date(post.created_at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </span>
        </span>
        {onOpenWorkout && <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" />}
      </span>
      <span className="mt-2.5 block font-display text-xl font-bold leading-tight text-ink">{post.title}</span>
      {description && <span className="mt-0.5 line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-ink-soft">{description}</span>}
    </>
  );

  return (
    <>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <section className="border-b border-ink/[0.08] px-4 pb-2.5 pt-4 sm:px-5">
          {onOpenWorkout ? (
            <button type="button" onClick={onOpenWorkout} aria-label={`Show workout: ${post.title}`} className="block w-full cursor-pointer text-left">
              {about}
            </button>
          ) : (
            about
          )}
          <div className="mt-2.5 flex items-center justify-between">
            <LikeButton post={post} />
            <span className="text-sm tabular-nums text-ink-muted">
              {all.length || post.comment_count} {(all.length || post.comment_count) === 1 ? "comment" : "comments"}
            </span>
          </div>
        </section>

        <div className="px-4 py-2 sm:px-5">
          {isError ? (
            <p className="py-10 text-center text-sm text-ink-muted">
              The comments could not be loaded.{" "}
              <button type="button" onClick={() => void refetch()} className="cursor-pointer font-semibold text-ink underline">
                Try again
              </button>
            </p>
          ) : !data ? (
            <div className="space-y-3 py-3">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : threads.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-sm text-ink-muted">
              <MessageCircle className="h-6 w-6" /> No comments yet. Write the first one.
            </div>
          ) : (
            threads.map((c) => {
              const replies = repliesTo(c.id);
              const open = unfolded.has(c.id) || targetComment?.parent_id === c.id || replies.length <= FOLDED + 1;
              return (
                <div key={c.id}>
                  {row(c)}
                  {replies.length > 0 && (
                    <div className="ml-4 border-l border-ink/[0.12] pl-4">
                      {(open ? replies : replies.slice(0, FOLDED)).map((r) => row(r, true))}
                      {!open && (
                        <button
                          type="button"
                          onClick={() => setUnfolded((now) => new Set(now).add(c.id))}
                          className="cursor-pointer py-2 text-sm font-semibold text-ink-muted hover:text-ink"
                        >
                          Show {replies.length - FOLDED} more replies
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <form
        className="shrink-0 border-t border-ink/[0.08] bg-canvas px-4 pb-3 pt-2 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {answering && (
          <div className="flex items-center justify-between gap-3 pb-1 text-sm text-ink-muted">
            <span className="truncate">
              Replying to <strong className="font-semibold text-ink">{answering.author.display_name}</strong>
            </span>
            <button type="button" aria-label="Don't reply" onClick={() => setAnswering(null)} className="cursor-pointer p-1.5 hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex justify-between pb-1.5">
          {QUICK.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`Add ${e}`}
              // Keeps the keyboard as it is
              onPointerDown={(ev) => ev.preventDefault()}
              onClick={() => setText((t) => (t + e).slice(0, 600))}
              className="press cursor-pointer rounded-lg px-2 py-1 text-2xl leading-none"
            >
              {e}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            ref={input}
            rows={1}
            value={text}
            maxLength={600}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // On a keyboard Enter sends; on a phone it starts a new line
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={answering ? "Write a reply" : "Write a comment"}
            aria-label={answering ? "Write a reply" : "Write a comment"}
            className="min-h-11 flex-1 resize-none rounded-2xl bg-raised px-4 py-2.5 text-base leading-6 text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-ink/40"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={!text.trim() || sending}
            className="press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary disabled:cursor-default disabled:bg-raised disabled:text-ink-faint"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        </div>
      </form>

      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Delete this comment?"
        description={removing && repliesTo(removing.id).length > 0 ? "The replies below it are removed too." : "It is removed for good."}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await apiDelete(`/api/v1/social/comments/${removing.id}`);
            if (answering && (answering.id === removing.id || answering.parent_id === removing.id)) setAnswering(null);
            await refetch();
            onChanged();
          } catch (err) {
            toast(err instanceof Error ? err.message : "The comment could not be deleted", "error");
          }
        }}
      />
    </>
  );
}
