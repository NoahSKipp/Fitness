/** Which set is up next in a running workout. Phone and watch both use this, so they always agree. */

interface SetLike {
  is_completed: boolean;
  completed_at?: string | null;
}
interface ExerciseLike {
  superset_id?: number | null;
  sets: SetLike[];
}

/**
 * Follows the exercise you last logged: supersets alternate, otherwise you stay until its sets are
 * done and then move down the list. Returns null once everything is completed.
 */
export function findCurrentSet(exercises: ExerciseLike[]): { exerciseIndex: number; setIndex: number } | null {
  const openAt = (i: number) => exercises[i].sets.findIndex((s) => !s.is_completed);
  const at = (i: number) => ({ exerciseIndex: i, setIndex: openAt(i) });

  let last = -1;
  let lastTime = -Infinity;
  exercises.forEach((ex, i) =>
    ex.sets.forEach((s) => {
      const t = s.is_completed && s.completed_at ? Date.parse(s.completed_at) : NaN;
      if (t >= lastTime) {
        lastTime = t;
        last = i;
      }
    })
  );

  // Every exercise, starting after the last one and wrapping back to it at the end.
  const order = exercises.map((_, k) => (last + 1 + k) % exercises.length);
  const group = last >= 0 ? exercises[last].superset_id ?? null : null;
  if (group !== null) {
    const partner = order.find((i) => exercises[i].superset_id === group && openAt(i) >= 0);
    if (partner !== undefined) return at(partner);
  }
  if (last >= 0 && openAt(last) >= 0) return at(last);
  const next = order.find((i) => openAt(i) >= 0);
  return next === undefined ? null : at(next);
}
