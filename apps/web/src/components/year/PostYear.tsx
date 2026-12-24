import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { ApiError, apiPost } from "../../lib/api";
import { pageJpeg, type YearPage } from "../../lib/year-review";
import { useAuthStore } from "../../stores/auth-store";
import { Button, SegmentedTabs, Textarea, cn, useToast } from "../ui/primitives";

/** Pick cards of the year in review and post them to the feed as one swipeable post. */
export function PostYear({ pages, year, first, onDone }: { pages: YearPage[]; year: number; first: string; onDone: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isPrivate = Boolean(useAuthStore((s) => s.user?.is_private));
  const [chosen, setChosen] = useState<string[]>([first]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<"public" | "friends">(isPrivate ? "friends" : "public");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    let stale = false;
    void (async () => {
      for (const p of pages) {
        // One per frame, so the sheet opens smoothly
        await new Promise((r) => setTimeout(r, 0));
        if (stale) return;
        const src = pageJpeg(p, 240);
        setThumbs((t) => ({ ...t, [p.id]: src }));
      }
    })();
    return () => {
      stale = true;
    };
  }, [pages]);

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const all = chosen.length === pages.length;

  const post = async () => {
    setPosting(true);
    try {
      await apiPost("/api/v1/social/year-posts", {
        year,
        caption: caption.trim() || null,
        // Always in the order of the review
        photos: pages.filter((p) => chosen.includes(p.id)).map((p) => pageJpeg(p, 720)),
        visibility,
      });
      void queryClient.invalidateQueries({ queryKey: ["social-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["social-profile"] });
      toast("Posted to your feed", "success");
      onDone();
    } catch (err) {
      const old = err instanceof ApiError && err.status === 404;
      toast(old ? "Your server needs an update for this" : err instanceof Error ? err.message : "Could not post", "error");
      setPosting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-muted">
          {chosen.length} of {pages.length} cards
        </span>
        <Button size="sm" variant="ghost" onClick={() => setChosen(all ? [first] : pages.map((p) => p.id))}>
          {all ? "Only this card" : "Select all"}
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {pages.map((p) => {
          const on = chosen.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              aria-label={p.alt}
              onClick={() => toggle(p.id)}
              className={cn("relative aspect-[9/16] overflow-hidden rounded-lg cursor-pointer", on ? "ring-2 ring-ink" : "opacity-60")}
              style={{ background: p.bg }}
            >
              {thumbs[p.id] && <img src={thumbs[p.id]} alt="" className="h-full w-full object-cover" />}
              {on && (
                <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-canvas">
                  <Check className="h-3.5 w-3.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <Textarea rows={2} maxLength={1500} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Say something about your year (optional)" aria-label="Text" />
      {isPrivate ? (
        <p className="text-sm text-ink-muted">Your profile is private, so only your followers see this.</p>
      ) : (
        <SegmentedTabs
          items={[
            { id: "public", label: "Everyone" },
            { id: "friends", label: "Followers only" },
          ]}
          value={visibility}
          onChange={setVisibility}
        />
      )}
      <Button className="w-full" disabled={posting || chosen.length === 0} onClick={() => void post()}>
        {posting ? "Posting..." : chosen.length === 0 ? "Pick at least one card" : "Post to feed"}
      </Button>
    </div>
  );
}
