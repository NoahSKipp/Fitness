import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { toggleCommentLike, toggleLike, type LikeResult } from "./likes";
import type { SocialComment, SocialPost } from "./types";

function setup(liked = false, reaction: string | null = null) {
  const qc = new QueryClient();
  const post = { id: "p", liked_by_me: liked, like_count: liked ? 4 : 3, my_reaction: reaction } as SocialPost;
  const other = { id: "q", liked_by_me: false, like_count: 1 } as SocialPost;
  qc.setQueryData(["social-feed", "friends"], { posts: [post, other] });
  qc.setQueryData(["social-post", "p"], { post });
  const now = () => qc.getQueryData<{ posts: SocialPost[] }>(["social-feed", "friends"])!.posts[0];
  // The server, which only switches
  const server = { reaction: liked ? reaction ?? "like" : null as string | null, calls: 0 };
  const send = async (r = "like"): Promise<LikeResult> => {
    await new Promise((done) => setTimeout(done, 5));
    server.calls++;
    server.reaction = server.reaction === r ? null : r;
    return { liked: server.reaction !== null, like_count: 3 + (server.reaction ? 1 : 0), my_reaction: server.reaction, reactions: {} };
  };
  return { qc, now, server, send };
}

describe("likes", () => {
  it("shows the like before the server answers, everywhere", async () => {
    const { qc, now, server, send } = setup();
    const done = toggleLike(qc, now(), send);
    expect(now()).toMatchObject({ liked_by_me: true, like_count: 4 });
    expect(qc.getQueryData<{ post: SocialPost }>(["social-post", "p"])!.post.liked_by_me).toBe(true);
    expect(server.calls).toBe(0);
    await done;
    expect(server).toMatchObject({ reaction: "like", calls: 1 });
  });

  it("ends as the last of several quick taps wanted", async () => {
    for (const taps of [2, 3, 6, 7]) {
      const { qc, now, server, send } = setup();
      // As drawn before the first tap
      const shown = now();
      const first = toggleLike(qc, shown, send);
      for (let i = 1; i < taps; i++) void toggleLike(qc, shown, send);
      await first;
      expect(server.reaction !== null).toBe(taps % 2 === 1);
      expect(now().liked_by_me).toBe(taps % 2 === 1);
    }
  });

  it("goes back when the server can't be reached", async () => {
    const { qc, now } = setup();
    await expect(toggleLike(qc, now(), () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    expect(now()).toMatchObject({ liked_by_me: false, like_count: 3 });
  });

  it("likes comments the same way", async () => {
    const qc = new QueryClient();
    const comment = { id: "c", liked_by_me: false, like_count: 2 } as SocialComment;
    qc.setQueryData(["social-comments", "p"], { comments: [comment] });
    const now = () => qc.getQueryData<{ comments: SocialComment[] }>(["social-comments", "p"])!.comments[0];
    const asked: boolean[] = [];
    const send = async (wanted: boolean) => {
      asked.push(wanted);
      await Promise.resolve();
      return { liked_by_me: wanted, like_count: wanted ? 3 : 2 };
    };
    const done = toggleCommentLike(qc, "p", comment, send);
    expect(now()).toMatchObject({ liked_by_me: true, like_count: 3 });
    void toggleCommentLike(qc, "p", comment, send);
    await done;
    expect(asked).toEqual([true, false]);
    expect(now()).toMatchObject({ liked_by_me: false, like_count: 2 });
  });

  it("takes back other reactions, and copes with a like from another device", async () => {
    const fire = setup(true, "fire");
    await toggleLike(fire.qc, fire.now(), fire.send);
    expect(fire.server).toMatchObject({ reaction: null, calls: 1 });
    const stale = setup();
    stale.server.reaction = "like";
    await toggleLike(stale.qc, stale.now(), stale.send);
    expect(stale.server.reaction).toBe("like");
  });
});
