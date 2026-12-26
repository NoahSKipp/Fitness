import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { todayIsoDate } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import { workoutStartDay } from "../../lib/local-day";
import { resolveRotation, type RotationState } from "../../lib/rotation";
import type { Routine, RoutineRotation, Workout } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";

export function useRotation() {
  const rotation = useAuthStore((s) => s.user?.routine_rotation ?? null) as RoutineRotation | null;
  const today = todayIsoDate();

  const { data: routinesData } = useQuery({
    queryKey: ["routines", false],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
    staleTime: 60_000,
  });
  const { data: workoutsData } = useQuery({
    queryKey: ["workouts", "rotation"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=60"),
    enabled: rotation !== null,
    staleTime: 30_000,
  });

  const routines = routinesData?.routines ?? [];
  const state: RotationState | null = useMemo(() => {
    if (!rotation) return null;
    const trained = new Set(
      (workoutsData?.workouts ?? []).filter((w) => w.status === "completed").map((w) => workoutStartDay(w))
    );
    return resolveRotation(rotation, trained, today);
  }, [rotation, workoutsData, today]);

  return { rotation, state, routines, today, routineById: new Map(routines.map((r) => [r.id, r])) };
}
