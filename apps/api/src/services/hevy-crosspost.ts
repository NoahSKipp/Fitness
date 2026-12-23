import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../db/client.js";
import {
  exercises,
  userExerciseNotes,
  userHevySettings,
  workoutExercises,
  workoutPosts,
  workoutSets,
  workouts,
} from "../db/schema.js";
import { decryptSecret, encryptSecret } from "./crypto.js";
import { buildExerciseMatcher } from "./exercise-match.js";

const HEVY_BASE = "https://api.hevyapp.com";
const TEMPLATE_TTL_MS = 10 * 60 * 1000;

type FetchLike = typeof fetch;

export class HevyCrosspostError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface HevyTemplate {
  id: string;
  name: string;
}

const templateCache = new Map<string, { at: number; list: HevyTemplate[] }>();

// ───────────────────────── settings ─────────────────────────

export async function getHevySettings(db: Database, userId: string) {
  const [row] = await db.select().from(userHevySettings).where(eq(userHevySettings.userId, userId)).limit(1);
  let apiKey: string | null = null;
  if (row?.apiKeyEncrypted) {
    try {
      apiKey = decryptSecret(row.apiKeyEncrypted);
    } catch {
      apiKey = null;
    }
  }
  return { enabled: row?.enabled ?? false, apiKey, updatedAt: row?.updatedAt ?? null };
}

export async function saveHevySettings(
  db: Database,
  userId: string,
  patch: { enabled?: boolean; apiKey?: string | null }
) {
  const [existing] = await db.select().from(userHevySettings).where(eq(userHevySettings.userId, userId)).limit(1);
  const apiKeyEncrypted =
    patch.apiKey === undefined
      ? existing?.apiKeyEncrypted ?? null
      : patch.apiKey
        ? encryptSecret(patch.apiKey)
        : null;
  const enabled = patch.enabled ?? existing?.enabled ?? false;
  const values = { enabled: enabled && !!apiKeyEncrypted, apiKeyEncrypted, updatedAt: new Date() };
  await db
    .insert(userHevySettings)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userHevySettings.userId, set: values });
  templateCache.delete(userId);
}

export function maskKey(key: string | null): string | null {
  if (!key) return null;
  return key.length <= 8 ? "••••" : `••••${key.slice(-4)}`;
}

// ───────────────────────── Hevy HTTP ─────────────────────────

