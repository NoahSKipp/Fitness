import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getConfig, resetConfigForTests, type AppConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { serverSettings } from "../db/schema.js";

/** Values printed in this public repository: everyone knows them, so they protect nothing. */
const isPublicValue = (v: string) => /^(anvil-dev-|change-me)/i.test(v.trim());

/** What must be fixed before a server for the public may start. */
export function hostedProblems(cfg: AppConfig): string[] {
  if (!cfg.HOSTED_SERVICE) return [];
  const weak = (v: string) => isPublicValue(v) || v.length < 32;
  return [
    weak(cfg.JWT_SECRET) && "JWT_SECRET must be your own random value of at least 32 characters.",
    weak(cfg.APP_ENCRYPTION_KEY) && "APP_ENCRYPTION_KEY must be your own random value of at least 32 characters.",
    cfg.DATABASE_URL.includes("anvil_secret_change_me") && "The database still uses the example password.",
    !cfg.PUBLIC_BASE_URL.startsWith("https://") && "PUBLIC_BASE_URL must be set and start with https://.",
    !cfg.ADMIN_EMAILS.trim() && "ADMIN_EMAILS must be set, or the first stranger to sign up becomes administrator.",
  ].filter((p): p is string => Boolean(p));
}

/** Runs once after the migrations. */
export async function secureStartup(): Promise<void> {
  const cfg = getConfig();
  const problems = hostedProblems(cfg);
  if (problems.length > 0) throw new Error(`Not safe to run as a public service:\n- ${problems.join("\n- ")}`);
  if (cfg.NODE_ENV !== "production") return;

  if (isPublicValue(cfg.JWT_SECRET)) {
    // With the example value anyone could sign themselves in as anyone, so use a random one kept in the database
    const db = getDb();
    await db
      .insert(serverSettings)
      .values({ key: "generated_jwt_secret", value: { secret: randomBytes(48).toString("hex") } })
      .onConflictDoNothing();
    const [row] = await db.select().from(serverSettings).where(eq(serverSettings.key, "generated_jwt_secret")).limit(1);
    process.env.JWT_SECRET = (row.value as { secret: string }).secret;
    resetConfigForTests();
    console.warn("JWT_SECRET is still the example value. Using a generated one instead; everyone has to sign in again once.");
  }
  if (isPublicValue(cfg.APP_ENCRYPTION_KEY)) {
    console.warn("APP_ENCRYPTION_KEY is still the example value. Stored API keys are not really protected until you change it (and enter them again).");
  }
}
