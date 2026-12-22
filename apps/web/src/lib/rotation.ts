import type { RoutineRotation } from "./types";

/**
 * Routine rotation state, derived (never stored) from the saved cycle, an anchor and the dates the
 * user actually trained. This keeps every device consistent and makes "moves on once today's
 * workout is logged" automatic.
 *
 * Walk from the anchor day to today with a cursor into `slots`:
 *  - workout slot: stays put until a workout is logged on a day, then the cursor moves on (a missed
 *    day does not skip the workout);
 *  - rest slot: moves on when the day ends;
 *  - weekly reset: on the chosen weekday the cursor returns to the first slot;
 *  - idle reset: after N days with a workout slot still waiting, the cursor returns to the first slot.
 */
export interface RotationState {
  /** The slot that applies today (null routine = rest day). After a workout today, this is the next slot. */
  currentIndex: number;
  currentRoutineId: string | null;
  isRest: boolean;
  doneToday: boolean;
  /** The slot after the current one, for "next up" when today is a rest day or already done. */
  nextIndex: number;
  nextRoutineId: string | null;
  nextIsRest: boolean;
  /** True when the cycle was just reset to the first slot by the reset rule. */
  resetToday: boolean;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 0 = Monday ... 6 = Sunday */
function weekdayMon0(iso: string): number {
  return (new Date(`${iso}T12:00:00`).getDay() + 6) % 7;
}

export function resolveRotation(rot: RoutineRotation, trainedDates: Set<string>, today: string): RotationState | null {
  const n = rot.slots.length;
  if (n === 0) return null;
  let idx = Math.min(Math.max(0, rot.anchor_index), n - 1);
  let idle = 0;
  let resetToday = false;
  let doneToday = false;

  if (rot.anchor_date > today) {
    // anchor in the future (clock change): show the anchor slot untouched
    const slot = rot.slots[idx];
    return build(idx, slot.routine_id, false, false, n, rot);
  }

  for (let day = rot.anchor_date; day <= today; day = addDays(day, 1)) {
    const isToday = day === today;
    resetToday = false;
    if (rot.reset.enabled && rot.reset.type === "weekly" && day !== rot.anchor_date && weekdayMon0(day) === rot.reset.weekday && idx !== 0) {
      idx = 0;
      idle = 0;
      resetToday = isToday;
    }
    const slot = rot.slots[idx];
    if (slot.routine_id === null) {
      idle = 0;
      if (!isToday) idx = (idx + 1) % n;
      continue;
    }
    if (trainedDates.has(day)) {
      idx = (idx + 1) % n;
      idle = 0;
      if (isToday) doneToday = true;
    } else {
      idle += 1;
      if (rot.reset.enabled && rot.reset.type === "idle" && idle > rot.reset.idle_days && idx !== 0) {
        idx = 0;
        idle = 0;
        resetToday = isToday;
      }
    }
  }
  return build(idx, rot.slots[idx].routine_id, doneToday, resetToday, n, rot);
}

function build(idx: number, routineId: string | null, doneToday: boolean, resetToday: boolean, n: number, rot: RoutineRotation): RotationState {
  const nextIndex = (idx + 1) % n;
  return {
    currentIndex: idx,
    currentRoutineId: routineId,
    isRest: routineId === null,
    doneToday,
    nextIndex,
    nextRoutineId: rot.slots[nextIndex].routine_id,
    nextIsRest: rot.slots[nextIndex].routine_id === null,
    resetToday,
  };
}

export function defaultRotation(routineIds: string[], today: string): RoutineRotation {
  return {
    slots: routineIds.map((id) => ({ routine_id: id })),
    anchor_date: today,
    anchor_index: 0,
    reset: { enabled: false, type: "weekly", weekday: 0, idle_days: 7 },
  };
}

/**
 * Anchors are "the cursor before that day's workout is counted". If today's workout is already
 * logged, anchoring on today would count it a second time, so the new anchor starts tomorrow.
 */
function anchorDay(state: RotationState, today: string): string {
  return state.doneToday ? addDays(today, 1) : today;
}

/** Skips today's slot (a workout or a rest day) and moves to the one after it. */
export function skipSlot(rot: RoutineRotation, state: RotationState, today: string): RoutineRotation {
  const n = rot.slots.length;
  return { ...rot, anchor_date: anchorDay(state, today), anchor_index: state.nextIndex % n };
}

/** Makes `index` the current slot. */
export function startAtSlot(rot: RoutineRotation, state: RotationState, index: number, today: string): RoutineRotation {
  return { ...rot, anchor_date: anchorDay(state, today), anchor_index: index };
}
