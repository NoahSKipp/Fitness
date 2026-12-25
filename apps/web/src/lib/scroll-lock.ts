import { useEffect } from "react";

let locks = 0;
let restore: (() => void) | null = null;

/** Keeps the page behind a hand-built sheet still while it is open. `Modal` does this by itself. */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    if (locks++ === 0) {
      const { style } = document.body;
      const { overflow, paddingRight } = style;
      // Desktop: fill the scrollbar's space, so the page does not jump sideways.
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      style.overflow = "hidden";
      if (scrollbar > 0) style.paddingRight = `${scrollbar}px`;
      restore = () => Object.assign(style, { overflow, paddingRight });
    }
    return () => {
      if (--locks === 0) restore?.();
    };
  }, [active]);
}
