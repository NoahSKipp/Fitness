import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { parse } from "csv-parse/sync";
import { buildExerciseMatcher } from "./exercise-match.js";
import { stringify } from "csv-stringify/sync";
import {
  computeSetVolume,
  epley1RM,
  type EquipmentType,
  type MuscleGroup,
  type SetType,
  type TrackingType,
} from "@anvil/shared";
import type { Database } from "../db/client.js";
import { exercises, workoutExercises, workoutSets, workouts } from "../db/schema.js";
import { recalculatePersonalRecordsForExercises } from "./pr-engine.js";

export const HEVY_CSV_HEADERS = [
  "title",
  "start_time",
  "end_time",
  "description",
  "exercise_title",
  "superset_id",
  "exercise_notes",
  "set_index",
  "set_type",
  "weight_kg",
  "reps",
  "distance_km",
  "duration_seconds",
  "rpe",
] as const;

const MONTH_MAP: Record<string, number> = {
  // English
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,

  // German
  januar: 0, jänner: 0, janner: 0, jän: 0,
  februar: 1,
  märz: 2, marz: 2, mrz: 2, mär: 2,
  mai: 4,
  juni: 5,
  juli: 6,
  okt: 9, oktober: 9,
  dez: 11, dezember: 11,

  // Spanish
  ene: 0, enero: 0,
  febrero: 1,
  marzo: 2,
  abr: 3, abril: 3,
  mayo: 4,
  junio: 5,
  julio: 6,
  ago: 7, agosto: 7,
  set: 8, septiembre: 8, setiembre: 8,
  octubre: 9,
  noviembre: 10,
  dic: 11, diciembre: 11,

  // French
  janv: 0, janvier: 0,
  févr: 1, fevr: 1, février: 1, fevrier: 1,
  mars: 2,
  avr: 3, avril: 3,
  juin: 5,
  juil: 6, juill: 6, juillet: 6,
  août: 7, aout: 7,
  septembre: 8,
  octobre: 9,
  novembre: 10,
  déc: 11, decembre: 11, décembre: 11,

  // Italian
  gen: 0, gennaio: 0,
  febbraio: 1,
  aprile: 3,
  mag: 4, maggio: 4,
  giu: 5, giugno: 5,
  lug: 6, luglio: 6,
  settembre: 8,
  ott: 9, ottobre: 9,
  dicembre: 11,

  // Portuguese
  janeiro: 0,
  fevereiro: 1,
  março: 2, marco: 2,
  maio: 4,
  junho: 5,
  julho: 6,
  setembro: 8,
  out: 9, outubro: 9,
  dezembro: 11,
};

function lookupMonth(rawMonth: string): number | null {
  const cleaned = rawMonth.trim().replace(/\.+$/, "").toLowerCase();
  if (cleaned in MONTH_MAP) return MONTH_MAP[cleaned];
  // Accent-stripped fallback
  const ascii = cleaned.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (ascii in MONTH_MAP) return MONTH_MAP[ascii];
  return null;
}

/**
 * Parses Hevy timestamps across English, German, Spanish, French, Italian, Portuguese,
 * and ISO-8601 formats (with or without trailing dots, accents, 24h or 12h AM/PM).
 * Stored in UTC for consistent deterministic round-tripping across containers/timezones.
 */
