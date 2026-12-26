import { useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { apiPost } from "../../lib/api";
import { haptic } from "../../lib/haptics";
import { toggleLike, type LikeResult } from "../../lib/likes";
import type { SocialPost } from "../../lib/types";
import { cn, useToast } from "../ui/primitives";

const SPARKS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * 2 * Math.PI + 0.4;
  const far = i % 2 ? 17 : 23;
  return { "--dx": `${Math.cos(angle) * far}px`, "--dy": `${Math.sin(angle) * far}px` } as CSSProperties;
});

export function LikeButton({ post }: { post: SocialPost }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  // Counts the taps, so that the animation runs anew each time and never on loading
  const [taps, setTaps] = useState(0);
  const liked = post.liked_by_me;

  const tap = () => {
    setTaps((n) => n + 1);
    if (!liked) haptic("tap");
    toggleLike(qc, post, (reaction) => apiPost<LikeResult>(`/api/v1/social/posts/${post.id}/like`, reaction ? { reaction } : undefined)).catch(
      (err: unknown) => toast(err instanceof Error ? err.message : "Your like could not be saved", "error")
    );
  };

  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={`Like, ${post.like_count}`}
      onClick={tap}
      className={cn(
        "press inline-flex cursor-pointer touch-manipulation select-none items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
        liked ? "bg-danger/15 text-danger" : "text-ink-muted hover:bg-ink/[0.06] hover:text-ink"
      )}
    >
      <span className="relative flex h-4 w-4 items-center justify-center">
        {taps > 0 && liked && (
          <span key={taps} aria-hidden="true" className="pointer-events-none absolute inset-0">
            <span className="like-ring absolute -inset-2.5 rounded-full border-2 border-danger" />
            {SPARKS.map((to, i) => (
              <span
                key={i}
                style={to}
                className={cn("like-spark absolute left-1/2 top-1/2 -ml-0.5 -mt-0.5 h-1 w-1 rounded-full", i % 2 ? "bg-accent" : "bg-danger")}
              />
            ))}
          </span>
        )}
        <Heart key={`heart-${taps}`} className={cn("h-4 w-4", liked && "fill-danger", taps > 0 && (liked ? "like-pop" : "like-drop"))} />
      </span>
      <span className="overflow-hidden tabular-nums">
        <span key={post.like_count} className={cn("block", taps > 0 && (liked ? "like-up" : "like-down"))}>
          {post.like_count}
        </span>
      </span>
    </button>
  );
}
