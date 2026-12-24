import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DndContext,
  MouseSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DraggableSyntheticListeners,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { haptic } from "../../lib/haptics";
import { cn } from "../ui/primitives";

const isTextField = (t: EventTarget) => t instanceof Element && t.closest("input, textarea, select") !== null;

/** Listeners that pick a card up when it is held anywhere except in a text field. */
export function holdListeners(listeners: DraggableSyntheticListeners) {
  return {
    onMouseDown: (e: React.MouseEvent) => {
      if (!isTextField(e.target)) listeners?.onMouseDown?.(e);
    },
    onTouchStart: (e: React.TouchEvent) => {
      if (!isTextField(e.target)) listeners?.onTouchStart?.(e);
    },
  };
}

export const HOLD_CLASS = "select-none [-webkit-touch-callout:none]";
export const LIFTED_CLASS = "relative z-30 rounded-2xl opacity-95 shadow-2xl shadow-black/50 ring-2 ring-ink/50";

/** The card under (or nearest to) the finger. Card centres would not work: heights differ far too much. */
const nearestToPointer: CollisionDetection = (args) => {
  const p = args.pointerCoordinates;
  if (!p) return closestCenter(args);
  let best: { id: string | number; distance: number } | null = null;
  for (const c of args.droppableContainers) {
    const r = args.droppableRects.get(c.id);
    if (!r) continue;
    const distance = Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
    if (!best || distance < best.distance) best = { id: c.id, distance };
  }
  return best ? [{ id: best.id }] : [];
};

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/**
 * Keeps a lifted card inside the grid, so it cannot stretch the page and scroll it forever.
 * With one column it only moves up and down.
 */
const insideGrid =
  (wide: boolean): Modifier =>
  ({ transform, draggingNodeRect: card, containerNodeRect: grid }) => {
    if (!card || !grid) return wide ? transform : { ...transform, x: 0 };
    return {
      ...transform,
      x: wide ? clamp(transform.x, grid.left - card.left, grid.right - card.right) : 0,
      y: clamp(transform.y, grid.top - card.top, grid.bottom - card.bottom),
    };
  };

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatches(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return matches;
}

const setDraggingFlag = (on: boolean) => {
  if (on) document.documentElement.dataset.dragging = "1";
  else delete document.documentElement.dataset.dragging;
};

/** Grid whose cards can be held and dragged into a new order. */
export function HoldToSort({
  ids,
  onMove,
  twoColumnsFrom,
  className,
  children,
}: {
  ids: string[];
  onMove: (fromIndex: number, toIndex: number) => void;
  /** Width in px from which the grid has two columns. */
  twoColumnsFrom: number;
  className?: string;
  children: ReactNode;
}) {
  const wide = useMedia(`(min-width: ${twoColumnsFrom}px)`);
  const [dragging, setDragging] = useState(false);
  const modifiers = useMemo(() => [insideGrid(wide)], [wide]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(MouseSensor, { activationConstraint: { delay: 400, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 400, tolerance: 8 } })
  );
  useEffect(() => {
    setDraggingFlag(dragging);
    return () => setDraggingFlag(false);
  }, [dragging]);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={nearestToPointer}
      modifiers={modifiers}
      onDragStart={() => {
        setDragging(true);
        haptic("tap");
      }}
      onDragCancel={() => setDragging(false)}
      onDragEnd={({ active, over }) => {
        setDragging(false);
        const from = ids.indexOf(String(active.id));
        const to = over ? ids.indexOf(String(over.id)) : -1;
        if (from >= 0 && to >= 0 && from !== to) onMove(from, to);
      }}
    >
      <SortableContext items={ids} strategy={wide ? rectSortingStrategy : verticalListSortingStrategy}>
        <div className={className}>{children}</div>
      </SortableContext>
    </DndContext>
  );
}

export function HoldToSortItem({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      data-widget={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...holdListeners(listeners)}
      className={cn(className, HOLD_CLASS, isDragging && LIFTED_CLASS)}
    >
      {children}
    </div>
  );
}
