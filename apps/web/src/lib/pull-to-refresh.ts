import { useEffect, useRef, useState } from "react";

const THRESHOLD = 72;
const MAX_PULL = 110;

/**
 * Pull-down-to-refresh for the window scroll. Only arms when the page is scrolled to the top,
 * the gesture starts outside any horizontally/vertically scrollable inner element, and no
 * dialog is open. Returns the current pull distance and whether a refresh is running.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown>, enabled = true) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  const state = useRef({ startY: 0, startX: 0, armed: false, pulling: false, busy: false });

  useEffect(() => {
    if (!enabled) return;
    const s = state.current;

    const insideScroller = (el: EventTarget | null): boolean => {
      let n = el as HTMLElement | null;
      while (n && n !== document.body) {
        const cs = getComputedStyle(n);
        const scrollY = /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight;
        const scrollX = /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth;
        if ((scrollY && n.scrollTop > 0) || scrollX) return true;
        n = n.parentElement;
      }
      return false;
    };

    const onStart = (e: TouchEvent) => {
      if (s.busy || e.touches.length !== 1) return;
      if (window.scrollY > 0 || document.querySelector('[role="dialog"]')) return;
      if (insideScroller(e.target)) return;
      s.startY = e.touches[0].clientY;
      s.startX = e.touches[0].clientX;
      s.armed = true;
      s.pulling = false;
    };
    const onMove = (e: TouchEvent) => {
      if (!s.armed) return;
      // A card is being carried around: this finger is not pulling to refresh
      if (document.documentElement.dataset.dragging) {
        s.armed = false;
        s.pulling = false;
        setPull(0);
        return;
      }
      const dy = e.touches[0].clientY - s.startY;
      const dx = e.touches[0].clientX - s.startX;
      if (!s.pulling) {
        if (dy < 0 || Math.abs(dx) > Math.abs(dy)) {
          if (dy < -6 || Math.abs(dx) > 12) s.armed = false;
          return;
        }
        if (dy < 10 || window.scrollY > 0) return;
        s.pulling = true;
      }
      setPull(Math.min(MAX_PULL, dy * 0.5));
    };
    const onEnd = async () => {
      const wasPulling = s.pulling;
      s.armed = false;
      s.pulling = false;
      if (!wasPulling) return;
      setPull((p) => {
        if (p >= THRESHOLD * 0.5 && !s.busy) {
          s.busy = true;
          setRefreshing(true);
          const started = Date.now();
          Promise.resolve(cb.current())
            .catch(() => {})
            .then(() => new Promise((r) => setTimeout(r, Math.max(0, 700 - (Date.now() - started)))))
            .finally(() => {
              s.busy = false;
              setRefreshing(false);
              setPull(0);
            });
          return THRESHOLD * 0.6;
        }
        return 0;
      });
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);

  return { pull, refreshing, threshold: THRESHOLD };
}
