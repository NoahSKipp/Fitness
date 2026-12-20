import { useEffect, useRef } from "react";

type BackHandler = () => boolean | void;

interface StackEntry {
  id: number;
  handler: BackHandler;
}

const stack: StackEntry[] = [];
let nextId = 1;

declare global {
  interface Window {
    __handleAnvilBack?: () => boolean;
  }
}

function handleBack(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    const result = entry.handler();
    if (result !== false) {
      return true;
    }
  }
  return false;
}

if (typeof window !== "undefined") {
  window.__handleAnvilBack = handleBack;
}

export function triggerAnvilBack(): boolean {
  return handleBack();
}

export function useBackHandler(active: boolean, handler: BackHandler) {
  const handlerRef = useRef<BackHandler>(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const entry: StackEntry = {
      id: nextId++,
      handler: () => handlerRef.current(),
    };
    stack.push(entry);
    return () => {
      const idx = stack.findIndex((item) => item.id === entry.id);
      if (idx !== -1) {
        stack.splice(idx, 1);
      }
    };
  }, [active]);
}
