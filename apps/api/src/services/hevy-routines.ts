import { buildExerciseMatcher } from "./exercise-match.js";
import { and, eq, isNull, or } from "drizzle-orm";
import { lbToKg, type SetType } from "@anvil/shared";
import type { Database } from "../db/client.js";
import {
  exercises,
  routineExercises,
  routineFolders,
  routineSets,
  routines,
} from "../db/schema.js";
import {
  inferEquipmentFromTitle,
  inferPrimaryMuscle,
  inferTrackingTypeFromSets,
  makeExerciseSlug,
  normalizeSetType,
  parseHevyCsv,
  type ParsedHevySet,
} from "./hevy-csv.js";

type HevyFetchFn = (url: string, init?: RequestInit) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
}>;

let customHevyFetch: HevyFetchFn | null = null;

export function setHevyFetchForTests(fn: HevyFetchFn | null) {
  customHevyFetch = fn;
}

async function hevyFetch(url: string, init?: RequestInit) {
  if (customHevyFetch) return customHevyFetch(url, init);
  return fetch(url, init);
}

export interface HevyRoutineImportSummary {
  source: "hevy_api" | "hevy_csv" | "hevy_text";
  routines_imported: number;
  routines_skipped_duplicate: number;
  folders_created: number;
  exercises_created: number;
  imported_routines: Array<{
    id: string;
    name: string;
    folder_id: string | null;
    exercises_count: number;
    sets_count: number;
  }>;
}

export interface NormalizedRoutineSet {
  setIndex: number;
  setType: SetType;
  targetWeightKg: number | null;
  targetReps: number | null;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetDistanceKm: number | null;
  targetDurationSeconds: number | null;
  targetRpe: number | null;
}

export interface NormalizedRoutineExercise {
  title: string;
  supersetId: number | null;
  restSeconds: number | null;
  notes: string | null;
  sets: NormalizedRoutineSet[];
}

export interface NormalizedRoutineDraft {
  name: string;
  notes: string | null;
  folderName: string | null;
  exercises: NormalizedRoutineExercise[];
}

async function ensureFolder(
  db: Database,
  userId: string,
  folderName: string | null,
  folderCache: Map<string, string>
): Promise<{ id: string | null; created: boolean }> {
  if (!folderName || !folderName.trim()) return { id: null, created: false };
  const clean = folderName.trim().slice(0, 100);
  const key = clean.toLowerCase();
  const cached = folderCache.get(key);
  if (cached) return { id: cached, created: false };

  const [existing] = await db
    .select({ id: routineFolders.id })
    .from(routineFolders)
    .where(and(eq(routineFolders.userId, userId), eq(routineFolders.name, clean)))
    .limit(1);
  if (existing) {
    folderCache.set(key, existing.id);
    return { id: existing.id, created: false };
  }

  const [created] = await db
    .insert(routineFolders)
    .values({ userId, name: clean, sortOrder: 0 })
    .returning({ id: routineFolders.id });
  folderCache.set(key, created.id);
  return { id: created.id, created: true };
}

async function ensureExercise(
  db: Database,
  userId: string,
  draftEx: NormalizedRoutineExercise,
  exerciseCache: Map<string, string>
): Promise<{ id: string; created: boolean }> {
  const cleanTitle = draftEx.title.trim();
  const key = cleanTitle.toLowerCase();
  const cached = exerciseCache.get(key);
  if (cached) return { id: cached, created: false };

  const asHevySets: ParsedHevySet[] = draftEx.sets.map((s) => ({
    setIndex: s.setIndex,
    setType: s.setType,
    weightKg: s.targetWeightKg,
    reps: s.targetReps ?? s.targetRepsMin,
    distanceKm: s.targetDistanceKm,
    durationSeconds: s.targetDurationSeconds,
    rpe: s.targetRpe,
  }));
  const trackingType = inferTrackingTypeFromSets(asHevySets);
  const equipment = inferEquipmentFromTitle(cleanTitle, trackingType);
  const primaryMuscle = inferPrimaryMuscle(cleanTitle, trackingType);

  const [created] = await db
    .insert(exercises)
    .values({
      userId,
      slug: makeExerciseSlug(cleanTitle),
      name: cleanTitle.slice(0, 180),
      primaryMuscle,
      secondaryMuscles: [],
      equipment,
      trackingType,
      instructions: null,
      isCustom: true,
    })
    .returning({ id: exercises.id });

  exerciseCache.set(key, created.id);
  return { id: created.id, created: true };
}

