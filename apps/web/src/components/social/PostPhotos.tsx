import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../lib/api";
import type { SocialPost } from "../../lib/types";
import { cn } from "../ui/primitives";

/** Year in review cards side by side. The feed only brings the first one; the others load once the post is on screen. */
export function PostPhotos({ post }: { post: SocialPost }) {
  const count = post.photo_count ?? 1;
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [page, setPage] = useState(0);
  const { data } = useQuery({
    queryKey: ["post-photos", post.id],
    queryFn: () => apiGet<{ photos: string[] }>(`/api/v1/social/posts/${post.id}/photos`),
    enabled: seen && count > 1,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        watch.disconnect();
      }
    });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  return (
    <div>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          const room = el.scrollWidth - el.clientWidth;
          setPage(room > 0 ? Math.round((el.scrollLeft / room) * (count - 1)) : 0);
        }}
        className={cn("flex gap-2 overflow-x-auto snap-x snap-mandatory no-scrollbar", count === 1 && "justify-center")}
      >
        {Array.from({ length: count }, (_, i) => {
          const src = i === 0 ? post.photo_url : data?.photos[i];
          return (
            <div key={i} className="aspect-[9/16] w-4/5 max-w-80 shrink-0 snap-center overflow-hidden rounded-xl bg-well">
              {src && <img src={src} alt={`${post.title}, card ${i + 1} of ${count}`} className="h-full w-full object-cover" />}
            </div>
          );
        })}
      </div>
      {count > 1 && (
        <div className="flex justify-center gap-1.5 pt-2" aria-hidden>
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className={cn("h-1.5 w-1.5 rounded-full transition-colors", page === i ? "bg-ink" : "bg-ink/25")} />
          ))}
        </div>
      )}
    </div>
  );
}
