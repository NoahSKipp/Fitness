import { useEffect, useMemo, useRef, useState } from "react";
import { shareText, type ShareCardData } from "../../lib/share-card";
import { shareVariants } from "../../lib/share-designs";
import { Modal, Skeleton, cn, useToast } from "../ui/primitives";
import { ShareActions } from "./ShareActions";

const LAST_DESIGN_KEY = "anvil_share_design";
const CHECKERBOARD = "repeating-conic-gradient(#5b666c 0% 25%, #48525a 0% 50%) 0 0 / 24px 24px";

function lastDesign(): string | null {
  try {
    return localStorage.getItem(LAST_DESIGN_KEY);
  } catch {
    return null;
  }
}

function ShareCardBody({ data }: { data: ShareCardData }) {
  const { toast } = useToast();
  const variants = useMemo(() => shareVariants(data), [data]);
  const [cards, setCards] = useState<Record<string, { blob: Blob; url: string }>>({});
  const [index, setIndex] = useState(() => Math.max(0, variants.findIndex((v) => v.id === lastDesign())));
  const strip = useRef<HTMLDivElement>(null);
  const startIndex = useRef(index);

  // Draws one design after the other, beginning with the one on screen
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    setCards({});
    void (async () => {
      const first = startIndex.current;
      const order = variants
        .map((v, i) => ({ v, far: Math.abs(i - first) }))
        .sort((a, b) => a.far - b.far);
      for (const { v } of order) {
        try {
          const blob = await v.render();
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setCards((c) => ({ ...c, [v.id]: { blob, url } }));
        } catch (err) {
          if (cancelled) return;
          toast(err instanceof Error ? err.message : "Could not render the card", "error");
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variants]);

  const goTo = (i: number, behavior: ScrollBehavior = "smooth") => {
    const el = strip.current;
    if (el) el.scrollTo({ left: el.clientWidth * i, behavior });
  };
  useEffect(() => {
    goTo(startIndex.current, "auto");
  }, []);

  const current = variants[Math.min(index, variants.length - 1)];
  const card = cards[current.id];
  const slug = data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workout";
  const filename = `anvil-${slug}-${current.id}.png`;
  const caption = `${data.title} on Anvil`;

  const remember = () => {
    try {
      localStorage.setItem(LAST_DESIGN_KEY, current.id);
    } catch {
      // not important
    }
  };

  return (
    <div className="space-y-3">
      <div
        ref={strip}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="flex snap-x snap-mandatory overflow-x-auto no-scrollbar"
        aria-label="Card designs"
      >
        {variants.map((v) => (
          <div key={v.id} className="flex w-full shrink-0 snap-center justify-center px-1">
            {cards[v.id] ? (
              <img
                src={cards[v.id].url}
                alt={`Share card: ${v.label}`}
                style={v.transparent ? { background: CHECKERBOARD } : undefined}
                className="aspect-[4/5] max-h-[52dvh] rounded-2xl"
              />
            ) : (
              <Skeleton className="aspect-[4/5] h-[52dvh] max-w-full rounded-2xl" />
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center">
          {variants.map((v, i) => (
            <button
              key={v.id}
              type="button"
              aria-label={v.label}
              aria-current={i === index}
              onClick={() => goTo(i)}
              className="p-1.5 cursor-pointer"
            >
              <span className={cn("block h-2 rounded-full transition-all", i === index ? "w-5 bg-accent" : "w-2 bg-ink/25")} />
            </button>
          ))}
        </div>
        <div className="text-sm font-semibold text-ink">{current.label}</div>
        <div className="h-4 text-xs text-ink-muted">
          {current.transparent ? "See-through background, made for photos and stories" : ""}
        </div>
      </div>

      <ShareActions blob={card?.blob ?? null} filename={filename} caption={caption} text={() => shareText(data)} onUsed={remember} />
    </div>
  );
}

export function ShareCardModal({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ShareCardData | null;
}) {
  // The page behind may render again with an equal but new object; the cards should not be redrawn for that
  const key = data ? JSON.stringify(data) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable = useMemo(() => data, [key]);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Share workout" maxWidth="max-w-md">
      {stable && <ShareCardBody data={stable} />}
    </Modal>
  );
}
