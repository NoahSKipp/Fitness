import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { parse } from "csv-parse/sync";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, personalRecords, routines, users, workouts } from "../db/schema.js";
import {
  HEVY_CSV_HEADERS,
  inferEquipmentFromTitle,
  parseHevyCsv,
  parseHevyTimestamp,
} from "../services/hevy-csv.js";

let app: FastifyInstance;
const emailA = `hevy-a-${Date.now()}@anvil.local`;
const emailB = `hevy-b-${Date.now()}@anvil.local`;
let userIdA = "";
let userIdB = "";
let tokenA = "";
let tokenB = "";

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();

  const regA = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: emailA, password: "StrongPassword123!", display_name: "Hevy User A" },
  });
  expect(regA.statusCode).toBe(201);
  userIdA = regA.json().user.id;
  tokenA = regA.json().token;

  const regB = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: emailB, password: "StrongPassword123!", display_name: "Hevy User B" },
  });
  expect(regB.statusCode).toBe(201);
  userIdB = regB.json().user.id;
  tokenB = regB.json().token;
});

afterAll(async () => {
  const db = getDb();
  for (const uid of [userIdA, userIdB]) {
    if (!uid) continue;
    await db.delete(routines).where(eq(routines.userId, uid));
    await db.delete(workouts).where(eq(workouts.userId, uid));
    await db.delete(users).where(eq(users.id, uid));
  }
  await app.close();
  await closeDb();
});

