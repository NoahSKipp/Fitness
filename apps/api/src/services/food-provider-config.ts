import { eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { serverSettings } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.js";

const KEY = "food_providers";

interface Stored {
  openfoodfacts?: { enabled?: boolean };
  usda?: { enabled?: boolean; apiKeyEncrypted?: string | null };
  swissfood?: { enabled?: boolean };
  fatsecret?: { enabled?: boolean; clientId?: string | null; clientSecretEncrypted?: string | null };
}

export interface FoodProviderConfig {
  openfoodfacts: { enabled: boolean };
  usda: { enabled: boolean; apiKey: string };
  swissfood: { enabled: boolean };
  fatsecret: { enabled: boolean; clientId: string; clientSecret: string };
}

let cache: { at: number; value: FoodProviderConfig } | null = null;

function safeDecrypt(v: string | null | undefined): string {
  if (!v) return "";
  try {
    return decryptSecret(v);
  } catch {
    return "";
  }
}

async function readStored(): Promise<Stored> {
  const [row] = await getDb().select().from(serverSettings).where(eq(serverSettings.key, KEY)).limit(1);
  return (row?.value ?? {}) as Stored;
}

function resolve(s: Stored): FoodProviderConfig {
  const envKey = getConfig().USDA_API_KEY || "DEMO_KEY";
  const fsId = s.fatsecret?.clientId ?? "";
  const fsSecret = safeDecrypt(s.fatsecret?.clientSecretEncrypted);
  return {
    openfoodfacts: { enabled: s.openfoodfacts?.enabled ?? true },
    usda: { enabled: s.usda?.enabled ?? true, apiKey: safeDecrypt(s.usda?.apiKeyEncrypted) || envKey },
    swissfood: { enabled: s.swissfood?.enabled ?? true },
    fatsecret: {
      enabled: Boolean(s.fatsecret?.enabled) && Boolean(fsId) && Boolean(fsSecret),
      clientId: fsId,
      clientSecret: fsSecret,
    },
  };
}

export async function getFoodProviderConfig(): Promise<FoodProviderConfig> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const value = resolve(await readStored());
  cache = { at: Date.now(), value };
  return value;
}

/** Admin view: never includes secrets, only whether they are set and a masked preview. */
export async function getFoodProviderAdminView() {
  const s = await readStored();
  const r = resolve(s);
  const usdaOwn = safeDecrypt(s.usda?.apiKeyEncrypted);
  return {
    openfoodfacts: { enabled: r.openfoodfacts.enabled },
    usda: {
      enabled: r.usda.enabled,
      has_own_key: Boolean(usdaOwn),
      key_preview: usdaOwn ? maskSecret(usdaOwn) : null,
      using_demo_key: !usdaOwn && r.usda.apiKey === "DEMO_KEY",
    },
    swissfood: { enabled: r.swissfood.enabled },
    fatsecret: {
      enabled: Boolean(s.fatsecret?.enabled),
      active: r.fatsecret.enabled,
      client_id: s.fatsecret?.clientId ?? "",
      has_secret: Boolean(safeDecrypt(s.fatsecret?.clientSecretEncrypted)),
    },
  };
}

export interface FoodProviderUpdate {
  openfoodfacts?: { enabled?: boolean };
  usda?: { enabled?: boolean; api_key?: string; clear_key?: boolean };
  swissfood?: { enabled?: boolean };
  fatsecret?: { enabled?: boolean; client_id?: string; client_secret?: string; clear?: boolean };
}

export async function updateFoodProviderConfig(u: FoodProviderUpdate): Promise<void> {
  const s = await readStored();
  if (u.openfoodfacts?.enabled !== undefined) s.openfoodfacts = { enabled: u.openfoodfacts.enabled };
  if (u.swissfood?.enabled !== undefined) s.swissfood = { enabled: u.swissfood.enabled };
  if (u.usda) {
    const cur = s.usda ?? {};
    if (u.usda.enabled !== undefined) cur.enabled = u.usda.enabled;
    if (u.usda.clear_key) cur.apiKeyEncrypted = null;
    if (u.usda.api_key?.trim()) cur.apiKeyEncrypted = encryptSecret(u.usda.api_key.trim());
    s.usda = cur;
  }
  if (u.fatsecret) {
    if (u.fatsecret.clear) {
      s.fatsecret = { enabled: false, clientId: null, clientSecretEncrypted: null };
    } else {
      const cur = s.fatsecret ?? {};
      if (u.fatsecret.enabled !== undefined) cur.enabled = u.fatsecret.enabled;
      if (u.fatsecret.client_id !== undefined) cur.clientId = u.fatsecret.client_id.trim();
      if (u.fatsecret.client_secret?.trim()) cur.clientSecretEncrypted = encryptSecret(u.fatsecret.client_secret.trim());
      s.fatsecret = cur;
    }
  }
  await getDb()
    .insert(serverSettings)
    .values({ key: KEY, value: s as Record<string, unknown> })
    .onConflictDoUpdate({ target: serverSettings.key, set: { value: s as Record<string, unknown>, updatedAt: new Date() } });
  cache = null;
}
