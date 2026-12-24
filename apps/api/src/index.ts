import { getConfig } from "./config.js";
import { closeDb } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { seedDatabase } from "./db/seed.js";
import { buildApp } from "./app.js";
import { secureStartup } from "./services/startup-checks.js";

async function start() {

  console.log("Running database migrations...");
  await runMigrations();
  await secureStartup();
  const cfg = getConfig();

  console.log("Ensuring exercise library & staple foods are seeded...");
  const seedStats = await seedDatabase();
  console.log(
    `Seed check complete (+${seedStats.exercisesSeeded} exercises, +${seedStats.foodsSeeded} foods).`
  );

  const app = await buildApp();

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await app.close();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: cfg.PORT, host: "0.0.0.0" });
  console.log(`Anvil API listening on http://0.0.0.0:${cfg.PORT}`);
  console.log(`API docs available at http://localhost:${cfg.PORT}/api/docs`);
}

start().catch(async (err) => {
  console.error("Failed to start Anvil server:", err);
  await closeDb();
  process.exit(1);
});
