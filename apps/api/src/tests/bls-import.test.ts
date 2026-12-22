import { afterAll, beforeAll, describe, expect, it } from "vitest";
import AdmZip from "adm-zip";
import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { getDb, closeDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { foods } from "../db/schema.js";
import { getBlsInfo, importBlsArchive } from "../services/bls-import.js";
import { searchLocalFoods } from "../services/food-providers.js";

async function fixtureZip(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Daten");
  ws.addRow(["BLS Version 4.0 - Titel"]);
  ws.addRow([
    "BLS Code",
    "Lebensmittelbezeichnung",
    "Food name",
    "ENERCC Energie (Kilokalorien) [kcal/100g]",
    "ENERCC Datenherkunft",
    "ENERCC Referenz",
    "PROT625 Protein [g/100g]",
    "CHO Kohlenhydrate [g/100g]",
    "FAT Fett [g/100g]",
    "FIBT Ballaststoffe [g/100g]",
    "SUGAR Zucker [g/100g]",
    "NA Natrium [mg/100g]",
  ]);
  ws.addRow(["E110000", "Hühnerei Vollei roh", "Chicken egg whole raw", 137, "x", "y", 12.4, 0.3, 9.3, 0, 0.3, 129]);
  ws.addRow(["B100000", "Roggenbrot", "Rye bread", 220, "x", "y", 6.5, "42,1", 1.2, 6.5, 2.1, 480]);
  ws.addRow(["X999999", "Leer", "Empty", null, "", "", null, null, null, null, null, null]);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  const zip = new AdmZip();
  zip.addFile("BLS_4_0_2025_DE.xlsx", xlsx);
  zip.addFile("BLS_Komponenten.xlsx", Buffer.from("tiny"));
  return zip.toBuffer();
}

describe("BLS import", () => {
  beforeAll(async () => {
    await runMigrations();
  });
  afterAll(async () => {
    await getDb().delete(foods).where(eq(foods.source, "bls"));
    await closeDb();
  });

  it("imports foods from a release archive and makes them searchable", async () => {
    await importBlsArchive(await fixtureZip(), "BLS_4_0_2025_DE.zip");
    const info = await getBlsInfo();
    expect(info.status.state).toBe("done");
    expect(info.food_count).toBe(2);
    expect(info.version).toBe("4.0 (2025)");

    const db = getDb();
    const [{ id }] = await db.select({ id: foods.id }).from(foods).where(eq(foods.externalId, "E110000"));
    expect(id).toBeTruthy();
    const egg = (await searchLocalFoods(db, "00000000-0000-0000-0000-000000000000", "Hühnerei")).find(
      (f) => f.source === "bls"
    );
    expect(egg?.caloriesKcal).toBe(137);
    expect(egg?.proteinG).toBe(12.4);
    expect(egg?.name).toBe("Hühnerei Vollei roh (Chicken egg whole raw)");
    const bread = (await db.select().from(foods).where(eq(foods.externalId, "B100000")))[0];
    expect(bread.carbsG).toBe(42.1);
    expect(bread.sodiumMg).toBe(480);

    // Re-import updates instead of duplicating
    await importBlsArchive(await fixtureZip(), "BLS_4_0_2025_DE.zip");
    expect((await getBlsInfo()).food_count).toBe(2);
    expect((await getBlsInfo()).status.updated).toBe(2);
  });
});
