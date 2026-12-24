import { z } from "zod";
import { AiProviderSchema } from "@anvil/shared";

const boolEnv = (defaultVal: string) =>
  z
    .string()
    .default(defaultVal)
    .transform((v) => v.toLowerCase() === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .default("postgresql://anvil:anvil_secret_change_me@localhost:5432/anvil"),
  JWT_SECRET: z.string().min(16).default("anvil-dev-jwt-secret-change-in-production-32chars"),
  APP_ENCRYPTION_KEY: z
    .string()
    .min(16)
    .default("anvil-dev-encryption-key-change-in-production"),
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

  // Public address of this server, needed for Google when it cannot be read from the request
  PUBLIC_BASE_URL: z.string().default(""),
  // true when Anvil is run as a service for others: leaves out Authentik, which is meant for self-hosting
  HOSTED_SERVICE: boolEnv("false"),
  // Can also be entered by an administrator in the app
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),

  // Authentik OIDC & Forward-Auth Proxy
  AUTHENTIK_ENABLED: boolEnv("false"),
  AUTHENTIK_ISSUER_URL: z.string().default(""),
  AUTHENTIK_CLIENT_ID: z.string().default(""),
  AUTHENTIK_CLIENT_SECRET: z.string().default(""),
  AUTHENTIK_PUBLIC_BASE_URL: z.string().default(""),
  AUTHENTIK_SCOPES: z.string().default("openid profile email groups"),
  AUTHENTIK_ALLOWED_GROUPS: z.string().default(""),
  AUTHENTIK_AUTO_REGISTER: z
    .string()
    .default("true")
    .transform((v) => v.toLowerCase() !== "false" && v !== "0"),
  AUTHENTIK_BUTTON_LABEL: z.string().default("Sign in with Authentik"),
  AUTHENTIK_TRUST_PROXY_HEADERS: boolEnv("false"),
  ADMIN_EMAILS: z.string().default(""),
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