async function hevyFetch(
  apiKey: string,
  path: string,
  init: { method?: string; body?: BodyInit; contentType?: string } = {},
  f: FetchLike = fetch
): Promise<Response> {
  let res: Response;
  try {
    res = await f(`${HEVY_BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "api-key": apiKey,
        accept: "application/json",
        ...(init.contentType ? { "content-type": init.contentType } : {}),
      },
      body: init.body,
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new HevyCrosspostError("Could not reach the Hevy API from the server. Check its internet access.");
  }
  if (res.status === 401 || res.status === 403) {
    let detail = "";
    try {
      const j = (await res.clone().json()) as { message?: string; error?: string };
      detail = j.message ?? j.error ?? "";
    } catch {
      // ignore
    }
    throw new HevyCrosspostError(
      detail && res.status === 403
        ? detail
        : "Hevy rejected the API key. The Hevy API needs Hevy PRO; create the key at hevy.com/settings?developer.",
      400
    );
  }
  if (res.status === 429) throw new HevyCrosspostError("Hevy rate limit hit. Try again in a minute.", 429);
  return res;
}

async function hevyError(res: Response, what: string): Promise<HevyCrosspostError> {
  let detail = "";
  try {
    const j = (await res.json()) as { error?: string; message?: string };
    detail = j.message ?? j.error ?? "";
  } catch {
    // ignore
  }
  return new HevyCrosspostError(`Hevy ${what} failed (${res.status})${detail ? `: ${detail}` : ""}.`);
}

/** Reads a response as JSON, or as a bare string (e.g. a plain-text UUID) when it is not JSON. */
export async function readLenient<T extends object>(res: Response): Promise<T | string> {
  const text = (await res.text()).trim();
  if (!text) return {} as T;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === "string") return parsed;
    return (parsed ?? {}) as T;
  } catch {
    return text.replace(/^"|"$/g, "");
  }
}

/** Full connection check: the key, the exercise list, and what the key may do. */
export async function diagnoseHevy(apiKey: string, f: FetchLike = fetch) {
  const account = await testHevyKey(apiKey, f);
  const res = await hevyFetch(apiKey, "/v1/exercise_templates?page=1&pageSize=1", {}, f);
  if (!res.ok) throw await hevyError(res, "exercise list");
  const j = (await res.json()) as { page_count?: number };
  return { name: account.name, exercise_pages: j.page_count ?? null };
}

/** Verifies a key against Hevy and returns the Hevy account name when available. */
export async function testHevyKey(apiKey: string, f: FetchLike = fetch): Promise<{ name: string | null }> {
  const res = await hevyFetch(apiKey, "/v1/user/info", {}, f);
  if (!res.ok) throw await hevyError(res, "connection check");
  try {
    const j = (await res.json()) as { data?: { name?: string }; name?: string };
    return { name: j.data?.name ?? j.name ?? null };
  } catch {
    return { name: null };
  }
}

async function loadTemplates(userId: string, apiKey: string, f: FetchLike): Promise<HevyTemplate[]> {
  const cached = templateCache.get(userId);
  if (cached && Date.now() - cached.at < TEMPLATE_TTL_MS) return cached.list;
  const list: HevyTemplate[] = [];
  let page = 1;
  let pageCount = 1;
  do {
    const res = await hevyFetch(apiKey, `/v1/exercise_templates?page=${page}&pageSize=100`, {}, f);
    if (!res.ok) throw await hevyError(res, "exercise list");
    const j = (await res.json()) as {
      page_count?: number;
      exercise_templates?: Array<{ id: string; title: string }>;
    };
    pageCount = j.page_count ?? 1;
    for (const t of j.exercise_templates ?? []) list.push({ id: String(t.id), name: t.title });
    page++;
  } while (page <= pageCount && page <= 40);
  templateCache.set(userId, { at: Date.now(), list });
  return list;
}

// ───────────────────────── mapping ─────────────────────────

const HEVY_TYPE: Record<string, string> = {
  weight_reps: "weight_reps",
  bodyweight_reps: "bodyweight_reps",
  assisted_bodyweight: "bodyweight_assisted_reps",
  duration: "duration",
  distance_duration: "distance_duration",
};

const HEVY_EQUIPMENT: Record<string, string> = {
  barbell: "barbell",
  dumbbell: "dumbbell",
  kettlebell: "kettlebell",
  machine: "machine",
  cable: "machine",
  bodyweight: "none",
  weighted: "other",
  band: "resistance_band",
  smith_machine: "machine",
  ez_bar: "barbell",
  trap_bar: "barbell",
  plate: "plate",
  cardio_machine: "machine",
  other: "other",
};

const HEVY_MUSCLE: Record<string, string> = {
  abs: "abdominals",
  obliques: "abdominals",
  quads: "quadriceps",
};

const hevyMuscle = (m: string) => HEVY_MUSCLE[m] ?? m;

const VALID_RPE = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
function snapRpe(rpe: number | null): number | null {
  if (rpe === null || rpe === undefined) return null;
  if (rpe < 6) return null;
  return VALID_RPE.reduce((best, v) => (Math.abs(v - rpe) < Math.abs(best - rpe) ? v : best), VALID_RPE[0]);
}

interface OurExercise {
  id: string;
  name: string;
  slug: string | null;
  primaryMuscle: string;
  secondaryMuscles: string[] | null;
  equipment: string;
  trackingType: string;
}

async function resolveTemplateId(
  userId: string,
  apiKey: string,
  ex: OurExercise,
  templates: HevyTemplate[],
  match: (title: string) => HevyTemplate | null,
  f: FetchLike
): Promise<string> {
  const hit = match(ex.name);
  if (hit) return hit.id;

  const res = await hevyFetch(
    apiKey,
    "/v1/exercise_templates",
    {
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({
        exercise: {
          title: ex.name,
          exercise_type: HEVY_TYPE[ex.trackingType] ?? "weight_reps",
          equipment_category: HEVY_EQUIPMENT[ex.equipment] ?? "other",
          muscle_group: hevyMuscle(ex.primaryMuscle),
          other_muscles: (ex.secondaryMuscles ?? []).map(hevyMuscle).filter((m) => m !== hevyMuscle(ex.primaryMuscle)),
        },
      }),
    },
    f
  );
  if (!res.ok) throw await hevyError(res, `creating the custom exercise "${ex.name}"`);
  // Hevy answers with JSON in the spec, but in practice can return the bare id as plain text.
  const j = await readLenient<{ id?: string | number; exercise_template?: { id?: string | number } }>(res);
  const id = typeof j === "string" ? j : j.id ?? j.exercise_template?.id;
  if (id === undefined || id === null) {
    throw new HevyCrosspostError(`Hevy did not return an id for the new exercise "${ex.name}".`);
  }
  templates.push({ id: String(id), name: ex.name });
  templateCache.set(userId, { at: Date.now(), list: templates });
  return String(id);
}

// ───────────────────────── crosspost ─────────────────────────

export interface CrosspostResult {
  status: "synced" | "failed" | "skipped";
  /** Why nothing was sent when status is "skipped". */
  reason?: "disabled" | "no_key" | "not_found" | "no_sets";
  error?: string | null;
  hevy_workout_id?: string | null;
}

function parsePhoto(dataUrl: string | null | undefined): { type: string; data: Buffer } | null {
  if (!dataUrl) return null;
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const data = Buffer.from(m[2], "base64");
  return data.length > 0 && data.length <= 10 * 1024 * 1024 ? { type: m[1], data } : null;
}

/**
 * Sends a finished workout to the user's Hevy account (create, or update when already sent).
 * Never throws: the outcome is stored on the workout and returned so the caller can tell the user.
 */
export async function crosspostWorkoutToHevy(
  db: Database,
  userId: string,
  workoutId: string,
  opts: { force?: boolean } = {},
  f: FetchLike = fetch
): Promise<CrosspostResult> {
  const settings = await getHevySettings(db, userId);
  if (!settings.apiKey) return { status: "skipped", reason: "no_key" };
  if (!settings.enabled && !opts.force) return { status: "skipped", reason: "disabled" };

  const mark = async (patch: Partial<typeof workouts.$inferInsert>) => {
    await db.update(workouts).set(patch).where(eq(workouts.id, workoutId));
  };

  try {
    const [w] = await db
      .select()
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId), eq(workouts.status, "completed")))
      .limit(1);
    if (!w) return { status: "skipped", reason: "not_found" };

    const weRows = await db
      .select({ we: workoutExercises, ex: exercises })
      .from(workoutExercises)
      .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
      .where(eq(workoutExercises.workoutId, w.id))
      .orderBy(asc(workoutExercises.orderIndex));
    if (weRows.length === 0) return { status: "skipped", reason: "no_sets" };
    const setRows = await db
      .select()
      .from(workoutSets)
      .where(inArray(workoutSets.workoutExerciseId, weRows.map((r) => r.we.id)))
      .orderBy(asc(workoutSets.setIndex));
    const [post] = await db.select().from(workoutPosts).where(eq(workoutPosts.workoutId, w.id)).limit(1);

    const templates = await loadTemplates(userId, settings.apiKey, f);
    const match = buildExerciseMatcher(templates);

    const noteRows = await db
      .select({ exerciseId: userExerciseNotes.exerciseId, note: userExerciseNotes.note })
      .from(userExerciseNotes)
      .where(eq(userExerciseNotes.userId, userId));
    const privateNotes = new Map(noteRows.map((r) => [r.exerciseId, r.note]));

    const hevyExercises = [];
    for (const { we, ex } of weRows) {
      const templateId = await resolveTemplateId(userId, settings.apiKey, ex as OurExercise, templates, match, f);
      const sets = setRows
        .filter((s) => s.workoutExerciseId === we.id && s.isCompleted)
        .map((s) => ({
          type: s.setType,
          weight_kg: s.weightKg !== null ? Number(s.weightKg) : null,
          reps: s.reps ?? null,
          distance_meters: s.distanceKm !== null ? Math.round(Number(s.distanceKm) * 1000) : null,
          duration_seconds: s.durationSeconds ?? null,
          custom_metric: null,
          rpe: snapRpe(s.rpe !== null ? Number(s.rpe) : null),
        }));
      if (sets.length === 0) continue;
      hevyExercises.push({
        exercise_template_id: templateId,
        superset_id: we.supersetId ?? null,
        // Hevy deprecated `notes` in favour of `pinned_notes`.
        // The shared note first, then your private note (Hevy keeps pinned notes private to you).
        pinned_notes: [we.notes, privateNotes.get(we.exerciseId)]
          .filter((n): n is string => !!n?.trim())
          .map((n) => ({ content: n.trim().slice(0, 10000) })),
        sets,
      });
    }
    if (hevyExercises.length === 0) return { status: "skipped", reason: "no_sets" };

    const description = [w.description?.trim(), w.gymName ? `📍 ${w.gymName}` : null].filter(Boolean).join("\n\n");
    const body = JSON.stringify({
      workout: {
        title: w.title,
        description: description || null,
        start_time: w.startTime.toISOString(),
        end_time: (w.endTime ?? w.startTime).toISOString(),
        is_private: post?.visibility === "private",
        exercises: hevyExercises,
      },
    });

    const creating = !w.hevyWorkoutId;
    const res = await hevyFetch(
      settings.apiKey,
      creating ? "/v1/workouts" : `/v1/workouts/${encodeURIComponent(w.hevyWorkoutId!)}`,
      { method: creating ? "POST" : "PUT", contentType: "application/json", body },
      f
    );
    if (!res.ok) throw await hevyError(res, creating ? "workout upload" : "workout update");
    const parsed = await readLenient<{ workout?: Array<{ id?: string }> | { id?: string }; id?: string }>(res);
    const j = typeof parsed === "string" ? { id: parsed } : parsed;
    const created = Array.isArray(j.workout) ? j.workout[0] : j.workout;
    const hevyId = w.hevyWorkoutId ?? created?.id ?? j.id ?? null;
    if (!hevyId) throw new HevyCrosspostError("Hevy accepted the workout but returned no id.");

    let warning: string | null = null;
    const photo = creating ? parsePhoto(post?.photoUrl) : null;
    if (photo) {
      try {
        const ires = await hevyFetch(
          settings.apiKey,
          `/v1/workouts/${encodeURIComponent(String(hevyId))}/images`,
          { method: "POST", contentType: photo.type, body: new Uint8Array(photo.data) },
          f
        );
        if (!ires.ok) warning = `Workout sent, but the photo upload failed (${ires.status}).`;
      } catch (err) {
        warning = `Workout sent, but the photo upload failed: ${err instanceof Error ? err.message : "unknown error"}`;
      }
    }

    await mark({
      hevyWorkoutId: String(hevyId),
      hevySyncStatus: "synced",
      hevySyncError: warning,
      hevySyncedAt: new Date(),
    });
    return { status: "synced", error: warning, hevy_workout_id: String(hevyId) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error while sending to Hevy.";
    console.error(`[hevy-crosspost] workout ${workoutId} failed: ${message}`);
    await mark({ hevySyncStatus: "failed", hevySyncError: message }).catch(() => undefined);
    return { status: "failed", error: message };
  }
}