async function saveNormalizedRoutines(
  db: Database,
  userId: string,
  drafts: NormalizedRoutineDraft[],
  source: HevyRoutineImportSummary["source"]
): Promise<HevyRoutineImportSummary> {
  const existingExercises = await db
    .select({ id: exercises.id, name: exercises.name })
    .from(exercises)
    .where(or(isNull(exercises.userId), eq(exercises.userId, userId)));
  const exerciseCache = new Map(existingExercises.map((e) => [e.name.trim().toLowerCase(), e.id]));
  const matcher = buildExerciseMatcher(existingExercises);
  for (const d of drafts) {
    for (const ex of d.exercises) {
      const key = ex.title.trim().toLowerCase();
      if (exerciseCache.has(key)) continue;
      const hit = matcher(ex.title);
      if (hit) exerciseCache.set(key, hit.id);
    }
  }

  const existingFolders = await db
    .select({ id: routineFolders.id, name: routineFolders.name })
    .from(routineFolders)
    .where(eq(routineFolders.userId, userId));
  const folderCache = new Map(existingFolders.map((f) => [f.name.trim().toLowerCase(), f.id]));

  const existingRoutines = await db
    .select({ id: routines.id, name: routines.name, folderId: routines.folderId })
    .from(routines)
    .where(eq(routines.userId, userId));
  const routineKeySet = new Set(
    existingRoutines.map((r) => `${r.folderId ?? "__root__"}::${r.name.trim().toLowerCase()}`)
  );

  let routinesImported = 0;
  let skippedDup = 0;
  let foldersCreated = 0;
  let exercisesCreated = 0;
  const imported: HevyRoutineImportSummary["imported_routines"] = [];

  for (const draft of drafts) {
    if (!draft.name.trim() || draft.exercises.length === 0) continue;
    const folderRes = await ensureFolder(db, userId, draft.folderName, folderCache);
    if (folderRes.created) foldersCreated++;

    const dedupKey = `${folderRes.id ?? "__root__"}::${draft.name.trim().toLowerCase()}`;
    if (routineKeySet.has(dedupKey)) {
      skippedDup++;
      continue;
    }

    const exIdList: string[] = [];
    for (const ex of draft.exercises) {
      const resolved = await ensureExercise(db, userId, ex, exerciseCache);
      if (resolved.created) exercisesCreated++;
      exIdList.push(resolved.id);
    }

    const [createdRoutine] = await db.transaction(async (tx) => {
      const [r] = await tx
        .insert(routines)
        .values({
          userId,
          folderId: folderRes.id,
          name: draft.name.trim().slice(0, 120),
          notes: draft.notes?.trim() || null,
          sortOrder: routinesImported,
        })
        .returning();

      let totalSets = 0;
      for (let i = 0; i < draft.exercises.length; i++) {
        const ex = draft.exercises[i];
        const [re] = await tx
          .insert(routineExercises)
          .values({
            routineId: r.id,
            exerciseId: exIdList[i],
            orderIndex: i,
            supersetId: ex.supersetId,
            restSeconds: ex.restSeconds ?? 90,
            notes: ex.notes?.trim() || null,
          })
          .returning();

        const setsToInsert = ex.sets.length > 0
          ? ex.sets
          : [
              {
                setIndex: 0,
                setType: "normal" as SetType,
                targetWeightKg: null,
                targetReps: 10,
                targetRepsMin: null,
                targetRepsMax: null,
                targetDistanceKm: null,
                targetDurationSeconds: null,
                targetRpe: null,
              },
            ];

        await tx.insert(routineSets).values(
          setsToInsert.map((s, j) => ({
            routineExerciseId: re.id,
            setIndex: j,
            setType: s.setType,
            targetWeightKg: s.targetWeightKg,
            targetReps: s.targetReps,
            targetRepsMin: s.targetRepsMin,
            targetRepsMax: s.targetRepsMax,
            targetDistanceKm: s.targetDistanceKm,
            targetDurationSeconds: s.targetDurationSeconds,
            targetRpe: s.targetRpe,
          }))
        );
        totalSets += setsToInsert.length;
      }
      return [{ r, totalSets }];
    });

    routineKeySet.add(dedupKey);
    routinesImported++;
    imported.push({
      id: createdRoutine.r.id,
      name: createdRoutine.r.name,
      folder_id: createdRoutine.r.folderId,
      exercises_count: draft.exercises.length,
      sets_count: createdRoutine.totalSets,
    });
  }

  return {
    source,
    routines_imported: routinesImported,
    routines_skipped_duplicate: skippedDup,
    folders_created: foldersCreated,
    exercises_created: exercisesCreated,
    imported_routines: imported,
  };
}

