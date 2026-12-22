import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import ExcelJS from "exceljs";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { foods, serverSettings } from "../db/schema.js";

/**
 * Import of the German Federal Food Code (Bundeslebensmittelschlüssel, BLS) published by the
 * Max Rubner-Institut, https://blsdb.de, licensed CC BY 4.0. The release is a ZIP of XLSX
 * files. The main sheet holds the BLS code, German and English name, then three columns per
 * nutrient (value, origin, reference). Only the value columns ("<CODE> <name> [<unit>/100g]")
 * are used, per 100 g. Foods are upserted into `foods` (source "bls", shared by all users).
 */

export const BLS_OFFICIAL_URL = "https://blsdb.de/assets/uploads/BLS_4_0_2025_DE.zip";
const SETTINGS_KEY = "food_import_bls";
const MAX_ARCHIVE_BYTES = 80 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const BATCH = 200;

export interface BlsImportStatus {
  state: "idle" | "running" | "done" | "error";
  phase: "download" | "parse" | "save" | null;
  processed: number;
  total: number;
  imported: number;
  updated: number;
  skipped: number;
  version: string | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface BlsInfo {
  source: "bls";
  name: string;
  license: string;
  attribution: string;
  url: string;
  food_count: number;
  version: string | null;
  last_imported_at: string | null;
  status: BlsImportStatus;
}

const idle = (): BlsImportStatus => ({
  state: "idle",
  phase: null,
  processed: 0,
  total: 0,
  imported: 0,
  updated: 0,
  skipped: 0,
  version: null,
  error: null,
  started_at: null,
  finished_at: null,
});

let status: BlsImportStatus = idle();

export function getBlsStatus(): BlsImportStatus {
  return status;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    const o = v as { richText?: Array<{ text: string }>; text?: unknown; result?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result).trim();
  }
  return String(v).trim();
}

function cellNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = cellText(v).replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// BLS (EuroFIR) component codes behind the fields Anvil tracks
const CODES = {
  kcal: ["ENERCC"],
  protein: ["PROT625", "PROT"],
  carbs: ["CHO", "CHOAVL"],
  fat: ["FAT"],
  fiber: ["FIBT"],
  sugar: ["SUGAR"],
  sodium: ["NA"],
} as const;

const VALUE_HEADER = /^(\S+)\s+(.+?)\s*\[([^\]]+?)\s*\/\s*100\s*g\]$/i;

export interface ParsedBlsFood {
  code: string;
  nameDe: string;
  nameEn: string;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
}

function roundTo(n: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/** Streams the main sheet of one XLSX file and calls `onFood` for each usable food row. */
export async function parseBlsWorkbook(
  filePath: string,
  onFood: (f: ParsedBlsFood) => Promise<void> | void
): Promise<{ rows: number }> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(filePath, {
    entries: "emit",
    sharedStrings: "cache",
    styles: "ignore",
    hyperlinks: "ignore",
    worksheets: "emit",
  });
  let rows = 0;
  let sheetIndex = 0;
  for await (const sheet of reader) {
    sheetIndex++;
    if (sheetIndex > 1) {
      // Only the first worksheet holds foods; drain the rest
      for await (const _ of sheet as AsyncIterable<unknown>) void _;
      continue;
    }
    let codeCol = 1;
    let deCol = 2;
    let enCol = 3;
    const valueCols = new Map<string, { col: number; unit: string }>();
    let headerSeen = false;
    for await (const row of sheet as AsyncIterable<ExcelJS.Row>) {
      const values = row.values as unknown[];
      if (!headerSeen) {
        const labels = values.map((v) => cellText(v));
        if (!labels.some((l) => VALUE_HEADER.test(l))) continue; // title rows above the header
        headerSeen = true;
        labels.forEach((l, i) => {
          const low = l.toLowerCase();
          if (i === 0) return;
          if (low.includes("bls") && low.includes("code")) codeCol = i;
          else if (low.includes("lebensmittel") || low.includes("food name (de")) deCol = i;
          else if (low.includes("food name") && !low.includes("lebensmittel")) enCol = i;
          const m = VALUE_HEADER.exec(l);
          if (m) valueCols.set(m[1].toUpperCase(), { col: i, unit: m[3].toLowerCase() });
        });
        continue;
      }
      const code = cellText(values[codeCol]);
      if (!code) continue;
      const pick = (codes: readonly string[]): number | null => {
        for (const c of codes) {
          const def = valueCols.get(c);
          if (!def) continue;
          const n = cellNumber(values[def.col]);
          if (n !== null && n >= 0) return def.unit === "g" && c === "NA" ? n * 1000 : n;
        }
        return null;
      };
      const kcal = pick(CODES.kcal);
      const protein = pick(CODES.protein);
      const carbs = pick(CODES.carbs);
      const fat = pick(CODES.fat);
      rows++;
      if (kcal === null && protein === null && carbs === null && fat === null) continue;
      const nameDe = cellText(values[deCol]);
      const nameEn = cellText(values[enCol]);
      if (!nameDe && !nameEn) continue;
      await onFood({
        code,
        nameDe,
        nameEn,
        caloriesKcal: roundTo(kcal ?? (protein ?? 0) * 4 + (carbs ?? 0) * 4 + (fat ?? 0) * 9, 1),
        proteinG: roundTo(protein ?? 0),
        carbsG: roundTo(carbs ?? 0),
        fatG: roundTo(fat ?? 0),
        fiberG: roundTo(pick(CODES.fiber) ?? 0),
        sugarG: roundTo(pick(CODES.sugar) ?? 0),
        sodiumMg: roundTo(pick(CODES.sodium) ?? 0),
      });
    }
  }
  return { rows };
}

