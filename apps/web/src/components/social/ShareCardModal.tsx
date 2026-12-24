import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCopy, Download, Share2 } from "lucide-react";
import { shareImage, shareText, type ShareCardData } from "../../lib/share-card";
import { shareVariants } from "../../lib/share-designs";
import {
  hasNativeImageShare,
  nativeSaveImage,
  nativeShareImage,
  shareTargets,
  type ShareTarget,
} from "../../lib/native-image";
import { Modal, Skeleton, cn, useToast } from "../ui/primitives";

const LAST_DESIGN_KEY = "anvil_share_design";
const CHECKERBOARD = "repeating-conic-gradient(#5b666c 0% 25%, #48525a 0% 50%) 0 0 / 24px 24px";

function lastDesign(): string | null {
  try {
    return localStorage.getItem(LAST_DESIGN_KEY);
  } catch {
    return null;
  }
}

function ShareAction({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-[4.5rem] shrink-0 flex-col items-center gap-1.5 text-xs font-medium text-ink-soft cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
    >
      <span className="flex h-13 w-13 items-center justify-center overflow-hidden rounded-full bg-raised">{icon}</span>
      <span className="w-full truncate text-center">{label}</span>
    </button>
  );
}

function ShareCardBody({ data }: { data: ShareCardData }) {
  const { toast } = useToast();
  const variants = useMemo(() => shareVariants(data), [data]);
  const [cards, setCards] = useState<Record<string, { blob: Blob; url: string }>>({});
  const [index, setIndex] = useState(() => Math.max(0, variants.findIndex((v) => v.id === lastDesign())));
  const [targets, setTargets] = useState<ShareTarget[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const startIndex = useRef(index);

  useEffect(() => {
    void shareTargets().then(setTargets);
  }, []);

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

  const share = async (target?: string) => {
    if (!card) return;
    remember();
    try {
      if (hasNativeImageShare()) {
        await nativeShareImage(card.blob, filename, caption, target);
        return;
      }
      const ok = await shareImage(card.blob, filename, caption);
      if (!ok) toast("Sharing isn't available here. Use Save instead.", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not share the card", "error");
    }
  };

  const save = async () => {
    if (!card) return;
    remember();
    try {
      if (hasNativeImageShare()) {
        toast(`Saved to ${await nativeSaveImage(card.blob, filename)}`, "success");
        return;
      }
      const a = document.createElement("a");
      a.href = card.url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast("Image saved", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the image", "error");
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(shareText(data));
      toast("Workout copied as text", "success");
    } catch {
      toast("Could not copy the text", "error");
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

      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 no-scrollbar sm:-mx-5 sm:px-5">
        {targets.map((t) => (
          <ShareAction
            key={t.id}
            label={t.label}
            icon={<img src={t.icon} alt="" className="h-full w-full object-cover" />}
            disabled={!card}
            onClick={() => void share(t.id)}
          />
        ))}
        <ShareAction
          label={targets.length > 0 ? "More" : "Share"}
          icon={<Share2 className="h-5 w-5" />}
          disabled={!card}
          onClick={() => void share()}
        />
        <ShareAction label="Save" icon={<Download className="h-5 w-5" />} disabled={!card} onClick={() => void save()} />
        <ShareAction label="Copy text" icon={<ClipboardCopy className="h-5 w-5" />} onClick={() => void copyText()} />
      </div>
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
