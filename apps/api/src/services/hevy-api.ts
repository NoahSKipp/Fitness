import { stringify } from "csv-stringify/sync";
import { HEVY_CSV_HEADERS } from "./hevy-csv.js";

const HEVY_BASE = "https://api.hevyapp.com";

interface HevyApiSet {
  type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  rpe?: number | null;
}
interface HevyApiExercise {
  title: string;
  notes?: string | null;
  superset_id?: number | null;
  sets: HevyApiSet[];
}
export interface HevyApiWorkout {
  title: string;
  description?: string | null;
  start_time: string;
  end_time?: string;
  exercises: HevyApiExercise[];
}

export class HevyApiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

type FetchLike = typeof fetch;

async function getPage(apiKey: string, page: number, f: FetchLike) {
  let res: Response;
  try {
    res = await f(`${HEVY_BASE}/v1/workouts?page=${page}&pageSize=10`, {
      headers: { "api-key": apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HevyApiError("Could not reach the Hevy API from the server. Check its internet access.", 502);
  }
  if (res.status === 401 || res.status === 403) {
    throw new HevyApiError("Hevy rejected the API key. Hevy PRO is required; create the key at hevy.com/settings?developer.", 400);
  }
  if (res.status === 429) throw new HevyApiError("Hevy rate limit hit. Try again in a minute.", 429);
  if (!res.ok) throw new HevyApiError(`Hevy API error (${res.status}).`, 502);
  return (await res.json()) as { page_count?: number; workouts?: HevyApiWorkout[] };
}

/** Download the complete workout history from the Hevy public API. */
export async function fetchHevyWorkouts(apiKey: string, f: FetchLike = fetch): Promise<HevyApiWorkout[]> {
  const first = await getPage(apiKey, 1, f);
  const all = [...(first.workouts ?? [])];
  const pages = first.page_count ?? 1;
  for (let start = 2; start <= pages; start += 4) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(4, pages - start + 1) }, (_, i) => getPage(apiKey, start + i, f))
    );
    for (const b of batch) all.push(...(b.workouts ?? []));
  }
  return all;
}

/** Convert API workouts into Hevy's 14-column CSV so the normal importer can be reused. */
export function hevyWorkoutsToCsv(workouts: HevyApiWorkout[]): string {
  const rows: Array<Record<string, string | number>> = [];
  for (const w of workouts) {
    for (const ex of w.exercises ?? []) {
      ex.sets.forEach((s, i) => {
        rows.push({
          title: w.title ?? "Workout",
          start_time: w.start_time,
          end_time: w.end_time ?? w.start_time,
          description: w.description ?? "",
          exercise_title: ex.title,
          superset_id: ex.superset_id ?? "",
          exercise_notes: ex.notes ?? "",
          set_index: i,
          set_type: s.type ?? "normal",
          weight_kg: s.weight_kg ?? "",
          reps: s.reps ?? "",
          distance_km: s.distance_meters != null ? s.distance_meters / 1000 : "",
          duration_seconds: s.duration_seconds ?? "",
          rpe: s.rpe ?? "",
        });
      });
    }
  }
  return stringify(rows, { header: true, columns: [...HEVY_CSV_HEADERS], quoted: true });
}