function versionFromName(name: string): string {
  const v = /bls[_-]?(\d{1,2}(?:[_-]\d{1,2})?)/i.exec(name)?.[1]?.replace(/[_-]/g, ".") ?? "4.0";
  const y = /(?:19|20)\d{2}/.exec(name)?.[0];
  return y ? `${v} (${y})` : v;
}

export function foodName(f: Pick<ParsedBlsFood, "nameDe" | "nameEn">): string {
  const de = f.nameDe.replace(/\s+/g, " ").trim();
  const en = f.nameEn.replace(/\s+/g, " ").trim();
  if (de && en && de.toLowerCase() !== en.toLowerCase()) return `${de} (${en})`.slice(0, 240);
  return (de || en).slice(0, 240);
}

async function saveBatch(batch: ParsedBlsFood[], counters: { imported: number; updated: number }) {
  if (batch.length === 0) return;
  const db = getDb();
  const result = await db
    .insert(foods)
    .values(
      batch.map((f) => ({
        userId: null,
        source: "bls" as const,
        externalId: f.code,
        name: foodName(f),
        brand: "BLS",
        servingSize: 100,
        servingUnit: "g",
        caloriesKcal: f.caloriesKcal,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        fiberG: f.fiberG,
        sugarG: f.sugarG,
        sodiumMg: f.sodiumMg,
        category: "BLS",
        cachedAt: new Date(),
      }))
    )
    .onConflictDoUpdate({
      target: [foods.source, foods.externalId],
      targetWhere: sql`${foods.externalId} IS NOT NULL`,
      set: {
        name: sql`excluded.name`,
        caloriesKcal: sql`excluded.calories_kcal`,
        proteinG: sql`excluded.protein_g`,
        carbsG: sql`excluded.carbs_g`,
        fatG: sql`excluded.fat_g`,
        fiberG: sql`excluded.fiber_g`,
        sugarG: sql`excluded.sugar_g`,
        sodiumMg: sql`excluded.sodium_mg`,
        cachedAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  for (const r of result) (r.inserted ? counters.imported++ : counters.updated++);
}

/** Reads the ZIP (or a bare XLSX) from `archive`, imports every food and records the release. */
export async function importBlsArchive(archive: Buffer, sourceName = "BLS_4_0_2025_DE.zip"): Promise<void> {
  if (status.state === "running") throw new Error("A BLS import is already running.");
  status = { ...idle(), state: "running", phase: "parse", started_at: new Date().toISOString() };
  await runImport(archive, sourceName);
}

async function runImport(archive: Buffer, sourceName: string): Promise<void> {
  status.phase = "parse";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "anvil-bls-"));
  try {
    let xlsxPath: string;
    let version = versionFromName(sourceName);
    if (archive.subarray(0, 2).toString("latin1") === "PK" && !sourceName.toLowerCase().endsWith(".xlsx")) {
      const zip = new AdmZip(archive);
      const candidates = zip
        .getEntries()
        .filter((e) => !e.isDirectory && /\.xlsx$/i.test(e.entryName) && !e.entryName.startsWith("__MACOSX"));
      if (candidates.length === 0) throw new Error("The archive contains no XLSX file.");
      // The main data sheet is by far the largest workbook in the release
      const main = candidates.sort((a, b) => b.header.size - a.header.size)[0];
      version = versionFromName(main.entryName) !== "4.0" ? versionFromName(main.entryName) : version;
      xlsxPath = path.join(tmpDir, `${randomUUID()}.xlsx`);
      fs.writeFileSync(xlsxPath, main.getData());
    } else {
      xlsxPath = path.join(tmpDir, `${randomUUID()}.xlsx`);
      fs.writeFileSync(xlsxPath, archive);
    }
    status.version = version;

    const counters = { imported: 0, updated: 0 };
    let batch: ParsedBlsFood[] = [];
    const seen = new Set<string>();
    const { rows } = await parseBlsWorkbook(xlsxPath, async (f) => {
      if (seen.has(f.code)) return;
      seen.add(f.code);
      batch.push(f);
      status.phase = "save";
      status.processed++;
      if (batch.length >= BATCH) {
        const b = batch;
        batch = [];
        await saveBatch(b, counters);
        status.imported = counters.imported;
        status.updated = counters.updated;
      }
    });
    await saveBatch(batch, counters);
    if (seen.size === 0) throw new Error("No foods found. This does not look like a BLS data file.");
    status.imported = counters.imported;
    status.updated = counters.updated;
    status.skipped = Math.max(0, rows - seen.size);
    status.total = seen.size;
    status.state = "done";
    status.phase = null;
    status.finished_at = new Date().toISOString();
    await getDb()
      .insert(serverSettings)
      .values({
        key: SETTINGS_KEY,
        value: { version, imported_at: status.finished_at, food_count: seen.size },
      })
      .onConflictDoUpdate({
        target: serverSettings.key,
        set: {
          value: { version, imported_at: status.finished_at, food_count: seen.size },
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    status.state = "error";
    status.error = err instanceof Error ? err.message : "Import failed";
    status.finished_at = new Date().toISOString();
    throw err;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function downloadBlsArchive(url = BLS_OFFICIAL_URL): Promise<Buffer> {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new Error("BLS archives can only be downloaded over https.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: "follow" });
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_ARCHIVE_BYTES) throw new Error("The archive is larger than expected.");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_ARCHIVE_BYTES) throw new Error("The archive is larger than expected.");
    return buf;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw new Error("The download timed out.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Fire-and-forget: download then import; progress is read through getBlsStatus(). */
export function startBlsImport(opts: { url?: string; archive?: Buffer; name?: string }): void {
  if (status.state === "running") throw new Error("A BLS import is already running.");
  status = { ...idle(), state: "running", phase: opts.archive ? "parse" : "download", started_at: new Date().toISOString() };
  void (async () => {
    try {
      const buf = opts.archive ?? (await downloadBlsArchive(opts.url));
      await runImport(
        buf,
        opts.name ?? (opts.url ? path.basename(new URL(opts.url).pathname) : "BLS_4_0_2025_DE.zip")
      );
    } catch (err) {
      status.state = "error";
      status.error = err instanceof Error ? err.message : "Import failed";
      status.finished_at = new Date().toISOString();
    }
  })();
}

export async function getBlsInfo(): Promise<BlsInfo> {
  const db = getDb();
  const [row] = await db.select().from(serverSettings).where(eq(serverSettings.key, SETTINGS_KEY)).limit(1);
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(foods)
    .where(eq(foods.source, "bls"));
  const v = (row?.value ?? {}) as { version?: string; imported_at?: string };
  return {
    source: "bls",
    name: "Bundeslebensmittelschlüssel (BLS 4.0)",
    license: "CC BY 4.0",
    attribution:
      "Contains data from: Max Rubner-Institut: Bundeslebensmittelschlüssel (BLS), Deutsche Nährstoffdatenbank, Karlsruhe, licensed under CC BY 4.0. Imported and reformatted by Anvil; the Max Rubner-Institut does not endorse Anvil.",
    url: "https://blsdb.de",
    food_count: count?.n ?? 0,
    version: v.version ?? null,
    last_imported_at: v.imported_at ?? null,
    status,
  };
}
