import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { haptic } from "../../lib/haptics";

/**
 * Swipe a row left to delete it. Shows a trash icon on a red backing while dragging;
 * past the threshold the row flies off and the gap closes.
 */
export function SwipeToDelete({
  children,
  onDelete,
  disabled = false,
}: {
  children: React.ReactNode;
  onDelete: () => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const [dx, setDx] = useState(0);
  const [phase, setPhase] = useState<"idle" | "out" | "collapse">("idle");
  const [height, setHeight] = useState<number | null>(null);

  const reset = () => {
    start.current = null;
    dragging.current = false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || phase !== "idle") return;
    start.current = { x: e.clientX, y: e.clientY };
    dragging.current = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const ddx = e.clientX - s.x;
    const ddy = e.clientY - s.y;
    if (!dragging.current) {
      if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) {
        reset();
        return;
      }
      if (ddx < -10 && Math.abs(ddx) > Math.abs(ddy) * 1.5) {
        dragging.current = true;
        try {
          ref.current?.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }
    setDx(Math.min(0, ddx));
  };

  const finish = () => {
    if (!dragging.current) {
      reset();
      return;
    }
    const width = ref.current?.offsetWidth ?? 320;
    const h = ref.current?.offsetHeight ?? 0;
    reset();
    if (dx < -width * 0.35) {
      haptic("tap");
      setPhase("out");
      setDx(-width - 24);
      window.setTimeout(() => {
        setHeight(h);
        requestAnimationFrame(() => {
          setPhase("collapse");
          setHeight(0);
        });
        window.setTimeout(onDelete, 220);
      }, 180);
    } else {
      setDx(0);
    }
  };

  const reveal = Math.min(1, Math.abs(dx) / 90);

  return (
    <div
      ref={ref}
      className="relative"
      style={{
        height: height === null ? undefined : height,
        opacity: phase === "collapse" ? 0 : 1,
        marginTop: phase === "collapse" ? -3 : undefined,
        overflow: phase === "collapse" ? "hidden" : undefined,
        transition: phase === "collapse" ? "height 220ms ease, opacity 200ms ease, margin 220ms ease" : undefined,
        touchAction: "pan-y",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <div
        aria-hidden
        className="absolute inset-0 rounded-xl bg-danger flex items-center justify-end pr-5"
        style={{ opacity: dx < 0 ? 0.35 + reveal * 0.65 : 0 }}
      >
        <Trash2
          className="text-ink"
          style={{ width: 22, height: 22, transform: `scale(${0.7 + reveal * 0.5})`, opacity: reveal }}
        />
      </div>
      <div
        className="relative rounded-xl"
        style={{
          transform: `translateX(${dx}px)`,
          transition: dragging.current ? "none" : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
          background: dx < 0 ? "var(--color-surface)" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
