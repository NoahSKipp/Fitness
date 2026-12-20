import { z } from "zod";
import { AiProviderSchema } from "@ironspark/shared";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .default("postgresql://ironspark:ironspark_secret_change_me@localhost:5432/ironspark"),
  JWT_SECRET: z.string().min(16).default("ironspark-dev-jwt-secret-change-in-production-32chars"),
  APP_ENCRYPTION_KEY: z
    .string()
    .min(16)
    .default("ironspark-dev-encryption-key-change-in-production"),
  ALLOW_REGISTRATION: z
    .string()
    .default("true")
    .transform((v) => v.toLowerCase() !== "false" && v !== "0"),
  CORS_ORIGIN: z.string().default("*"),
  USDA_API_KEY: z.string().default("DEMO_KEY"),
  AI_PROVIDER: AiProviderSchema.default("gemini"),
  GEMINI_API_KEY: z.string().default(""),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OLLAMA_BASE_URL: z.string().default("http://host.docker.internal:11434"),
  AI_MODEL: z.string().default(""),
});

export type AppConfig = z.infer<typeof EnvSchema>;

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = EnvSchema.parse(process.env);
  }
  return cachedConfig;
}

export function resetConfigForTests(): void {
  cachedConfig = null;
}