export function parseHevyTimestamp(raw: string): Date {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Empty timestamp encountered in Hevy CSV.");
  }

  // ISO-8601 direct parse
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) {
    const iso = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
    const withTz = /[Z+\-]\d{2}:?\d{2}$|Z$/i.test(iso) ? iso : `${iso}Z`;
    const d = new Date(withTz);
    if (!Number.isNaN(d.getTime())) return d;
  }

  // Pattern A: "19 Dec 2026, 16:34" | "19 Dez. 2026, 16:34" | "31 Oct 2026, 3:26 PM"
  // Also handles missing comma or dot after day: "19. Dez. 2026, 16:34"
  const mDayFirst = trimmed.match(
    /^(\d{1,2})\.?\s+([^\s\d.,]+)\.?\s+(\d{4})(?:,|\s+at|\s+à|\s+um|\s+a\s+las|\s+)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM|a\.?\s*m\.?|p\.?\s*m\.?))?$/i
  );
  if (mDayFirst) {
    const day = parseInt(mDayFirst[1], 10);
    const month = lookupMonth(mDayFirst[2]);
    const year = parseInt(mDayFirst[3], 10);
    let hour = parseInt(mDayFirst[4], 10);
    const minute = parseInt(mDayFirst[5], 10);
    const second = mDayFirst[6] ? parseInt(mDayFirst[6], 10) : 0;
    const ampm = mDayFirst[7]?.replace(/[.\s]/g, "").toUpperCase();
    if (month === null) {
      throw new Error(`Unrecognized month "${mDayFirst[2]}" in timestamp "${raw}"`);
    }
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    return new Date(Date.UTC(year, month, day, hour, minute, second));
  }

  // Pattern B: "Dec 19, 2026, 4:34 PM" | "Oct 31, 2026 15:26"
  const mMonthFirst = trimmed.match(
    /^([^\s\d.,]+)\.?\s+(\d{1,2}),?\s+(\d{4})(?:,|\s+)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM|a\.?\s*m\.?|p\.?\s*m\.?))?$/i
  );
  if (mMonthFirst) {
    const month = lookupMonth(mMonthFirst[1]);
    const day = parseInt(mMonthFirst[2], 10);
    const year = parseInt(mMonthFirst[3], 10);
    let hour = parseInt(mMonthFirst[4], 10);
    const minute = parseInt(mMonthFirst[5], 10);
    const second = mMonthFirst[6] ? parseInt(mMonthFirst[6], 10) : 0;
    const ampm = mMonthFirst[7]?.replace(/[.\s]/g, "").toUpperCase();
    if (month === null) {
      throw new Error(`Unrecognized month "${mMonthFirst[1]}" in timestamp "${raw}"`);
    }
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    return new Date(Date.UTC(year, month, day, hour, minute, second));
  }

  const fallback = new Date(trimmed);
  if (!Number.isNaN(fallback.getTime())) return fallback;
  throw new Error(`Unable to parse Hevy timestamp: "${raw}"`);
}

const EXPORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function formatHevyTimestamp(date: Date): string {
  const day = date.getUTCDate();
  const mon = EXPORT_MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${mon} ${year}, ${hh}:${mm}`;
}

const EQUIPMENT_SUFFIX_RULES: Array<{ equipment: EquipmentType; patterns: string[] }> = [
  { equipment: "smith_machine", patterns: ["smith machine", "multipresse", "máquina smith", "maquina smith"] },
  { equipment: "trap_bar", patterns: ["trap bar", "hex bar"] },
  { equipment: "ez_bar", patterns: ["ez bar", "ez-bar", "sz-stange", "sz stange", "barra z", "barre ez"] },
  { equipment: "kettlebell", patterns: ["kettlebell", "pesa rusa"] },
  { equipment: "machine", patterns: ["machine", "maschine", "máquina", "maquina", "macchina"] },
  { equipment: "cable", patterns: ["cable", "kabelzug", "kabel", "polea", "câble", "cavo"] },
  { equipment: "barbell", patterns: ["barbell", "langhantel", "barra", "barre", "bilanciere"] },
  { equipment: "dumbbell", patterns: ["dumbbell", "kurzhantel", "mancuerna", "haltère", "haltere", "manubrio"] },
  { equipment: "weighted", patterns: ["weighted", "gewichtet", "con peso", "lesté", "leste", "zavorrato"] },
  { equipment: "band", patterns: ["band", "bands", "banda", "widerstandsband", "élastique", "elastique", "elastico"] },
  { equipment: "bodyweight", patterns: ["bodyweight", "körpergewicht", "korpergewicht", "peso corporal", "poids du corps", "corpo libero"] },
  { equipment: "plate", patterns: ["plate", "gewichtsscheibe", "disco", "disque"] },
];

export function inferEquipmentFromTitle(
  title: string,
  trackingType: TrackingType
): EquipmentType {
  // Check parenthetical suffixes first (e.g. "Bicep Curl (SZ-Stange)")
  const parens = Array.from(title.matchAll(/\(([^)]+)\)/g)).map((m) =>
    m[1].trim().toLowerCase()
  );
  for (const raw of parens) {
    for (const rule of EQUIPMENT_SUFFIX_RULES) {
      if (rule.patterns.some((p) => raw === p || raw.includes(p))) {
        return rule.equipment;
      }
    }
  }

  const lower = title.toLowerCase();
  if (lower.includes("milon")) return "machine";
  if (trackingType === "distance_duration") {
    if (/treadmill|laufband|cinta|tapis|elliptical|bike|erg|row|stair|stepper/.test(lower)) {
      return "cardio_machine";
    }
    return "bodyweight";
  }
  if (trackingType === "bodyweight_reps") return "bodyweight";
  for (const rule of EQUIPMENT_SUFFIX_RULES) {
    if (rule.patterns.some((p) => lower.includes(p))) {
      return rule.equipment;
    }
  }
  return "other";
}

export interface ParsedHevySet {
  setIndex: number;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  distanceKm: number | null;
  durationSeconds: number | null;
  rpe: number | null;
}

export interface ParsedHevyExercise {
  exerciseTitle: string;
  orderIndex: number;
  supersetId: number | null;
  notes: string | null;
  sets: ParsedHevySet[];
}

export interface ParsedHevyWorkout {
  title: string;
  startTime: Date;
  endTime: Date;
  durationSeconds: number;
  description: string | null;
  exercises: ParsedHevyExercise[];
}

export function inferTrackingTypeFromSets(sets: ParsedHevySet[]): TrackingType {
  const hasCardio = sets.some(
    (s) =>
      (s.distanceKm !== null && s.distanceKm > 0) ||
      (s.durationSeconds !== null && s.durationSeconds > 0)
  );
  const hasWeight = sets.some((s) => s.weightKg !== null && s.weightKg > 0);
  const hasReps = sets.some((s) => s.reps !== null && s.reps > 0);

  if (hasCardio && !hasWeight && !hasReps) return "distance_duration";
  if (hasReps && !hasWeight) return "bodyweight_reps";
  if (!hasReps && !hasWeight && hasCardio) return "distance_duration";
  return "weight_reps";
}

export function inferPrimaryMuscle(title: string, trackingType: TrackingType): MuscleGroup {
  if (trackingType === "distance_duration") return "cardio";
  const l = title.toLowerCase();
  if (/bench|chest|pec|fly|brust|pecho|push.?up|dip/.test(l)) return "chest";
  if (/lat|pull.?up|chin.?up|pulldown|latzug|dominada|klimmzug/.test(l)) return "lats";
  if (/row|rudern|remo|face pull|shrug|back|rücken/.test(l)) return "upper_back";
  if (/deadlift|kreuzheben|peso muerto|hyperextension|back extension/.test(l)) return "lower_back";
  if (/squat|kniebeuge|sentadilla|leg press|leg extension|quad|beinpresse|lunge/.test(l)) return "quads";
  if (/hamstring|leg curl|beinbeuger|rdl|romanian/.test(l)) return "hamstrings";
  if (/glute|hip thrust|bridge|kickback|po|gesäß/.test(l)) return "glutes";
  if (/calf|waden|gemelo/.test(l)) return "calves";
  if (/shoulder|delt|overhead|lateral raise|schulter|hombro|seitheben/.test(l)) return "shoulders";
  if (/bicep|curl|bizeps|bíceps/.test(l)) return "biceps";
  if (/tricep|pushdown|skull|trizeps|tríceps|extension/.test(l)) return "triceps";
  if (/ab|crunch|plank|beinheben|leg raise|core|bauch/.test(l)) return "abs";
  if (/run|laufband|treadmill|cinta|joggen|cycling|bike|erg/.test(l)) return "cardio";
  return "full_body";
}

function parseOptionalNumber(val: string | undefined): number | null {
  if (val === undefined) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function parseOptionalInt(val: string | undefined): number | null {
  const n = parseOptionalNumber(val);
  return n === null ? null : Math.round(n);
}

export function normalizeSetType(raw: string | undefined): SetType {
  const l = (raw ?? "normal").trim().toLowerCase();
  if (l === "warmup" || l === "warm up" || l === "w") return "warmup";
  if (l === "failure" || l === "f") return "failure";
  if (l === "dropset" || l === "drop set" || l === "drop" || l === "d") return "dropset";
  return "normal";
}

export function makeExerciseSlug(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72) || "custom-exercise";
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}


const HEVY_FREE_TEXT_ORDER = ["description", "exercise_title", "superset_id", "exercise_notes"];

/**
 * Hevy exports occasionally contain unquoted commas inside free-text fields
 * (workout description / exercise notes), producing rows with extra columns.
 * Parse leniently and repair over-long rows using the fixed leading/trailing columns.
 */
export function parseHevyRecords(csv: string): Array<Record<string, string>> {
  const rows = parse(csv, {
    columns: false,
    skip_empty_lines: true,
    trim: false,
    relax_quotes: true,
    relax_column_count: true,
    bom: true,
  }) as string[][];
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  const n = header.length;
  const iDesc = header.indexOf("description");
  const iNotes = header.indexOf("exercise_notes");
  const canRepair =
    iDesc >= 0 && iNotes === iDesc + 3 && HEVY_FREE_TEXT_ORDER.every((k, i) => header[iDesc + i] === k);

  const out: Array<Record<string, string>> = [];
  for (const raw of rows.slice(1)) {
    let f = raw;
    if (f.length > n && canRepair) {
      const tail = n - 1 - iNotes;
      const mid = f.slice(iDesc, f.length - tail);
      // mid = description..., exercise_title, superset_id, exercise_notes...
      let j = -1;
      for (let k = 1; k <= mid.length - 2; k++) {
        if (/^\s*\d*\s*$/.test(mid[k]) && /[A-Za-z\p{L}]/u.test(mid[k - 1])) {
          j = k;
          break;
        }
      }
      if (j < 0) j = Math.max(1, mid.length - 2);
      const fixed = [
        mid.slice(0, j - 1).join(","),
        mid[j - 1] ?? "",
        mid[j] ?? "",
        mid.slice(j + 1).join(","),
      ];
      f = [...f.slice(0, iDesc), ...fixed, ...f.slice(f.length - tail)];
    }
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      rec[h] = f[i] ?? "";
    });
    out.push(rec);
  }
  return out;
}

export function parseHevyCsv(csvContent: string): ParsedHevyWorkout[] {
  const cleaned = csvContent.replace(/^\uFEFF/, "");
  const records = parseHevyRecords(cleaned);

  if (records.length === 0) {
    return [];
  }

  const firstKeys = Object.keys(records[0]).map((k) => k.trim());
  const required = ["title", "start_time", "exercise_title", "set_index"];
  const missing = required.filter((r) => !firstKeys.includes(r));
  if (missing.length > 0) {
    const err = new Error(
      `Invalid Hevy CSV format. Missing required column(s): ${missing.join(", ")}`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  interface GroupedWorkout {
    title: string;
    startTime: Date;
    endTime: Date;
    description: string | null;
    rows: Array<Record<string, string>>;
  }

  const workoutMap = new Map<string, GroupedWorkout>();
  for (const rawRow of records) {
    const row: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawRow)) {
      row[k.trim()] = v ?? "";
    }
    const title = row.title.trim() || "Workout";
    const startRaw = row.start_time.trim();
    const endRaw = row.end_time?.trim() || startRaw;
    if (!startRaw) continue;

    const startTime = parseHevyTimestamp(startRaw);
    let endTime = parseHevyTimestamp(endRaw);
    // Guard against overnight sessions if end time looks earlier than start time
    if (endTime.getTime() < startTime.getTime()) {
      endTime = new Date(endTime.getTime() + 86400_000);
    }

    const key = `${title}||${startTime.toISOString()}||${endTime.toISOString()}`;
    const desc = row.description?.trim() || null;

    let group = workoutMap.get(key);
    if (!group) {
      group = { title, startTime, endTime, description: desc, rows: [] };
      workoutMap.set(key, group);
    } else if (!group.description && desc) {
      group.description = desc;
    }
    group.rows.push(row);
  }

  const parsedWorkouts: ParsedHevyWorkout[] = [];

  for (const g of workoutMap.values()) {
    const exList: ParsedHevyExercise[] = [];

    for (const row of g.rows) {
      const exTitle = row.exercise_title.trim();
      if (!exTitle) continue;

      const supersetId = parseOptionalInt(row.superset_id);
      const exNotes = row.exercise_notes?.trim() || null;
      const setIndexRaw = parseOptionalInt(row.set_index);
      const setIndex = setIndexRaw !== null && setIndexRaw >= 0 ? setIndexRaw : 0;
      const setType = normalizeSetType(row.set_type);
      const weightKg = parseOptionalNumber(row.weight_kg);
      const reps = parseOptionalInt(row.reps);
      const distanceKm = parseOptionalNumber(row.distance_km);
      const durationRaw = parseOptionalInt(row.duration_seconds);
      // Treat duration_seconds = 0 on strength sets as NULL
      const isStrengthSet = reps !== null || (weightKg !== null && weightKg > 0);
      const durationSeconds =
        durationRaw === 0 && isStrengthSet ? null : durationRaw;
      const rpe = parseOptionalNumber(row.rpe);

      const prevEx = exList[exList.length - 1];
      const shouldStartNewExercise =
        !prevEx ||
        prevEx.exerciseTitle !== exTitle ||
        (setIndex === 0 && prevEx.sets.length > 0);

      if (shouldStartNewExercise) {
        exList.push({
          exerciseTitle: exTitle,
          orderIndex: exList.length,
          supersetId,
          notes: exNotes,
          sets: [],
        });
      }

      const currentEx = exList[exList.length - 1];
      if (!currentEx.notes && exNotes) currentEx.notes = exNotes;
      if (currentEx.supersetId === null && supersetId !== null) {
        currentEx.supersetId = supersetId;
      }

      currentEx.sets.push({
        setIndex: currentEx.sets.length,
        setType,
        weightKg,
        reps,
        distanceKm,
        durationSeconds,
        rpe,
      });
    }

    const durationSeconds = Math.max(
      0,
      Math.round((g.endTime.getTime() - g.startTime.getTime()) / 1000)
    );

    parsedWorkouts.push({
      title: g.title,
      startTime: g.startTime,
      endTime: g.endTime,
      durationSeconds,
      description: g.description,
      exercises: exList,
    });
  }

  return parsedWorkouts;
}

export interface HevyImportSummary {
  dry_run: boolean;
  workouts_found: number;
  workouts_imported: number;
  workouts_skipped_duplicate: number;
  sets_imported: number;
  exercises_created: number;
  created_exercises: Array<{
    name: string;
    equipment: EquipmentType;
    tracking_type: TrackingType;
    primary_muscle: MuscleGroup;
  }>;
  prs_calculated: number;
  imported_workout_ids: string[];
  preview_workouts: Array<{
    title: string;
    start_time: string;
    end_time: string;
    duration_seconds: number;
    exercises_count: number;
    sets_count: number;
    duplicate: boolean;
  }>;
}

export async function importHevyCsvForUser(
  db: Database,
  userId: string,
  csvContent: string,
  options?: { dryRun?: boolean }
): Promise<HevyImportSummary> {
  const dryRun = options?.dryRun ?? false;
  const parsedWorkouts = parseHevyCsv(csvContent);

  if (parsedWorkouts.length === 0) {
    return {
      dry_run: dryRun,
      workouts_found: 0,
      workouts_imported: 0,
      workouts_skipped_duplicate: 0,
      sets_imported: 0,
      exercises_created: 0,
      created_exercises: [],
      prs_calculated: 0,
      imported_workout_ids: [],
      preview_workouts: [],
    };
  }

  // Load existing workouts for idempotent dedupe on (user_id, start_time, title)
  const existingWorkouts = await db
    .select({ title: workouts.title, startTime: workouts.startTime })
    .from(workouts)
    .where(eq(workouts.userId, userId));

  const existingKeySet = new Set(
    existingWorkouts.map((w) => `${w.startTime.toISOString()}||${w.title}`)
  );

  // Load existing exercises (case-insensitive lookup)
  const existingExercises = await db
    .select()
    .from(exercises)
    .where(or(isNull(exercises.userId), eq(exercises.userId, userId)));
  const exByLowerName = new Map<string, { id: string; trackingType: TrackingType }>();
  for (const ex of existingExercises) {
    exByLowerName.set(ex.name.trim().toLowerCase(), {
      id: ex.id,
      trackingType: ex.trackingType,
    });
  }

  // Map names from the export onto library exercises (e.g. "Bench Press (Barbell)" -> "Barbell Bench Press")
  const matcher = buildExerciseMatcher(existingExercises);
  for (const pw of parsedWorkouts) {
    for (const pe of pw.exercises) {
      const lower = pe.exerciseTitle.trim().toLowerCase();
      if (exByLowerName.has(lower)) continue;
      const hit = matcher(pe.exerciseTitle);
      if (hit) exByLowerName.set(lower, { id: hit.id, trackingType: hit.trackingType });
    }
  }

  // Gather sets per unknown exercise across the CSV for accurate tracking/equipment inference
  const unknownSetsMap = new Map<string, { displayName: string; sets: ParsedHevySet[] }>();
  const previewWorkouts: HevyImportSummary["preview_workouts"] = [];
  const toImport: ParsedHevyWorkout[] = [];
  let skippedDup = 0;

  for (const pw of parsedWorkouts) {
    const dedupeKey = `${pw.startTime.toISOString()}||${pw.title}`;
    const isDup = existingKeySet.has(dedupeKey);
    const setsCount = pw.exercises.reduce((sum, e) => sum + e.sets.length, 0);

    previewWorkouts.push({
      title: pw.title,
      start_time: pw.startTime.toISOString(),
      end_time: pw.endTime.toISOString(),
      duration_seconds: pw.durationSeconds,
      exercises_count: pw.exercises.length,
      sets_count: setsCount,
      duplicate: isDup,
    });

    if (isDup) {
      skippedDup++;
      continue;
    }

    existingKeySet.add(dedupeKey);
    toImport.push(pw);

    for (const pe of pw.exercises) {
      const lower = pe.exerciseTitle.trim().toLowerCase();
      if (!exByLowerName.has(lower)) {
        const bucket = unknownSetsMap.get(lower) ?? { displayName: pe.exerciseTitle.trim(), sets: [] };
        bucket.sets.push(...pe.sets);
        unknownSetsMap.set(lower, bucket);
      }
    }
  }

  const createdExercisesMeta: HevyImportSummary["created_exercises"] = [];
  for (const bucket of unknownSetsMap.values()) {
    const trackingType = inferTrackingTypeFromSets(bucket.sets);
    const equipment = inferEquipmentFromTitle(bucket.displayName, trackingType);
    const primaryMuscle = inferPrimaryMuscle(bucket.displayName, trackingType);
    createdExercisesMeta.push({
      name: bucket.displayName,
      equipment,
      tracking_type: trackingType,
      primary_muscle: primaryMuscle,
    });
  }

  const setsToImportTotal = toImport.reduce(
    (sum, w) => sum + w.exercises.reduce((s2, e) => s2 + e.sets.length, 0),
    0
  );

  if (dryRun || toImport.length === 0) {
    return {
      dry_run: dryRun,
      workouts_found: parsedWorkouts.length,
      workouts_imported: dryRun ? toImport.length : 0,
      workouts_skipped_duplicate: skippedDup,
      sets_imported: dryRun ? setsToImportTotal : 0,
      exercises_created: dryRun ? createdExercisesMeta.length : 0,
      created_exercises: createdExercisesMeta,
      prs_calculated: 0,
      imported_workout_ids: [],
      preview_workouts: previewWorkouts,
    };
  }

  const affectedExerciseIds = new Set<string>();
  const importedWorkoutIds: string[] = [];

  await db.transaction(async (tx) => {
    // 1. Auto-create missing custom exercises
    for (const meta of createdExercisesMeta) {
      const [inserted] = await tx
        .insert(exercises)
        .values({
          userId,
          slug: makeExerciseSlug(meta.name),
          name: meta.name,
          primaryMuscle: meta.primary_muscle,
          secondaryMuscles: [],
          equipment: meta.equipment,
          trackingType: meta.tracking_type,
          instructions: null,
          isCustom: true,
        })
        .returning();
      exByLowerName.set(meta.name.toLowerCase(), {
        id: inserted.id,
        trackingType: inserted.trackingType,
      });
    }

    // 2. Insert workouts, workout_exercises, workout_sets
    for (const pw of toImport) {
      let totalVolumeKg = 0;
      let totalSets = 0;

      const [wRow] = await tx
        .insert(workouts)
        .values({
          userId,
          routineId: null,
          title: pw.title,
          description: pw.description,
          status: "completed",
          startTime: pw.startTime,
          endTime: pw.endTime,
          durationSeconds: pw.durationSeconds,
          totalVolumeKg: 0,
          totalSets: 0,
        })
        .returning();

      importedWorkoutIds.push(wRow.id);

      for (const pe of pw.exercises) {
        const resolved = exByLowerName.get(pe.exerciseTitle.trim().toLowerCase())!;
        affectedExerciseIds.add(resolved.id);

        const [weRow] = await tx
          .insert(workoutExercises)
          .values({
            workoutId: wRow.id,
            exerciseId: resolved.id,
            orderIndex: pe.orderIndex,
            supersetId: pe.supersetId,
            restSeconds: null,
            notes: pe.notes,
          })
          .returning();

        if (pe.sets.length > 0) {
          const setValues = pe.sets.map((s) => {
            const vol = computeSetVolume(s.weightKg, s.reps, resolved.trackingType);
            const est =
              s.setType !== "warmup" &&
              s.weightKg !== null &&
              s.reps !== null &&
              resolved.trackingType !== "duration" &&
              resolved.trackingType !== "distance_duration"
                ? epley1RM(s.weightKg, s.reps)
                : null;
            totalSets++;
            if (s.setType !== "warmup" && vol > 0) totalVolumeKg += vol;

            return {
              workoutExerciseId: weRow.id,
              setIndex: s.setIndex,
              setType: s.setType,
              weightKg: s.weightKg,
              reps: s.reps,
              distanceKm: s.distanceKm,
              durationSeconds: s.durationSeconds,
              rpe: s.rpe,
              isCompleted: true,
              completedAt: pw.endTime,
              estimated1rmKg: est && est > 0 ? est : null,
              setVolumeKg: vol > 0 ? vol : null,
            };
          });
          await tx.insert(workoutSets).values(setValues);
        }
      }

      await tx
        .update(workouts)
        .set({
          totalVolumeKg: Math.round(totalVolumeKg * 100) / 100,
          totalSets,
        })
        .where(eq(workouts.id, wRow.id));
    }
  });

  // 3. Recalculate PRs chronologically across all affected exercises
  const prsCalculated = await recalculatePersonalRecordsForExercises(
    db,
    userId,
    Array.from(affectedExerciseIds)
  );

  return {
    dry_run: false,
    workouts_found: parsedWorkouts.length,
    workouts_imported: toImport.length,
    workouts_skipped_duplicate: skippedDup,
    sets_imported: setsToImportTotal,
    exercises_created: createdExercisesMeta.length,
    created_exercises: createdExercisesMeta,
    prs_calculated: prsCalculated,
    imported_workout_ids: importedWorkoutIds,
    preview_workouts: previewWorkouts,
  };
}

export async function exportHevyCsvForUser(db: Database, userId: string): Promise<string> {
  const workoutRows = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.status, "completed")))
    .orderBy(desc(workouts.startTime));

  if (workoutRows.length === 0) {
    return stringify([], { header: true, columns: [...HEVY_CSV_HEADERS], quoted: true });
  }

  const wIds = workoutRows.map((w) => w.id);
  const weRows = await db
    .select({ we: workoutExercises, exName: exercises.name })
    .from(workoutExercises)
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(inArray(workoutExercises.workoutId, wIds))
    .orderBy(asc(workoutExercises.orderIndex));

  const weIds = weRows.map((r) => r.we.id);
  const wsRows =
    weIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(inArray(workoutSets.workoutExerciseId, weIds))
          .orderBy(asc(workoutSets.setIndex))
      : [];

  const csvRows: Array<Record<(typeof HEVY_CSV_HEADERS)[number], string | number>> = [];

  for (const w of workoutRows) {
    const startStr = formatHevyTimestamp(w.startTime);
    const endStr = formatHevyTimestamp(
      w.endTime ?? new Date(w.startTime.getTime() + w.durationSeconds * 1000)
    );
    const descStr = w.description ?? "";

    const exs = weRows.filter((x) => x.we.workoutId === w.id);
    for (const ex of exs) {
      const sets = wsRows.filter((s) => s.workoutExerciseId === ex.we.id);
      for (const s of sets) {
        csvRows.push({
          title: w.title,
          start_time: startStr,
          end_time: endStr,
          description: descStr,
          exercise_title: ex.exName,
          superset_id: ex.we.supersetId !== null ? ex.we.supersetId : "",
          exercise_notes: ex.we.notes ?? "",
          set_index: s.setIndex,
          set_type: s.setType,
          weight_kg: s.weightKg !== null ? Number(s.weightKg) : "",
          reps: s.reps !== null ? s.reps : "",
          distance_km: s.distanceKm !== null ? Number(s.distanceKm) : "",
          duration_seconds: s.durationSeconds !== null ? s.durationSeconds : "",
          rpe: s.rpe !== null ? Number(s.rpe) : "",
        });
      }
    }
  }

  return stringify(csvRows, {
    header: true,
    columns: [...HEVY_CSV_HEADERS],
    quoted: true,
  });
}
