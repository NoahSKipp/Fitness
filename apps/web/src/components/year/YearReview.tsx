import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronRight, Share2, X } from "lucide-react";
import { create } from "zustand";
import { apiGet } from "../../lib/api";
import { useBackHandler } from "../../lib/back-navigation";
import { PAGE_H, PAGE_W, pageImage, yearPages, type YearPage, type YearReview } from "../../lib/year-review";
import { useAuthStore } from "../../stores/auth-store";
import { ShareActions } from "../social/ShareActions";
import { PostYear } from "./PostYear";
import { Button, Modal, cn } from "../ui/primitives";

const PAGE_SECONDS = 8;
const HIDDEN_KEY = "anvil_year_review_hidden";
const timeZone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");

const useOpenYear = create<{ year: number | null }>(() => ({ year: null }));
export const openYearReview = (year: number) => useOpenYear.setState({ year });
const close = () => useOpenYear.setState({ year: null });

function useYears() {
  return useQuery({
    queryKey: ["analytics", "years"],
    queryFn: () =>
      apiGet<{ years: Array<{ year: number; workouts: number }>; season: number | null }>(`/api/v1/analytics/years?tz=${timeZone()}`),
    staleTime: 60 * 60_000,
    retry: false, // A server from before 0.51.0 does not have it
  }).data;
}

