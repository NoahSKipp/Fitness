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

/** A heart that springs up when tapped. Small: number below, for comments. */
export function HeartButton({ liked, count, label, small = false, onTap }: { liked: boolean; count: number; label: string; small?: boolean; onTap: () => void }) {
  // Counts the taps, so that the animation runs anew each time and never on loading
  const [taps, setTaps] = useState(0);
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={`${label}, ${count}`}
      onClick={() => {
        setTaps((n) => n + 1);
        if (!liked) haptic("tap");
        onTap();
      }}
      className={cn(
        "press inline-flex cursor-pointer touch-manipulation select-none items-center text-xs font-semibold transition-colors",
        small ? "min-w-10 flex-col gap-0.5 px-2 py-1" : "gap-1.5 rounded-lg px-3 py-1.5",
        liked ? "text-danger" : "text-ink-muted hover:text-ink",
        !small && (liked ? "bg-danger/15" : "hover:bg-ink/[0.06]")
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
      {/* Keeps its line when empty, so that nothing jumps */}
      <span className="h-4 overflow-hidden leading-4 tabular-nums">
        {(count > 0 || !small) && (
          <span key={count} className={cn("block", taps > 0 && (liked ? "like-up" : "like-down"))}>
            {count}
          </span>
        )}
      </span>
    </button>
  );
}

export function LikeButton({ post }: { post: SocialPost }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return (
    <HeartButton
      liked={post.liked_by_me}
      count={post.like_count}
      label="Like"
      onTap={() =>
        toggleLike(qc, post, (reaction) =>
          apiPost<LikeResult>(`/api/v1/social/posts/${post.id}/like`, reaction ? { reaction } : undefined)
        ).catch((err: unknown) => toast(err instanceof Error ? err.message : "Your like could not be saved", "error"))
      }
    />
  );
}