interface HevyApiSet {
  index?: number;
  type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  rep_range?: { start?: number | null; end?: number | null } | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  rpe?: number | null;
}

interface HevyApiExercise {
  index?: number;
  title?: string;
  notes?: string | null;
  superset_id?: number | null;
  rest_seconds?: number | null;
  sets?: HevyApiSet[];
}

interface HevyApiRoutine {
  id?: string;
  title?: string;
  notes?: string | null;
  folder_id?: number | string | null;
  exercises?: HevyApiExercise[];
}

function mapHevyApiRoutine(
  raw: HevyApiRoutine,
  folderTitleById?: Map<string, string>,
  fallbackFolderName?: string | null
): NormalizedRoutineDraft | null {
  const name = String(raw.title ?? "").trim();
  const rawEx = Array.isArray(raw.exercises) ? raw.exercises : [];
  if (!name || rawEx.length === 0) return null;

  const folderName =
    raw.folder_id !== null && raw.folder_id !== undefined && folderTitleById
      ? folderTitleById.get(String(raw.folder_id)) ?? fallbackFolderName ?? null
      : fallbackFolderName ?? null;

  const sortedEx = rawEx.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const exDrafts: NormalizedRoutineExercise[] = [];

  for (const ex of sortedEx) {
    const title = String(ex.title ?? "").trim();
    if (!title) continue;
    const rawSets = Array.isArray(ex.sets) ? ex.sets.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : [];
    const sets: NormalizedRoutineSet[] = rawSets.map((s, idx) => {
      const repMin = typeof s.rep_range?.start === "number" ? s.rep_range.start : null;
      const repMax = typeof s.rep_range?.end === "number" ? s.rep_range.end : null;
      const reps = typeof s.reps === "number" ? s.reps : repMin;
      const distKm =
        typeof s.distance_meters === "number" && s.distance_meters > 0
          ? Math.round((s.distance_meters / 1000) * 1000) / 1000
          : null;
      return {
        setIndex: idx,
        setType: normalizeSetType(s.type),
        targetWeightKg: typeof s.weight_kg === "number" ? s.weight_kg : null,
        targetReps: reps,
        targetRepsMin: repMin,
        targetRepsMax: repMax,
        targetDistanceKm: distKm,
        targetDurationSeconds: typeof s.duration_seconds === "number" && s.duration_seconds > 0 ? Math.round(s.duration_seconds) : null,
        targetRpe: typeof s.rpe === "number" ? s.rpe : null,
      };
    });

    exDrafts.push({
      title,
      supersetId: typeof ex.superset_id === "number" ? ex.superset_id : null,
      restSeconds: typeof ex.rest_seconds === "number" && ex.rest_seconds >= 0 ? Math.round(ex.rest_seconds) : 90,
      notes: ex.notes ? String(ex.notes).trim() : null,
      sets,
    });
  }

  if (exDrafts.length === 0) return null;
  return {
    name,
    notes: raw.notes ? String(raw.notes).trim() : null,
    folderName,
    exercises: exDrafts,
  };
}

