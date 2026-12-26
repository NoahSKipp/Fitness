import type { QueryClient } from "@tanstack/react-query";
import type { SocialComment, SocialPost } from "./types";

export interface LikeResult {
  liked: boolean;
  like_count: number;
  my_reaction: string | null;
  reactions: Record<string, number>;
}
type State = Pick<SocialPost, "liked_by_me" | "like_count" | "my_reaction" | "reactions">;

const LISTS = ["social-feed", "social-post", "social-profile"];
const inLists = { predicate: (q: { queryKey: readonly unknown[] }) => LISTS.includes(String(q.queryKey[0])) };

/** Changes a post everywhere it is on screen. */
function patch(qc: QueryClient, id: string, change: Partial<State>): void {
  const fix = (p: SocialPost) => (p.id === id ? { ...p, ...change } : p);
  qc.setQueriesData<{ posts?: SocialPost[]; post?: SocialPost }>(inLists, (data) =>
    data && { ...data, ...(data.posts && { posts: data.posts.map(fix) }), ...(data.post && { post: fix(data.post) }) }
  );
}

/** The newest state: what a card was drawn with can be a tap behind. */
function current(qc: QueryClient, post: SocialPost): SocialPost {
  for (const [, data] of qc.getQueriesData<{ posts?: SocialPost[]; post?: SocialPost }>(inLists)) {
    const found = data?.posts?.find((p) => p.id === post.id) ?? (data?.post?.id === post.id ? data.post : undefined);
    if (found) return found;
  }
  return post;
}

const running = new Map<string, { wanted: boolean; tries: number }>();

/**
 * Brings the server to what the last tap wanted, one request after the other, while the screen already shows it.
 * Ends with what the server last said, also after an error.
 */
async function settle<T extends { liked_by_me: boolean }>(
  key: string,
  wanted: boolean,
  known: T,
  send: (known: T, wanted: boolean) => Promise<T>,
  show: (state: T) => void
): Promise<void> {
  const busy = running.get(key);
  if (busy) {
    busy.wanted = wanted;
    busy.tries = 0;
    return;
  }
  const job = { wanted, tries: 0 };
  running.set(key, job);
  try {
    while (known.liked_by_me !== job.wanted && job.tries++ < 3) known = await send(known, job.wanted);
  } finally {
    running.delete(key);
    show(known);
  }
}

const count = (now: number, wanted: boolean) => Math.max(0, now + (wanted ? 1 : -1));

/** The server only knows "the other way round" for posts. */
export async function toggleLike(
  qc: QueryClient,
  shown: SocialPost,
  send: (reaction: string | undefined) => Promise<LikeResult>
): Promise<void> {
  const post = current(qc, shown);
  const wanted = !post.liked_by_me;
  // A list that is still loading would bring back the old heart
  void qc.cancelQueries(inLists);
  patch(qc, post.id, { liked_by_me: wanted, like_count: count(post.like_count, wanted) });
  const known: State = { liked_by_me: post.liked_by_me, like_count: post.like_count, my_reaction: post.my_reaction, reactions: post.reactions };
  await settle(
    post.id,
    wanted,
    known,
    async (now) => {
      // Taking back means naming the reaction that is there: older versions had more than the heart
      const { liked, ...rest } = await send(now.liked_by_me ? now.my_reaction ?? undefined : undefined);
      return { liked_by_me: liked, ...rest };
    },
    (state) => patch(qc, post.id, state)
  );
}

type CommentState = { liked_by_me: boolean; like_count: number };

export async function toggleCommentLike(
  qc: QueryClient,
  postId: string,
  shown: SocialComment,
  send: (wanted: boolean) => Promise<CommentState>
): Promise<void> {
  const key = ["social-comments", postId];
  const show = (state: CommentState) =>
    qc.setQueryData<{ comments: SocialComment[] }>(
      key,
      (data) => data && { comments: data.comments.map((c) => (c.id === shown.id ? { ...c, ...state } : c)) }
    );
  const comment = qc.getQueryData<{ comments: SocialComment[] }>(key)?.comments.find((c) => c.id === shown.id) ?? shown;
  const known = { liked_by_me: comment.liked_by_me ?? false, like_count: comment.like_count ?? 0 };
  const wanted = !known.liked_by_me;
  void qc.cancelQueries({ queryKey: key });
  show({ liked_by_me: wanted, like_count: count(known.like_count, wanted) });
  await settle(comment.id, wanted, known, (_, now) => send(now), show);
}