function Banner({ year, onHide }: { year: number; onHide?: () => void }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-accent text-on-accent">
      <button type="button" onClick={() => openYearReview(year)} className="flex w-full items-center gap-4 p-4 text-left cursor-pointer">
        <span className="font-stat text-5xl font-bold leading-none tabular-nums">{year}</span>
        <span className="min-w-0 flex-1">
          <span className="font-display block text-xl font-bold leading-tight">Your year in Iron</span>
          <span className="block text-sm">Look back and share it</span>
        </span>
        {!onHide && <ChevronRight className="h-5 w-5 shrink-0" />}
      </button>
      {onHide && (
        <button type="button" onClick={onHide} aria-label="Hide" className="absolute right-1 top-1 p-2.5 cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** On the dashboard from mid December to the end of January, until it is hidden. */
export function YearReviewPrompt() {
  const years = useYears();
  const [hidden, setHidden] = useState(() => {
    try {
      return Number(localStorage.getItem(HIDDEN_KEY));
    } catch {
      return 0;
    }
  });
  const season = years?.season;
  if (!season || hidden === season) return null;
  return (
    <Banner
      year={season}
      onHide={() => {
        setHidden(season);
        try {
          localStorage.setItem(HIDDEN_KEY, String(season));
        } catch {
          // it comes back next time
        }
      }}
    />
  );
}

/** In Statistics all year round: the newest year large, older ones as buttons. */
export function YearReviewCard() {
  const years = useYears()?.years ?? [];
  if (years.length === 0) return null;
  return (
    <div className="space-y-2">
      <Banner year={years[0].year} />
      {years.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {years.slice(1).map((y) => (
            <Button key={y.year} size="sm" variant="secondary" className="shrink-0" onClick={() => openYearReview(y.year)}>
              {y.year}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function Story({ pages, year }: { pages: YearPage[]; year: number }) {
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const clock = useRef(0);
  const held = useRef(false);
  const press = useRef<{ x: number; at: number } | null>(null);
  const calm = useRef(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  const page = pages[index];

  const go = useCallback(
    (step: number) => setIndex((i) => Math.min(pages.length - 1, Math.max(0, i + step))),
    [pages.length]
  );

  useEffect(() => {
    clock.current = 0;
  }, [index]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    if (calm.current) {
      page.draw(ctx, 99);
      return;
    }
    let frame = 0;
    let last = performance.now();
    let settled = false;
    const tick = (now: number) => {
      // A hidden tab stops the frames; do not jump ahead afterwards
      if (!held.current && !sharing) clock.current += Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = clock.current;
      // Nothing moves any more after 5 seconds
      if (!settled) page.draw(ctx, t);
      settled = t > 5;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, t / PAGE_SECONDS)})`;
      if (t >= PAGE_SECONDS && index < pages.length - 1) {
        go(1);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [page, index, sharing, go, pages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sharing) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, sharing]);

  const release = (e: React.PointerEvent) => {
    const start = press.current;
    press.current = null;
    held.current = false;
    if (!start) return;
    const moved = e.clientX - start.x;
    if (Math.abs(moved) > 45) go(moved < 0 ? 1 : -1);
    // A longer press only pauses
    else if (performance.now() - start.at < 300) {
      const box = e.currentTarget.getBoundingClientRect();
      go(e.clientX - box.left < box.width * 0.3 ? -1 : 1);
    }
  };

  return (
    <div className="flex h-full flex-col transition-colors duration-300 safe-pt safe-pb" style={{ background: page.bg, color: page.fg }}>
      <div className="flex items-center gap-2 px-3 pt-2">
        <div className="flex flex-1 gap-1" aria-label={`Page ${index + 1} of ${pages.length}`}>
          {pages.map((p, i) => (
            <span key={p.id} className="h-1 flex-1 overflow-hidden rounded-full bg-current/25">
              <span
                key={i === index ? "now" : "other"}
                ref={i === index ? bar : undefined}
                className="block h-full origin-left rounded-full bg-current"
                style={{ transform: `scaleX(${i < index || (i === index && calm.current) ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        <button type="button" onClick={close} aria-label="Close" className="p-2.5 cursor-pointer">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div
        className="flex min-h-0 flex-1 touch-pan-y select-none items-center justify-center cursor-pointer"
        onPointerDown={(e) => {
          press.current = { x: e.clientX, at: performance.now() };
          held.current = true;
        }}
        onPointerUp={release}
        onPointerCancel={() => {
          press.current = null;
          held.current = false;
        }}
        onPointerLeave={() => {
          press.current = null;
          held.current = false;
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvas} width={PAGE_W} height={PAGE_H} role="img" aria-label={page.alt} className="max-h-full max-w-full" />
      </div>
      <div className="flex justify-center px-4 pb-3 pt-1">
        <button
          type="button"
          onClick={() => {
            setBlob(null);
            setPosting(false);
            setSharing(true);
            void pageImage(page).then(setBlob, () => setSharing(false));
          }}
          className="flex h-12 items-center gap-2 rounded-xl px-6 text-base font-semibold cursor-pointer active:scale-95 transition-transform"
          style={{ background: page.fg, color: page.bg }}
        >
          <Share2 className="h-5 w-5" /> Share this page
        </button>
      </div>
      <Modal open={sharing} onOpenChange={setSharing} title={posting ? "Post to your feed" : "Share this page"} maxWidth="max-w-md">
        {posting ? (
          <PostYear pages={pages} year={year} first={page.id} onDone={() => setSharing(false)} />
        ) : (
          <ShareActions
            blob={blob}
            filename={`anvil-${year}-in-iron-${page.id}.png`}
            caption={`My ${year} in Iron, made with Anvil`}
            onPost={() => setPosting(true)}
          />
        )}
      </Modal>
    </div>
  );
}

function StoryLoader({ year }: { year: number }) {
  const user = useAuthStore((s) => s.user);
  const { data, isError, refetch } = useQuery({
    queryKey: ["analytics", "years", year],
    queryFn: () => apiGet<YearReview>(`/api/v1/analytics/years/${year}?tz=${timeZone()}`),
    staleTime: 5 * 60_000,
  });
  const [pages, setPages] = useState<YearPage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const name = user?.display_name ?? "You";
  const unit = user?.weight_unit ?? "kg";
  useEffect(() => {
    if (!data) return;
    let stale = false;
    yearPages(data, name, unit).then(
      (p) => !stale && setPages((old) => old ?? p),
      () => !stale && setFailed(true)
    );
    return () => {
      stale = true;
    };
  }, [data, name, unit]);

  if (pages) return <Story pages={pages} year={year} />;
  const broken = isError || failed;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-accent p-8 text-center text-on-accent">
      <span className={cn("font-stat text-8xl font-bold", !broken && "animate-pulse")}>{year}</span>
      {broken ? (
        <>
          <p className="text-sm">Couldn't put your year together. Check your connection and try again.</p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setFailed(false);
                void refetch();
              }}
            >
              Try again
            </Button>
            <Button variant="secondary" onClick={close}>
              Close
            </Button>
          </div>
        </>
      ) : (
        <p className="text-sm">Adding it all up…</p>
      )}
    </div>
  );
}

/** Full-screen year in review; opened from anywhere with openYearReview(). */
export function YearReviewStory() {
  const year = useOpenYear((s) => s.year);
  useBackHandler(year !== null, () => {
    close();
    return true;
  });
  return (
    <DialogPrimitive.Root open={year !== null} onOpenChange={(open) => !open && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/85" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="anim-sheet fixed inset-0 z-50 overflow-hidden focus:outline-none sm:inset-y-6 sm:left-1/2 sm:right-auto sm:aspect-[9/18] sm:-translate-x-1/2 sm:rounded-3xl"
        >
          <DialogPrimitive.Title className="sr-only">Your {year} in Iron</DialogPrimitive.Title>
          {year !== null && <StoryLoader key={year} year={year} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