export async function importHevyRoutinesFromApi(
  db: Database,
  userId: string,
  apiKey: string
): Promise<HevyRoutineImportSummary> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    const err = new Error("Hevy API key is required.") as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const headers = { "api-key": cleanKey, Accept: "application/json" };
  const folderMap = new Map<string, string>();

  // Fetch folders (paginated)
  for (let page = 1; page <= 20; page++) {
    const res = await hevyFetch(
      `https://api.hevyapp.com/v1/routine_folders?page=${page}&pageSize=10`,
      { headers }
    );
    if (res.status === 401 || res.status === 403) {
      const err = new Error("Invalid Hevy API key. Verify it in Hevy Settings → Developer.") as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }
    if (!res.ok) break;
    const data = (await res.json()) as {
      page_count?: number;
      routine_folders?: Array<{ id?: number | string; title?: string }>;
    };
    const list = data.routine_folders ?? [];
    for (const f of list) {
      if (f.id !== undefined && f.title) {
        folderMap.set(String(f.id), f.title.trim());
      }
    }
    if (page >= (data.page_count ?? 1) || list.length === 0) break;
  }

  // Fetch routines (paginated)
  const drafts: NormalizedRoutineDraft[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await hevyFetch(
      `https://api.hevyapp.com/v1/routines?page=${page}&pageSize=10`,
      { headers }
    );
    if (res.status === 401 || res.status === 403) {
      const err = new Error("Invalid Hevy API key. Verify it in Hevy Settings → Developer.") as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`Hevy API returned HTTP ${res.status}.`) as Error & { statusCode?: number };
      err.statusCode = 502;
      throw err;
    }
    const data = (await res.json()) as {
      page_count?: number;
      routines?: HevyApiRoutine[];
    };
    const list = data.routines ?? [];
    for (const r of list) {
      const mapped = mapHevyApiRoutine(r, folderMap, "Imported from Hevy");
      if (mapped) drafts.push(mapped);
    }
    if (page >= (data.page_count ?? 1) || list.length === 0) break;
  }

  return saveNormalizedRoutines(db, userId, drafts, "hevy_api");
}

