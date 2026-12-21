import { useEffect } from "react";
import { create } from "zustand";
import { Trophy } from "lucide-react";

interface CelebrationState {
  current: { id: number; title: string; detail: string } | null;
  celebrate: (title: string, detail: string) => void;
  dismiss: () => void;
}

let nextId = 1;
export const usePrCelebration = create<CelebrationState>((set) => ({
  current: null,
  celebrate: (title, detail) => set({ current: { id: nextId++, title, detail } }),
  dismiss: () => set({ current: null }),
}));

const SPARKS = [
  { dx: "-64px", dy: "-34px" },
  { dx: "-38px", dy: "-58px" },
  { dx: "0px", dy: "-66px" },
  { dx: "40px", dy: "-56px" },
  { dx: "66px", dy: "-30px" },
  { dx: "-72px", dy: "-4px" },
  { dx: "72px", dy: "-2px" },
];

/** Top-of-screen "new record" banner with an ember spark burst. */
export function PrCelebrationHost() {
  const current = usePrCelebration((s) => s.current);
  const dismiss = usePrCelebration((s) => s.dismiss);

  useEffect(() => {
    if (!current) return;
    const t = setTimeout(dismiss, 3200);
    return () => clearTimeout(t);
  }, [current, dismiss]);

  if (!current) return null;
  return (
    <div
      key={current.id}
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex justify-center px-4 pt-[max(0.75rem,env(safe-area-inset-top))]"
    >
      <div className="animate-slide-down relative flex items-center gap-3 rounded-2xl border border-accent/40 bg-[#1d1a18]/95 py-3 pl-3 pr-5 shadow-2xl shadow-accent/25 backdrop-blur-md">
        <span className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-on-accent">
          <Trophy className="h-6 w-6" />
          {SPARKS.map((p, i) => (
            <span
              key={i}
              className="absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full bg-accent-soft"
              style={
                {
                  "--dx": p.dx,
                  "--dy": p.dy,
                  animation: `spark 900ms ${i * 25}ms ease-out both`,
                } as React.CSSProperties
              }
            />
          ))}
        </span>
        <div className="min-w-0">
          <div className="text-base font-extrabold leading-tight text-white">{current.title}</div>
          <div className="text-sm font-medium text-[#a39a91]">{current.detail}</div>
        </div>
      </div>
    </div>
  );
}
