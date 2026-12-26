import type { QueryClient } from "@tanstack/react-query";
import type { SocialPost } from "./types";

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
 * Shows the like at once and tells the server afterwards. The server only knows "the other way round",
 * so requests go one after the other until it agrees with the last tap.
 */
export async function toggleLike(
  qc: QueryClient,
  shown: SocialPost,
  send: (reaction: string | undefined) => Promise<LikeResult>
): Promise<void> {
  const post = current(qc, shown);
  const wanted = !post.liked_by_me;
  // A list that is still loading would bring back the old heart
  void qc.cancelQueries(inLists);
  patch(qc, post.id, { liked_by_me: wanted, like_count: Math.max(0, post.like_count + (wanted ? 1 : -1)) });

  const busy = running.get(post.id);
  if (busy) {
    busy.wanted = wanted;
    busy.tries = 0;
    return;
  }
  const job = { wanted, tries: 0 };
  running.set(post.id, job);
  let known: State = { liked_by_me: post.liked_by_me, like_count: post.like_count, my_reaction: post.my_reaction, reactions: post.reactions };
  try {
    while (known.liked_by_me !== job.wanted && job.tries++ < 3) {
      // Taking back means naming the reaction that is there: older versions had more than the heart
      const { liked, ...rest } = await send(known.liked_by_me ? known.my_reaction ?? undefined : undefined);
      known = { liked_by_me: liked, ...rest };
    }
  } finally {
    running.delete(post.id);
    patch(qc, post.id, known);
  }
}