function parseSetLine(line: string, setIndex: number): NormalizedRoutineSet | null {
  const cleaned = line
    .replace(/^[-•*]\s*/, "")
    .replace(/^set\s*\d+\s*[:\-]?\s*/i, "")
    .trim();
  if (!cleaned) return null;

  let setType: SetType = "normal";
  let rest = cleaned;
  const typeMatch = rest.match(/^(warmup|warm\s*up|w|failure|f|dropset|drop\s*set|drop|d)\s*[:\-]?\s*/i);
  if (typeMatch) {
    setType = normalizeSetType(typeMatch[1]);
    rest = rest.slice(typeMatch[0].length).trim();
  }

  // e.g. "3 x 10" or "80 kg x 8" or "185 lbs × 5" or "BW x 12"
  const weightReps = rest.match(
    /^([\d.,]+)\s*(kg|kgs|lb|lbs)?\s*[×xX]\s*(\d+)\s*(?:reps?)?(?:\s*(?:@|rpe)\s*([\d.]+))?$/i
  );
  if (weightReps) {
    const firstNum = parseFloat(weightReps[1].replace(",", "."));
    const unit = (weightReps[2] ?? "").toLowerCase();
    const secondNum = parseInt(weightReps[3], 10);
    const rpe = weightReps[4] ? parseFloat(weightReps[4]) : null;

    if (!unit && firstNum >= 1 && firstNum <= 8 && !rest.includes(".")) {
      // Interpreted as "sets x reps" (handled by caller if needed, return null here)
      return {
        setIndex,
        setType,
        targetWeightKg: null,
        targetReps: secondNum,
        targetRepsMin: null,
        targetRepsMax: null,
        targetDistanceKm: null,
        targetDurationSeconds: null,
        targetRpe: Number.isFinite(rpe) ? rpe : null,
      };
    }

    const weightKg = unit.startsWith("lb") ? lbToKg(firstNum) : Math.round(firstNum * 100) / 100;
    return {
      setIndex,
      setType,
      targetWeightKg: weightKg,
      targetReps: secondNum,
      targetRepsMin: null,
      targetRepsMax: null,
      targetDistanceKm: null,
      targetDurationSeconds: null,
      targetRpe: Number.isFinite(rpe) ? rpe : null,
    };
  }

  const bwReps = rest.match(/^(?:bw|bodyweight)\s*[×xX]?\s*(\d+)\s*(?:reps?)?$/i);
  if (bwReps) {
    return {
      setIndex,
      setType,
      targetWeightKg: 0,
      targetReps: parseInt(bwReps[1], 10),
      targetRepsMin: null,
      targetRepsMax: null,
      targetDistanceKm: null,
      targetDurationSeconds: null,
      targetRpe: null,
    };
  }

  const distMatch = rest.match(/^([\d.,]+)\s*(km|m|mi)\b/i);
  const durMinMatch = rest.match(/([\d.,]+)\s*(min|mins|m\b|minutes?)/i);
  const durSecMatch = rest.match(/([\d.,]+)\s*(sec|secs|s\b|seconds?)/i);
  if (distMatch || durMinMatch || durSecMatch) {
    let distKm: number | null = null;
    if (distMatch) {
      const v = parseFloat(distMatch[1].replace(",", "."));
      const u = distMatch[2].toLowerCase();
      distKm = u === "m" ? v / 1000 : u === "mi" ? v * 1.60934 : v;
    }
    let durSec: number | null = null;
    if (durMinMatch && !(distMatch && distMatch[2].toLowerCase() === "m")) {
      durSec = Math.round(parseFloat(durMinMatch[1].replace(",", ".")) * 60);
    } else if (durSecMatch) {
      durSec = Math.round(parseFloat(durSecMatch[1].replace(",", ".")));
    }
    return {
      setIndex,
      setType,
      targetWeightKg: null,
      targetReps: null,
      targetRepsMin: null,
      targetRepsMax: null,
      targetDistanceKm: distKm !== null ? Math.round(distKm * 100) / 100 : null,
      targetDurationSeconds: durSec,
      targetRpe: null,
    };
  }

  return null;
}

