import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { foods } from "../db/schema.js";
import { getConfig } from "../config.js";
import { FOOD_REGIONS } from "@anvil/shared";

export interface NormalizedExternalFood {
  source: "openfoodfacts" | "usda" | "fatsecret" | "swissfood";
  externalId: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  servingSize: number;
  servingUnit: string;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
  imageUrl?: string | null;
  nutriscoreGrade?: string | null;
  ingredientsText?: string | null;
  servingLabel?: string | null;
  category?: string | null;
}

const FETCH_TIMEOUT_MS = 6500;
const USER_AGENT = "Anvil-Fitness/0.3 (self-hosted nutrition tracker)";
const OFF_FIELDS =
  "code,product_name,product_name_en,product_name_de,product_name_es,product_name_fr,product_name_it,product_name_pt,product_name_nl,product_name_pl,product_name_sv,brands,serving_quantity,serving_size,nutriments,image_front_url,image_front_small_url,image_url,nutriscore_grade,ingredients_text,ingredients_text_en,categories";

function num(val: unknown): number {
  const n = typeof val === "string" ? parseFloat(val) : typeof val === "number" ? val : 0;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

async function fetchJsonWithTimeout(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanHttpUrl(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function parseOffProduct(p: Record<string, unknown>, lc?: string): NormalizedExternalFood | null {
  const code = String(p.code ?? p._id ?? "").trim();
  const name = String(
    (lc && p[`product_name_${lc}`]) || p.product_name || p.product_name_en || ""
  ).trim();
  if (!code || !name) return null;

  const nutriments = (p.nutriments ?? {}) as Record<string, unknown>;
  const hasServing =
    nutriments["energy-kcal_serving"] !== undefined || nutriments["proteins_serving"] !== undefined;
  const kcal = hasServing
    ? num(nutriments["energy-kcal_serving"])
    : num(nutriments["energy-kcal_100g"] ?? nutriments["energy-kcal"]);
  const protein = hasServing
    ? num(nutriments["proteins_serving"])
    : num(nutriments["proteins_100g"]);
  const carbs = hasServing
    ? num(nutriments["carbohydrates_serving"])
    : num(nutriments["carbohydrates_100g"]);
  const fat = hasServing ? num(nutriments["fat_serving"]) : num(nutriments["fat_100g"]);
  const fiber = hasServing ? num(nutriments["fiber_serving"]) : num(nutriments["fiber_100g"]);
  const sugar = hasServing ? num(nutriments["sugars_serving"]) : num(nutriments["sugars_100g"]);
  // OpenFoodFacts reports sodium in grams; convert to mg
  const sodiumG = hasServing
    ? num(nutriments["sodium_serving"])
    : num(nutriments["sodium_100g"]);

  let servingSize = 100;
  let servingUnit = "g";
  if (hasServing && p.serving_quantity) {
    const parsedQty = num(p.serving_quantity);
    if (parsedQty > 0) servingSize = parsedQty;
  }

  const rawGrade = typeof p.nutriscore_grade === "string" ? p.nutriscore_grade.trim().toLowerCase() : "";
  const nutriscoreGrade = /^[a-e]$/.test(rawGrade) ? rawGrade : null;
  const rawIngredients = String(p.ingredients_text_en ?? p.ingredients_text ?? "").trim();
  const ingredientsText = rawIngredients ? rawIngredients.slice(0, 1500) : null;
  const servingLabel = p.serving_size ? String(p.serving_size).trim().slice(0, 80) || null : null;
  const rawCats = p.categories ? String(p.categories).split(",")[0].trim() : "";
  const category = rawCats ? rawCats.replace(/^[a-z]{2}:/i, "").trim().slice(0, 80) || null : null;

  return {
    source: "openfoodfacts",
    externalId: code,
    barcode: /^\d{6,14}$/.test(code) ? code : null,
    name: name.slice(0, 240),
    brand: p.brands ? String(p.brands).split(",")[0].trim().slice(0, 120) : null,
    servingSize,
    servingUnit,
    caloriesKcal: kcal,
    proteinG: protein,
    carbsG: carbs,
    fatG: fat,
    fiberG: fiber,
    sugarG: sugar,
    sodiumMg: Math.round(sodiumG * 1000 * 100) / 100,
    imageUrl:
      cleanHttpUrl(p.image_front_url) ??
      cleanHttpUrl(p.image_url) ??
      cleanHttpUrl(p.image_front_small_url),
    nutriscoreGrade,
    ingredientsText,
    servingLabel,
    category,
  };
}

function regionInfo(region: string | undefined) {
  const r = FOOD_REGIONS.find((x) => x.id === region);
  return r && r.id !== "world" ? { host: r.id, lc: r.lc } : { host: "world", lc: undefined };
}

async function searchOffHost(query: string, host: string, lc?: string, pageSize = 12) {
  const lcParam = lc ? `&lc=${lc}` : "";
  const url = `https://${host}.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
    query
  )}&search_simple=1&action=process&json=1&page_size=${pageSize}${lcParam}&fields=${OFF_FIELDS}`;
  const data = (await fetchJsonWithTimeout(url)) as { products?: Record<string, unknown>[] } | null;
  if (!data?.products || !Array.isArray(data.products)) return [];
  return data.products
    .map((p) => parseOffProduct(p, lc))
    .filter((item): item is NormalizedExternalFood => item !== null && item.name.length > 0);
}

/**
 * Open Food Facts search. With a region set, products sold in that country come first
 * (country sub-domain, localized names); worldwide results fill the remainder.
 */
/** Open Food Facts' newer full-text search service: much faster and more tolerant than cgi/search.pl. */
async function searchOffFast(query: string, lc?: string, pageSize = 20) {
  const langs = lc && lc !== "en" ? `${lc},en` : "en";
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
    query
  )}&page_size=${pageSize}&langs=${langs}&fields=${OFF_FIELDS}`;
  const data = (await fetchJsonWithTimeout(url)) as { hits?: Record<string, unknown>[] } | null;
  if (!data?.hits || !Array.isArray(data.hits)) return [];
  return data.hits
    .map((p) => parseOffProduct(p, lc))
    .filter((item): item is NormalizedExternalFood => item !== null && item.name.length > 0);
}

export async function searchOpenFoodFacts(
  query: string,
  region?: string
): Promise<NormalizedExternalFood[]> {
  const { host, lc } = regionInfo(region);
  const tasks: Promise<NormalizedExternalFood[]>[] = [searchOffFast(query, lc)];
  if (host === "world") {
    tasks.push(searchOffHost(query, "world"));
  } else {
    tasks.push(searchOffHost(query, host, lc, 12), searchOffHost(query, "world", lc, 8));
  }
  const settled = await Promise.allSettled(tasks);
  const seen = new Set<string>();
  return settled
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((i) => (seen.has(i.externalId) ? false : (seen.add(i.externalId), true)));
}

export async function lookupOpenFoodFactsBarcode(
  barcode: string,
  region?: string
): Promise<NormalizedExternalFood | null> {
  const clean = barcode.replace(/\D/g, "");
  if (!clean) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
    clean
  )}.json?fields=${OFF_FIELDS}`;
  const data = (await fetchJsonWithTimeout(url)) as { status?: number; product?: Record<string, unknown> } | null;
  if (!data || data.status !== 1 || !data.product) return null;
  return parseOffProduct({ ...data.product, code: data.product.code ?? clean }, regionInfo(region).lc);
}

export async function searchUsdaFoods(query: string, keyOverride?: string): Promise<NormalizedExternalFood[]> {
  const apiKey = keyOverride || getConfig().USDA_API_KEY || "DEMO_KEY";
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(
    apiKey
  )}&query=${encodeURIComponent(query)}&pageSize=12&dataType=Foundation,SR%20Legacy,Branded`;
  const data = (await fetchJsonWithTimeout(url)) as { foods?: Record<string, unknown>[] } | null;
  if (!data?.foods || !Array.isArray(data.foods)) return [];

  const results: NormalizedExternalFood[] = [];
  for (const item of data.foods) {
    const fdcId = String(item.fdcId ?? "").trim();
    const desc = String(item.description ?? "").trim();
    if (!fdcId || !desc) continue;

    const nutrients = (item.foodNutrients ?? []) as Array<{
      nutrientNumber?: string;
      nutrientName?: string;
      value?: number;
    }>;
    const findNutrient = (nums: string[], nameIncludes?: string) => {
      const hit = nutrients.find(
        (n) =>
          (n.nutrientNumber && nums.includes(n.nutrientNumber)) ||
          (nameIncludes && n.nutrientName?.toLowerCase().includes(nameIncludes))
      );
      return num(hit?.value);
    };

    const gtin = item.gtinUpc ? String(item.gtinUpc).replace(/\D/g, "") : "";
    const servingSize = num(item.servingSize) > 0 ? num(item.servingSize) : 100;
    const servingUnit = item.servingSizeUnit ? String(item.servingSizeUnit).toLowerCase() : "g";

    results.push({
      source: "usda",
      externalId: fdcId,
      barcode: gtin.length >= 6 ? gtin : null,
      name: desc.slice(0, 240),
      brand: item.brandOwner ? String(item.brandOwner).slice(0, 120) : "USDA",
      servingSize: Math.min(servingSize, 5000),
      servingUnit: servingUnit.slice(0, 20),
      caloriesKcal: findNutrient(["208", "1008"], "energy"),
      proteinG: findNutrient(["203", "1003"], "protein"),
      carbsG: findNutrient(["205", "1005"], "carbohydrate"),
      fatG: findNutrient(["204", "1004"], "total lipid"),
      fiberG: findNutrient(["291", "1079"], "fiber"),
      sugarG: findNutrient(["269", "2000"], "sugars, total"),
      sodiumMg: findNutrient(["307", "1093"], "sodium"),
    });
  }
  return results;
}

export async function cacheExternalFoods(
  db: Database,
  items: NormalizedExternalFood[]
) {
  const saved = [];
  for (const item of items) {
    const [row] = await db
      .insert(foods)
      .values({
        userId: null,
        source: item.source,
        externalId: item.externalId,
        barcode: item.barcode,
        name: item.name,
        brand: item.brand,
        servingSize: item.servingSize,
        servingUnit: item.servingUnit,
        caloriesKcal: item.caloriesKcal,
        proteinG: item.proteinG,
        carbsG: item.carbsG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        sugarG: item.sugarG,
        sodiumMg: item.sodiumMg,
        imageUrl: item.imageUrl ?? null,
        nutriscoreGrade: item.nutriscoreGrade ?? null,
        ingredientsText: item.ingredientsText ?? null,
        servingLabel: item.servingLabel ?? null,
        category: item.category ?? null,
        cachedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [foods.source, foods.externalId],
        targetWhere: sql`${foods.externalId} IS NOT NULL`,
        set: {
          name: item.name,
          brand: item.brand,
          caloriesKcal: item.caloriesKcal,
          proteinG: item.proteinG,
          carbsG: item.carbsG,
          fatG: item.fatG,
          fiberG: item.fiberG,
          sugarG: item.sugarG,
          sodiumMg: item.sodiumMg,
          imageUrl: item.imageUrl ? item.imageUrl : sql`${foods.imageUrl}`,
          nutriscoreGrade: item.nutriscoreGrade ? item.nutriscoreGrade : sql`${foods.nutriscoreGrade}`,
          ingredientsText: item.ingredientsText ? item.ingredientsText : sql`${foods.ingredientsText}`,
          servingLabel: item.servingLabel ? item.servingLabel : sql`${foods.servingLabel}`,
          category: item.category ? item.category : sql`${foods.category}`,
          cachedAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (row) saved.push(row);
  }
  return saved;
}

const SEARCH_SYNONYMS: Record<string, string[]> = {
  ei: ["egg"],
  eier: ["egg", "ei"],
  huhn: ["chicken", "hühn"],
  haehnchen: ["chicken", "hähnchen"],
  hahnchen: ["chicken", "hähnchen"],
  pute: ["turkey", "puten"],
  rind: ["beef"],
  schwein: ["pork"],
  milch: ["milk"],
  kase: ["cheese", "käse"],
  kaese: ["cheese", "käse"],
  brot: ["bread"],
  nudeln: ["pasta"],
  kartoffel: ["potato"],
  kartoffeln: ["potato"],
  apfel: ["apple"],
  erdbeere: ["strawberr"],
  fisch: ["fish"],
  reis: ["rice"],
  egg: ["ei", "hühnerei"],
  eggs: ["ei", "hühnerei"],
  chicken: ["hähnchen", "huhn", "hühn"],
  cheese: ["käse"],
  bread: ["brot"],
};

/** All spellings of a search token: raw, umlaut transliterations and a few EN/DE synonyms. */
export function searchVariants(token: string): string[] {
  const t = token.toLowerCase();
  const out = new Set<string>([t]);
  const fold = t.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss");
  const digraph = t.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  out.add(digraph);
  if (fold !== t) out.add(fold);
  // ue/oe/ae typed instead of umlauts, and plain u/o/a typed for umlauts
  if (/ae|oe|ue/.test(t)) out.add(t.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü"));
  const umlautOnce = (x: string) => {
    const r: string[] = [];
    if (x.includes("u")) r.push(x.replace(/u/g, "ü"));
    if (x.includes("o")) r.push(x.replace(/o/g, "ö"));
    if (x.includes("a")) r.push(x.replace(/a/g, "ä"));
    return r;
  };
  if (t.length >= 4 && !/[äöüß]/.test(t)) {
    // "huhnerei" -> "hühnerei"; only the first vowel that yields a match matters, SQL ilike decides
    const first = t.match(/[uoa]/);
    if (first) {
      const i = t.search(/[uoa]/);
      const map: Record<string, string> = { u: "ü", o: "ö", a: "ä" };
      out.add(t.slice(0, i) + map[first[0]] + t.slice(i + 1));
    }
    for (const v of umlautOnce(t)) out.add(v);
  }
  for (const key of [t, fold, digraph]) for (const syn of SEARCH_SYNONYMS[key] ?? []) out.add(syn);
  return [...out].filter((v) => v.length > 0).slice(0, 10);
}

export async function searchLocalFoods(
  db: Database,
  userId: string,
  query: string,
  sourceFilter?: string
) {
  const conditions = [or(eq(foods.userId, userId), isNull(foods.userId))];
  const q = query.trim();
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 6);
    const perToken = tokens.map((tok) => {
      const likes = searchVariants(tok).flatMap((v) => [
        ilike(foods.name, `%${v}%`),
        ilike(foods.brand, `%${v}%`),
      ]);
      return or(...likes);
    });
    conditions.push(or(and(...perToken), eq(foods.barcode, q)));
  }
  if (sourceFilter && sourceFilter !== "all") {
    if (sourceFilter === "custom") {
      conditions.push(eq(foods.source, "custom"));
    } else if (sourceFilter === "openfoodfacts") {
      conditions.push(eq(foods.source, "openfoodfacts"));
    } else if (sourceFilter === "usda") {
      conditions.push(eq(foods.source, "usda"));
    } else if (sourceFilter === "community") {
      conditions.push(eq(foods.source, "community"));
    } else if (sourceFilter === "bls" || sourceFilter === "fatsecret" || sourceFilter === "swissfood") {
      conditions.push(eq(foods.source, sourceFilter));
    }
  }
  const first = q ? searchVariants(q.split(/\s+/)[0]) : [];
  const startsWith = first.length
    ? sql`(${sql.join(first.map((v) => sql`${foods.name} ILIKE ${v + "%"}`), sql` OR `)})`
    : sql`false`;
  return db
    .select()
    .from(foods)
    .where(and(...conditions))
    .orderBy(
      desc(sql`(${foods.isFavorite} OR EXISTS (SELECT 1 FROM food_favorites ff WHERE ff.food_id = "foods"."id" AND ff.user_id = ${userId}))`),
      desc(startsWith), sql`length(${foods.name})`, desc(foods.updatedAt))
    .limit(60);
}


// ── Swiss Food Composition Database (BLV, free, no key) ───────────────────────
const SWISS_BASE =
  "https://api.webapp.prod.blv.foodcase-services.com/BLV_WebApp_WS/webresources/BLV-api";

export async function searchSwissFoods(query: string, lc = "de"): Promise<NormalizedExternalFood[]> {
  const lang = ["en", "de", "fr", "it"].includes(lc) ? lc : "en";
  const list = (await fetchJsonWithTimeout(
    `${SWISS_BASE}/foods?${new URLSearchParams({ search: query, limit: "8", offset: "0", lang })}`
  )) as Array<{ id?: number; foodName?: string }> | null;
  if (!Array.isArray(list)) return [];
  const details = await Promise.all(
    list.slice(0, 8).map(async (item) => {
      if (item.id === undefined || !item.foodName) return null;
      const d = (await fetchJsonWithTimeout(`${SWISS_BASE}/food/${item.id}?lang=${lang}`)) as {
        id?: number;
        name?: string;
        values?: Array<{ value?: number; component?: { code?: string } }>;
      } | null;
      if (!d?.values) return null;
      const byCode = new Map<string, number>();
      for (const v of d.values) if (v.component?.code && typeof v.value === "number") byCode.set(v.component.code, v.value);
      const pick = (...codes: string[]) => {
        for (const c of codes) if (byCode.has(c)) return byCode.get(c)!;
        return 0;
      };
      const kcal = pick("ENERCC");
      const protein = pick("PROT625");
      const carbs = pick("CHO");
      const fat = pick("FAT");
      if (kcal === 0 && protein === 0 && carbs === 0 && fat === 0) return null;
      const food: NormalizedExternalFood = {
        source: "swissfood",
        externalId: String(item.id),
        barcode: null,
        name: (d.name || item.foodName).slice(0, 240),
        brand: "Swiss Food DB",
        servingSize: 100,
        servingUnit: "g",
        caloriesKcal: Math.round(kcal),
        proteinG: num(protein),
        carbsG: num(carbs),
        fatG: num(fat),
        fiberG: num(pick("FIBT")),
        sugarG: num(pick("SUGAR")),
        sodiumMg: num(pick("NA")),
        category: "Swiss Food DB",
      };
      return food;
    })
  );
  return details.filter((x): x is NormalizedExternalFood => x !== null);
}

// ── FatSecret (needs admin-provided client id/secret) ─────────────────────────
let fsToken: { key: string; token: string; expires: number } | null = null;

async function fatSecretToken(clientId: string, clientSecret: string): Promise<string | null> {
  const key = `${clientId}:${clientSecret.length}`;
  if (fsToken && fsToken.key === key && fsToken.expires > Date.now() + 60_000) return fsToken.token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch("https://oauth.fatsecret.com/connect/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials&scope=basic",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    fsToken = { key, token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
    return data.access_token;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Parses FatSecret's "Per 100g - Calories: 52kcal | Fat: 0.17g | Carbs: 13.81g | Protein: 0.26g". */
export function parseFatSecretDescription(desc: string) {
  const m = /^Per\s+(.+?)\s+-\s+(.*)$/i.exec(desc.trim());
  if (!m) return null;
  const grab = (label: string) => {
    const r = new RegExp(`${label}:\\s*([\\d.]+)`, "i").exec(m[2]);
    return r ? parseFloat(r[1]) : 0;
  };
  const portion = /^([\d.]+)\s*(g|ml)$/i.exec(m[1].replace(/\s+/g, ""));
  return {
    servingSize: portion ? parseFloat(portion[1]) : 1,
    servingUnit: portion ? portion[2].toLowerCase() : "serving",
    servingLabel: portion ? null : m[1].slice(0, 80),
    kcal: grab("Calories"),
    fat: grab("Fat"),
    carbs: grab("Carbs"),
    protein: grab("Protein"),
  };
}

export async function searchFatSecret(
  query: string,
  clientId: string,
  clientSecret: string
): Promise<NormalizedExternalFood[]> {
  const token = await fatSecretToken(clientId, clientSecret);
  if (!token) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://platform.fatsecret.com/rest/foods/search/v1?${new URLSearchParams({
        search_expression: query,
        format: "json",
        max_results: "15",
      })}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      foods?: { food?: Array<Record<string, unknown>> | Record<string, unknown> };
    };
    const raw = data.foods?.food;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const out: NormalizedExternalFood[] = [];
    for (const f of list) {
      const id = String(f.food_id ?? "");
      const name = String(f.food_name ?? "").trim();
      const parsed = parseFatSecretDescription(String(f.food_description ?? ""));
      if (!id || !name || !parsed) continue;
      out.push({
        source: "fatsecret",
        externalId: id,
        barcode: null,
        name: name.slice(0, 240),
        brand: f.brand_name ? String(f.brand_name).slice(0, 120) : "FatSecret",
        servingSize: parsed.servingSize,
        servingUnit: parsed.servingUnit,
        caloriesKcal: Math.round(parsed.kcal),
        proteinG: num(parsed.protein),
        carbsG: num(parsed.carbs),
        fatG: num(parsed.fat),
        fiberG: 0,
        sugarG: 0,
        sodiumMg: 0,
        servingLabel: parsed.servingLabel,
        category: "FatSecret",
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