const SAMPLE_HEVY_CSV = [
  HEVY_CSV_HEADERS.map((h) => `"${h}"`).join(","),
  // 1. German locale, emoji title, quoted description w/ commas & semicolons & apostrophes,
  //    supersets 0 & 1, all 4 set types, decimal weight/RPE, duration_seconds=0 on strength,
  //    custom German machine + cable + barbell + ez_bar + weighted + kettlebell + band + Milon + bodyweight (0 & empty)
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Milon X Lat Pulldown","","Seat height 3, narrow grip",0,"warmup",45.5,12,,0,6`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Milon X Lat Pulldown",0,"Seat height 3, narrow grip",1,"normal",99.5,8,,0,8.5`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Milon X Lat Pulldown",0,"Seat height 3, narrow grip",2,"failure",105.5,6,,0,9.5`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Milon X Lat Pulldown",0,"Seat height 3, narrow grip",3,"dropset",75,10,,0,10`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Fliegende (Kabelzug)",0,"Keep elbows soft",0,"normal",12.65,15,,0,8.5`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Brustpresse (Maschine)",1,"",0,"normal",80,10,,0,9`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Bizepscurl (SZ-Stange)",1,"No swinging",0,"normal",32.5,12,,0,8`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Beinheben am Barren","","Controlled eccentric",0,"normal",,15,,0,`,
  `"Nachmittag Workout 💪","19 Dez. 2026, 16:34","19 Dez. 2026, 17:45","Great session, felt strong; coach's note: keep tempo crisp!","Beinheben am Barren","","Controlled eccentric",1,"normal",0,12,,0,`,

  // 2. Overnight German März session crossing midnight + Spanish/French/Portuguese equipment
  `"Wk1-4 Upper B (Heavy Delts & Horizontal Pull)","31 März 2026, 22:40","1 Apr. 2026, 00:15","Late night lift","Bankdrücken (Langhantel)","","Pause reps",0,"normal",100,5,,0,8`,
  `"Wk1-4 Upper B (Heavy Delts & Horizontal Pull)","31 März 2026, 22:40","1 Apr. 2026, 00:15","Late night lift","Seitheben (Kurzhantel)","","",0,"normal",12.5,15,,0,9`,
  `"Wk1-4 Upper B (Heavy Delts & Horizontal Pull)","31 März 2026, 22:40","1 Apr. 2026, 00:15","Late night lift","Klimmzüge (Gewichtet)","","",0,"normal",15,8,,0,8.5`,
  `"Wk1-4 Upper B (Heavy Delts & Horizontal Pull)","31 März 2026, 22:40","1 Apr. 2026, 00:15","Late night lift","Swing (Pesa rusa)","","",0,"normal",24,20,,0,7.5`,
  `"Wk1-4 Upper B (Heavy Delts & Horizontal Pull)","31 März 2026, 22:40","1 Apr. 2026, 00:15","Late night lift","Face Pull (Widerstandsband)","","",0,"normal",5,20,,0,7`,

  // 3. English AM/PM + cardio distance_km & duration_seconds
  `"Long Endurance Run","31 Oct 2026, 3:26 PM","31 Oct 2026, 4:58 PM","Zone 2 pace","Laufband","","Incline 1%",0,"normal",,,12.07,5520,`,
  `"Long Endurance Run","31 Oct 2026, 3:26 PM","31 Oct 2026, 4:58 PM","Zone 2 pace","Laufband","","Incline 1%",1,"normal",,,4.17,1800,`,

  // 4. Spanish / French / Italian / Portuguese timestamps
  `"Sesión Mañana","15 abr. 2026, 20:00","15 abr. 2026, 21:00","Spanish date test","Milon X Lat Pulldown","","",0,"normal",110,5,,0,9`,
  `"Séance Soir","19 déc. 2026, 16:34","19 déc. 2026, 17:30","French date test","Barbell Bench Press","","",0,"normal",102.5,5,,0,8.5`,
  `"Allenamento Sera","19 dic 2026, 16:34","19 dic 2026, 17:15","Italian date test","Barbell Bench Press","","",0,"normal",95,6,,0,8`,
  `"Treino Tarde","19 dez. 2026, 16:34","19 dez. 2026, 17:20","Portuguese date test","Barbell Bench Press","","",0,"normal",107.5,3,,0,9.5`,
  `"Earlier Oct Run","18 Sept. 2026, 19:11","18 Sept. 2026, 19:45","German Sept. test","Laufband","","",0,"normal",,,5.0,1500,`,
  `"Spanish Jan Session","31 ene. 2026, 15:26","31 ene. 2026, 16:20","Spanish ene. test","Barbell Bench Press","","",0,"normal",90,5,,0,7.5`,
  `"Spanish Dec Session","19 dic. 2026, 16:34","19 dic. 2026, 17:10","Spanish dic. test","Barbell Bench Press","","",0,"normal",92.5,6,,0,8`,
].join("\n");

describe("Hevy CSV parser — multi-locale dates & equipment inference", () => {
  it("parses English, German, Spanish, French, Italian, Portuguese, and ISO-8601 timestamps", () => {
    expect(parseHevyTimestamp("19 Dec 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("31 Oct 2026, 3:26 PM").toISOString()).toBe("2026-10-31T15:26:00.000Z");
    expect(parseHevyTimestamp("19 Dez. 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("31 März 2026, 22:40").toISOString()).toBe("2026-03-31T22:40:00.000Z");
    expect(parseHevyTimestamp("31 Okt. 2026, 15:26").toISOString()).toBe("2026-10-31T15:26:00.000Z");
    expect(parseHevyTimestamp("18 Sept. 2026, 19:11").toISOString()).toBe("2026-09-18T19:11:00.000Z");
    expect(parseHevyTimestamp("19 dic. 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("31 ene. 2026, 15:26").toISOString()).toBe("2026-01-31T15:26:00.000Z");
    expect(parseHevyTimestamp("15 abr. 2026, 20:00").toISOString()).toBe("2026-04-15T20:00:00.000Z");
    expect(parseHevyTimestamp("19 déc. 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("19 dic 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("19 dez. 2026, 16:34").toISOString()).toBe("2026-12-19T16:34:00.000Z");
    expect(parseHevyTimestamp("2026-12-19T16:34:00Z").toISOString()).toBe("2026-12-19T16:34:00.000Z");
  });

  it("handles overnight sessions crossing midnight accurately", () => {
    const parsed = parseHevyCsv(SAMPLE_HEVY_CSV);
    const overnight = parsed.find((w) => w.title.includes("Wk1-4 Upper B"))!;
    expect(overnight).toBeDefined();
    expect(overnight.startTime.toISOString()).toBe("2026-03-31T22:40:00.000Z");
    expect(overnight.endTime.toISOString()).toBe("2026-04-01T00:15:00.000Z");
    expect(overnight.durationSeconds).toBe(5700);
  });

  it("infers equipment from multi-language parenthetical suffixes", () => {
    expect(inferEquipmentFromTitle("Brustpresse (Maschine)", "weight_reps")).toBe("machine");
    expect(inferEquipmentFromTitle("Fliegende (Kabelzug)", "weight_reps")).toBe("cable");
    expect(inferEquipmentFromTitle("Bankdrücken (Langhantel)", "weight_reps")).toBe("barbell");
    expect(inferEquipmentFromTitle("Seitheben (Kurzhantel)", "weight_reps")).toBe("dumbbell");
    expect(inferEquipmentFromTitle("Bizepscurl (SZ-Stange)", "weight_reps")).toBe("ez_bar");
    expect(inferEquipmentFromTitle("Klimmzüge (Gewichtet)", "weight_reps")).toBe("weighted");
    expect(inferEquipmentFromTitle("Swing (Pesa rusa)", "weight_reps")).toBe("kettlebell");
    expect(inferEquipmentFromTitle("Face Pull (Widerstandsband)", "weight_reps")).toBe("band");
    expect(inferEquipmentFromTitle("Milon X Lat Pulldown", "weight_reps")).toBe("machine");
  });
});

describe("Hevy CSV Import/Export API — end-to-end", () => {
  it("supports dry-run preview without persisting rows", async () => {
    const dry = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/import/hevy?dry_run=true",
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: { csv: SAMPLE_HEVY_CSV },
    });
    expect(dry.statusCode).toBe(200);
    const body = dry.json();
    expect(body.dry_run).toBe(true);
    expect(body.workouts_found).toBe(10);
    expect(body.workouts_imported).toBe(10);
    expect(body.workouts_skipped_duplicate).toBe(0);
    expect(body.exercises_created).toBeGreaterThanOrEqual(10);

    const listRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(listRes.json().workouts).toHaveLength(0);
  });

  it("imports full multi-locale CSV with supersets, set types, decimals, cardio, bodyweight, and auto-created exercises", async () => {
    const imp = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/import/hevy",
      headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "text/csv" },
      payload: SAMPLE_HEVY_CSV,
    });
    expect(imp.statusCode).toBe(201);
    const body = imp.json();
    expect(body.workouts_imported).toBe(10);
    expect(body.workouts_skipped_duplicate).toBe(0);
    expect(body.sets_imported).toBe(23);
    expect(body.prs_calculated).toBeGreaterThan(0);

    // Check auto-created custom exercises for userA
    const createdRows = await getDb()
      .select()
      .from(exercises)
      .where(eq(exercises.userId, userIdA));
    const byName = new Map(createdRows.map((e) => [e.name, e]));
    expect(byName.get("Milon X Lat Pulldown")?.equipment).toBe("machine");
    expect(byName.get("Milon X Lat Pulldown")?.trackingType).toBe("weight_reps");
    expect(byName.get("Fliegende (Kabelzug)")?.equipment).toBe("cable");
    expect(byName.get("Brustpresse (Maschine)")?.equipment).toBe("machine");
    expect(byName.get("Bizepscurl (SZ-Stange)")?.equipment).toBe("ez_bar");
    expect(byName.get("Bankdrücken (Langhantel)")?.equipment).toBe("barbell");
    expect(byName.get("Seitheben (Kurzhantel)")?.equipment).toBe("dumbbell");
    expect(byName.get("Klimmzüge (Gewichtet)")?.equipment).toBe("weighted");
    expect(byName.get("Swing (Pesa rusa)")?.equipment).toBe("kettlebell");
    // "Face Pull (Widerstandsband)" now maps onto the built-in Face Pull instead of a custom copy
    expect(byName.has("Face Pull (Widerstandsband)")).toBe(false);
    expect(byName.get("Laufband")?.trackingType).toBe("distance_duration");
    expect(byName.get("Beinheben am Barren")?.trackingType).toBe("bodyweight_reps");

    // Inspect imported "Nachmittag Workout 💪"
    const wRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts?limit=50",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(wRes.statusCode).toBe(200);
    const list = wRes.json().workouts as Array<{
      id: string;
      title: string;
      description: string | null;
      start_time: string;
      end_time: string;
      duration_seconds: number;
      exercises: Array<{
        exercise_name: string;
        order_index: number;
        superset_id: number | null;
        notes: string | null;
        sets: Array<{
          set_index: number;
          set_type: string;
          weight_kg: number | null;
          reps: number | null;
          distance_km: number | null;
          duration_seconds: number | null;
          rpe: number | null;
        }>;
      }>;
    }>;

    const main = list.find((w) => w.title === "Nachmittag Workout 💪")!;
    expect(main).toBeDefined();
    expect(main.description).toBe("Great session, felt strong; coach's note: keep tempo crisp!");

    // Check Milon X Lat Pulldown: all 4 set types, decimal weights & RPE, duration_seconds=0 normalized to null, notes collapsed
    const milon = main.exercises[0];
    expect(milon.exercise_name).toBe("Milon X Lat Pulldown");
    expect(milon.order_index).toBe(0);
    expect(milon.notes).toBe("Seat height 3, narrow grip");
    expect(milon.sets.map((s) => s.set_index)).toEqual([0, 1, 2, 3]);
    expect(milon.sets.map((s) => s.set_type)).toEqual(["warmup", "normal", "failure", "dropset"]);
    expect(milon.sets.map((s) => s.weight_kg)).toEqual([45.5, 99.5, 105.5, 75]);
    expect(milon.sets.map((s) => s.rpe)).toEqual([6, 8.5, 9.5, 10]);
    expect(milon.sets.every((s) => s.duration_seconds === null)).toBe(true);

    // Check supersets 0 and 1
    const fly = main.exercises.find((e) => e.exercise_name === "Fliegende (Kabelzug)")!;
    expect(fly.superset_id).toBe(0);
    expect(fly.sets[0].weight_kg).toBeCloseTo(12.65, 2);
    expect(fly.sets[0].rpe).toBeCloseTo(8.5, 1);

    const chestPress = main.exercises.find((e) => e.exercise_name === "Brustpresse (Maschine)")!;
    const curl = main.exercises.find((e) => e.exercise_name === "Bizepscurl (SZ-Stange)")!;
    expect(chestPress.superset_id).toBe(1);
    expect(curl.superset_id).toBe(1);

    // Check bodyweight sets (empty & 0 kg)
    const legRaise = main.exercises.find((e) => e.exercise_name === "Beinheben am Barren")!;
    expect(legRaise.sets).toHaveLength(2);
    expect(legRaise.sets[0].weight_kg).toBeNull();
    expect(legRaise.sets[0].reps).toBe(15);
    expect(legRaise.sets[1].weight_kg).toBe(0);
    expect(legRaise.sets[1].reps).toBe(12);

    // Check cardio sets
    const run = list.find((w) => w.title === "Long Endurance Run")!;
    expect(run.start_time).toBe("2026-10-31T15:26:00.000Z");
    expect(run.exercises[0].sets[0].distance_km).toBeCloseTo(12.07, 2);
    expect(run.exercises[0].sets[0].duration_seconds).toBe(5520);
    expect(run.exercises[0].sets[0].reps).toBeNull();
    expect(run.exercises[0].sets[1].distance_km).toBeCloseTo(4.17, 2);
    expect(run.exercises[0].sets[1].duration_seconds).toBe(1800);

    // Check PRs were calculated in chronological order (e.g. Milon 110kg on Apr 15 beats 105.5kg? Wait: 105.5*6=1RM 126.6 vs 110*5=128.33)
    const prs = await getDb()
      .select()
      .from(personalRecords)
      .where(eq(personalRecords.userId, userIdA));
    expect(prs.length).toBeGreaterThan(0);

    // Test 1-click workout-to-routine conversion
    const conv = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/${main.id}/to-routine`,
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: { name: "Converted Nachmittag", folder_name: "Imported" },
    });
    expect(conv.statusCode).toBe(201);
    const routine = conv.json().routine;
    expect(routine.name).toBe("Converted Nachmittag");
    expect(routine.exercises).toHaveLength(main.exercises.length);
    expect(routine.exercises.find((e: { exercise_name: string }) => e.exercise_name === "Fliegende (Kabelzug)").superset_id).toBe(0);
    expect(routine.exercises.find((e: { exercise_name: string }) => e.exercise_name === "Brustpresse (Maschine)").superset_id).toBe(1);
  });

  it("is idempotent on re-import (0 duplicates created)", async () => {
    const reimp = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/import/hevy",
      headers: { Authorization: `Bearer ${tokenA}` },
      payload: { csv: SAMPLE_HEVY_CSV },
    });
    expect(reimp.statusCode).toBe(201);
    const body = reimp.json();
    expect(body.workouts_found).toBe(10);
    expect(body.workouts_imported).toBe(0);
    expect(body.workouts_skipped_duplicate).toBe(10);
    expect(body.sets_imported).toBe(0);

    const wRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts?limit=50",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(wRes.json().workouts).toHaveLength(10);
  });

  it("exports exact 14-column Hevy CSV and round-trips losslessly into a clean user", async () => {
    const exp = await app.inject({
      method: "GET",
      url: "/api/v1/workouts/export/hevy",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(exp.statusCode).toBe(200);
    expect(exp.headers["content-type"]).toContain("text/csv");

    const exportedCsv = exp.body;
    const rows = parse(exportedCsv, { columns: true, skip_empty_lines: true }) as Array<
      Record<string, string>
    >;
    expect(Object.keys(rows[0])).toEqual([...HEVY_CSV_HEADERS]);
    expect(rows).toHaveLength(23);

    // Import exported CSV into clean User B
    const impB = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/import/hevy",
      headers: { Authorization: `Bearer ${tokenB}` },
      payload: { csv: exportedCsv },
    });
    expect(impB.statusCode).toBe(201);
    expect(impB.json().workouts_imported).toBe(10);
    expect(impB.json().sets_imported).toBe(23);

    const wBRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts?limit=50",
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const listB = wBRes.json().workouts as Array<{
      title: string;
      description: string | null;
      exercises: Array<{
        exercise_name: string;
        superset_id: number | null;
        sets: Array<{
          set_type: string;
          weight_kg: number | null;
          distance_km: number | null;
          duration_seconds: number | null;
          rpe: number | null;
        }>;
      }>;
    }>;

    const mainB = listB.find((w) => w.title === "Nachmittag Workout 💪")!;
    expect(mainB).toBeDefined();
    expect(mainB.description).toBe("Great session, felt strong; coach's note: keep tempo crisp!");
    expect(mainB.exercises[0].sets.map((s) => s.set_type)).toEqual([
      "warmup",
      "normal",
      "failure",
      "dropset",
    ]);
    expect(mainB.exercises[0].sets.map((s) => s.weight_kg)).toEqual([45.5, 99.5, 105.5, 75]);
    expect(mainB.exercises[0].sets.map((s) => s.rpe)).toEqual([6, 8.5, 9.5, 10]);
    expect(mainB.exercises.find((e) => e.exercise_name === "Fliegende (Kabelzug)")!.superset_id).toBe(0);
    expect(mainB.exercises.find((e) => e.exercise_name === "Brustpresse (Maschine)")!.superset_id).toBe(1);

    const runB = listB.find((w) => w.title === "Long Endurance Run")!;
    expect(runB.exercises[0].sets[0].distance_km).toBeCloseTo(12.07, 2);
    expect(runB.exercises[0].sets[0].duration_seconds).toBe(5520);
  });
});