function parseSharedHevyText(rawText: string, folderName?: string | null): NormalizedRoutineDraft[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^https?:\/\//i.test(l) && !/^hevy\s+app/i.test(l));

  if (lines.length === 0) return [];

  let title = "Imported Hevy Routine";
  let startIdx = 0;
  if (lines.length > 1 && !/^set\s*\d+/i.test(lines[0]) && !/^\d+\s*(kg|lb)/i.test(lines[0])) {
    title = lines[0].replace(/^#+\s*/, "").slice(0, 120);
    startIdx = 1;
  }

  const exercisesList: NormalizedRoutineExercise[] = [];
  let currentEx: NormalizedRoutineExercise | null = null;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (/^rest\s*[:\-]/i.test(line) && currentEx) {
      const m = line.match(/(\d+)\s*(min|m|sec|s)?/i);
      if (m) {
        const val = parseInt(m[1], 10);
        currentEx.restSeconds = m[2]?.toLowerCase().startsWith("m") ? val * 60 : val;
      }
      continue;
    }

    // Handle shorthand "3 x 10" expanding to 3 sets
    const shorthand = line.match(/^([1-8])\s*[×xX]\s*(\d+)\s*(?:reps?)?$/i);
    if (shorthand && currentEx) {
      const setsCount = parseInt(shorthand[1], 10);
      const repsCount = parseInt(shorthand[2], 10);
      for (let s = 0; s < setsCount; s++) {
        currentEx.sets.push({
          setIndex: currentEx.sets.length,
          setType: "normal",
          targetWeightKg: null,
          targetReps: repsCount,
          targetRepsMin: null,
          targetRepsMax: null,
          targetDistanceKm: null,
          targetDurationSeconds: null,
          targetRpe: null,
        });
      }
      continue;
    }

    const isLikelySetLine =
      /^set\s*\d+/i.test(line) ||
      /^(warmup|warm\s*up|failure|drop\s*set|dropset)\b/i.test(line) ||
      /^([\d.,]+)\s*(kg|kgs|lb|lbs)\s*[×xX]/i.test(line) ||
      /^(bw|bodyweight)\s*[×xX]?\s*\d+/i.test(line);

    if (isLikelySetLine && currentEx) {
      const parsedSet = parseSetLine(line, currentEx.sets.length);
      if (parsedSet) {
        currentEx.sets.push(parsedSet);
        continue;
      }
    }

    // Start a new exercise heading
    const heading = line.replace(/^[-•*\d.)\s]+/, "").trim();
    if (!heading) continue;
    currentEx = {
      title: heading.slice(0, 160),
      supersetId: null,
      restSeconds: 90,
      notes: null,
      sets: [],
    };
    exercisesList.push(currentEx);
  }

  if (exercisesList.length === 0) return [];
  return [
    {
      name: title,
      notes: null,
      folderName: folderName?.trim() || "Imported from Hevy",
      exercises: exercisesList,
    },
  ];
}

export async function importHevyRoutinesFromText(
  db: Database,
  userId: string,
  rawText: string,
  folderName?: string | null
): Promise<HevyRoutineImportSummary> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    const err = new Error("Paste a Hevy routine JSON, share link, or copied routine text.") as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  // 1) Try Hevy JSON directly
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list: HevyApiRoutine[] = Array.isArray(parsed)
        ? (parsed as HevyApiRoutine[])
        : Array.isArray((parsed as { routines?: unknown[] }).routines)
        ? ((parsed as { routines: HevyApiRoutine[] }).routines)
        : (parsed as { routine?: HevyApiRoutine }).routine
        ? [((parsed as { routine: HevyApiRoutine }).routine)]
        : [parsed as HevyApiRoutine];
      const drafts = list
        .map((r) => mapHevyApiRoutine(r, undefined, folderName ?? "Imported from Hevy"))
        .filter((d): d is NormalizedRoutineDraft => d !== null);
      if (drafts.length > 0) {
        return saveNormalizedRoutines(db, userId, drafts, "hevy_text");
      }
    } catch {
      // fall through to text parsing
    }
  }

  // 2) Try Hevy shared URL
  if (/^https?:\/\/(?:www\.)?hevy\.com\/routine\//i.test(trimmed)) {
    try {
      const res = await hevyFetch(trimmed, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Anvil-Fitness/0.3)", Accept: "text/html" },
      });
      if (res.ok) {
        const html = await res.text();
        const nextMatch = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
        if (nextMatch?.[1]) {
          const nextJson = JSON.parse(nextMatch[1]) as {
            props?: { pageProps?: { routine?: HevyApiRoutine } };
          };
          const r = nextJson?.props?.pageProps?.routine;
          if (r) {
            const mapped = mapHevyApiRoutine(r, undefined, folderName ?? "Imported from Hevy");
            if (mapped) {
              return saveNormalizedRoutines(db, userId, [mapped], "hevy_text");
            }
          }
        }
      }
    } catch {
      // fall through to user-friendly error below
    }
    const err = new Error(
      "Could not fetch routine data directly from that Hevy URL. Copy and paste the routine text, use your Hevy API Key, or import from workout_data.csv instead."
    ) as Error & { statusCode?: number };
    err.statusCode = 422;
    throw err;
  }

  // 3) Parse copied share text
  const drafts = parseSharedHevyText(trimmed, folderName);
  if (drafts.length === 0) {
    const err = new Error(
      "No exercises detected in the pasted text. Include a routine title followed by exercise names and sets."
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  return saveNormalizedRoutines(db, userId, drafts, "hevy_text");
}

export interface HevyCsvRoutineTemplatePreview {
  title: string;
  last_performed: string;
  exercises_count: number;
  sets_count: number;
  exercise_names: string[];
  already_exists: boolean;
}

export async function importHevyRoutinesFromCsv(
  db: Database,
  userId: string,
  csvText: string,
  opts: { dryRun?: boolean; selectedTitles?: string[]; folderName?: string | null } = {}
): Promise<HevyRoutineImportSummary & { dry_run: boolean; templates: HevyCsvRoutineTemplatePreview[] }> {
  const workouts = parseHevyCsv(csvText);
  // Keep most recent session for each unique routine title
  const latestByTitle = new Map<string, (typeof workouts)[number]>();
  for (const w of workouts) {
    const key = w.title.trim().toLowerCase();
    const prev = latestByTitle.get(key);
    if (!prev || w.startTime.getTime() > prev.startTime.getTime()) {
      latestByTitle.set(key, w);
    }
  }

  const folderName = opts.folderName?.trim() || "Imported from Hevy";
  const existingRoutines = await db
    .select({ name: routines.name })
    .from(routines)
    .where(eq(routines.userId, userId));
  const existingNames = new Set(existingRoutines.map((r) => r.name.trim().toLowerCase()));

  const templates: HevyCsvRoutineTemplatePreview[] = Array.from(latestByTitle.values())
    .sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
    .map((w) => ({
      title: w.title.trim(),
      last_performed: w.startTime.toISOString(),
      exercises_count: w.exercises.length,
      sets_count: w.exercises.reduce((sum, e) => sum + e.sets.length, 0),
      exercise_names: w.exercises.map((e) => e.exerciseTitle),
      already_exists: existingNames.has(w.title.trim().toLowerCase()),
    }));

  if (opts.dryRun) {
    return {
      dry_run: true,
      source: "hevy_csv",
      routines_imported: 0,
      routines_skipped_duplicate: templates.filter((t) => t.already_exists).length,
      folders_created: 0,
      exercises_created: 0,
      imported_routines: [],
      templates,
    };
  }

  const selectedSet =
    opts.selectedTitles && opts.selectedTitles.length > 0
      ? new Set(opts.selectedTitles.map((t) => t.trim().toLowerCase()))
      : null;

  const drafts: NormalizedRoutineDraft[] = [];
  for (const w of latestByTitle.values()) {
    if (selectedSet && !selectedSet.has(w.title.trim().toLowerCase())) continue;
    drafts.push({
      name: w.title.trim(),
      notes: w.description,
      folderName,
      exercises: w.exercises.map((e) => ({
        title: e.exerciseTitle,
        supersetId: e.supersetId,
        restSeconds: 90,
        notes: e.notes,
        sets: e.sets.map((s, idx) => ({
          setIndex: idx,
          setType: s.setType,
          targetWeightKg: s.weightKg,
          targetReps: s.reps,
          targetRepsMin: null,
          targetRepsMax: null,
          targetDistanceKm: s.distanceKm,
          targetDurationSeconds: s.durationSeconds,
          targetRpe: s.rpe,
        })),
      })),
    });
  }

  const summary = await saveNormalizedRoutines(db, userId, drafts, "hevy_csv");
  return {
    dry_run: false,
    ...summary,
    templates,
  };
}
