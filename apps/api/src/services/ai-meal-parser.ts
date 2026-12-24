import { eq } from "drizzle-orm";
import { z } from "zod";
import { AiParsedItemSchema, type AiParsedItem, type AiProvider } from "@anvil/shared";
import type { Database } from "../db/client.js";
import { serverSettings, userAiSettings, users } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret } from "./crypto.js";

export type AiConfigSource = "user" | "server_admin" | "server_env" | "none";

export interface ResolvedAiConfig {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  configured: boolean;
  source: AiConfigSource;
}

export interface StoredServerAiConfig {
  provider?: AiProvider;
  baseUrl?: string | null;
  model?: string | null;
  apiKeyEncrypted?: string | null;
  updatedAt?: string | null;
}

const DEFAULT_MODELS: Record<AiProvider, string> = {
  gemini: "gemini-2.5-flash",
  openai_compatible: "gpt-4o-mini",
  ollama: "llava:latest",
};

const SYSTEM_PROMPT = `You are a precision nutrition analysis assistant.
Analyze the user's meal description and/or meal photo and decompose it into individual food items with accurate portion estimates and macronutrients.
Return STRICT JSON ONLY with this exact shape:
{
  "items": [
    {
      "name": "Grilled chicken breast",
      "quantity": 1,
      "serving_size": 200,
      "serving_unit": "g",
      "calories_kcal": 330,
      "protein_g": 62,
      "carbs_g": 0,
      "fat_g": 7.2,
      "fiber_g": 0,
      "sugar_g": 0,
      "sodium_mg": 148,
      "confidence": 0.9
    }
  ]
}
All numeric fields must be non-negative numbers. Do not wrap in markdown code fences if possible.`;

const ParsedPayloadSchema = z.object({
  items: z.array(AiParsedItemSchema),
});

export async function getServerAiSetting(db: Database): Promise<StoredServerAiConfig | null> {
  const [row] = await db
    .select()
    .from(serverSettings)
    .where(eq(serverSettings.key, "ai_config"))
    .limit(1);
  if (!row || !row.value || typeof row.value !== "object") return null;
  return row.value as StoredServerAiConfig;
}

export function resolveServerAiConfigFromSources(
  stored: StoredServerAiConfig | null
): {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  configured: boolean;
  serverSource: "admin_db" | "env" | "none";
} {
  const cfg = getConfig();

  if (stored?.provider) {
    const provider = stored.provider;
    let apiKey = "";
    if (stored.apiKeyEncrypted) {
      try {
        apiKey = decryptSecret(stored.apiKeyEncrypted);
      } catch {
        apiKey = "";
      }
    }
    const baseUrl = (
      stored.baseUrl?.trim() ||
      (provider === "openai_compatible"
        ? cfg.OPENAI_BASE_URL
        : provider === "ollama"
        ? cfg.OLLAMA_BASE_URL
        : "https://generativelanguage.googleapis.com")
    ).replace(/\/+$/, "");
    const model = stored.model?.trim() || cfg.AI_MODEL.trim() || DEFAULT_MODELS[provider];
    const configured = provider === "ollama" ? Boolean(baseUrl) : Boolean(apiKey);
    if (configured) {
      return { provider, baseUrl, model, apiKey, configured: true, serverSource: "admin_db" };
    }
  }

  // Fallback to server environment variables
  const envProvider = cfg.AI_PROVIDER;
  const envKey =
    envProvider === "gemini"
      ? cfg.GEMINI_API_KEY
      : envProvider === "openai_compatible"
      ? cfg.OPENAI_API_KEY
      : "";
  const envBase = (
    envProvider === "openai_compatible"
      ? cfg.OPENAI_BASE_URL
      : envProvider === "ollama"
      ? cfg.OLLAMA_BASE_URL
      : "https://generativelanguage.googleapis.com"
  ).replace(/\/+$/, "");
  const envModel = cfg.AI_MODEL.trim() || DEFAULT_MODELS[envProvider];
  const envConfigured = envProvider === "ollama" ? Boolean(envBase) : Boolean(envKey);

  if (envConfigured) {
    return {
      provider: envProvider,
      baseUrl: envBase,
      model: envModel,
      apiKey: envKey,
      configured: true,
      serverSource: "env",
    };
  }

  return {
    provider: stored?.provider ?? envProvider,
    baseUrl: envBase,
    model: stored?.model?.trim() || envModel,
    apiKey: "",
    configured: false,
    serverSource: "none",
  };
}

export async function resolveUserAiConfig(
  db: Database,
  userId: string
): Promise<ResolvedAiConfig> {
  const cfg = getConfig();
  const [row] = await db
    .select()
    .from(userAiSettings)
    .where(eq(userAiSettings.userId, userId))
    .limit(1);

  if (row && (await mayUseAiUrl(db, userId, row.baseUrl))) {
    const provider: AiProvider = row.provider;
    let apiKey = "";
    if (row.apiKeyEncrypted) {
      try {
        apiKey = decryptSecret(row.apiKeyEncrypted);
      } catch {
        apiKey = "";
      }
    }
    const hasExplicitUserOllama = provider === "ollama" && Boolean(row.baseUrl?.trim());
    if (apiKey || hasExplicitUserOllama) {
      const baseUrl = (
        row.baseUrl?.trim() ||
        (provider === "openai_compatible"
          ? cfg.OPENAI_BASE_URL
          : provider === "ollama"
          ? cfg.OLLAMA_BASE_URL
          : "https://generativelanguage.googleapis.com")
      ).replace(/\/+$/, "");
      const model = row.model?.trim() || cfg.AI_MODEL.trim() || DEFAULT_MODELS[provider];
      return {
        provider,
        baseUrl,
        model,
        apiKey,
        configured: true,
        source: "user",
      };
    }
  }

  const serverStored = await getServerAiSetting(db);
  const server = resolveServerAiConfigFromSources(serverStored);
  return {
    provider: server.provider,
    baseUrl: server.baseUrl,
    model: server.model,
    apiKey: server.apiKey,
    configured: server.configured,
    source:
      server.serverSource === "admin_db"
        ? "server_admin"
        : server.serverSource === "env"
        ? "server_env"
        : "none",
  };
}

/** Public providers everyone may use with their own key. */
export const KNOWN_AI_HOSTS = [
  "api.openai.com",
  "openrouter.ai",
  "api.groq.com",
  "api.mistral.ai",
  "api.deepseek.com",
  "api.together.xyz",
  "generativelanguage.googleapis.com",
];

/**
 * The server itself calls this address, so a free choice would let anyone reach into the network
 * it runs in (databases, routers, cloud metadata). Only administrators get that.
 */
export async function mayUseAiUrl(db: Database, userId: string, raw: string | null | undefined): Promise<boolean> {
  if (!raw?.trim() || getConfig().ALLOW_USER_AI_URLS) return true;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === "https:" && !u.port && !u.username && KNOWN_AI_HOSTS.includes(u.hostname)) return true;
  } catch {
    return false;
  }
  const [user] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId)).limit(1);
  return Boolean(user?.isAdmin);
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) return fenceMatch[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export interface AiMealParseInput {
  text?: string;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface AiMealParseResult {
  provider: AiProvider;
  model: string;
  items: AiParsedItem[];
}

export type AiTransport = (
  url: string,
  init: RequestInit
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>;

let customTransport: AiTransport | null = null;

export function setAiTransportForTests(transport: AiTransport | null): void {
  customTransport = transport;
}

export async function parseMealWithAi(
  config: ResolvedAiConfig,
  input: AiMealParseInput
): Promise<AiMealParseResult> {
  if (!config.configured) {
    const err = new Error(
      `AI provider "${config.provider}" is not configured. Add an API key or Ollama endpoint in Settings → AI Provider.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const transport: AiTransport = customTransport ?? ((url, init) => fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(90_000) }));
  const userPrompt = input.text?.trim()
    ? `Analyze this meal and return JSON items:\n${input.text.trim()}`
    : "Identify all foods in this meal photo, estimate portions, and return JSON items.";

  let rawText = "";

  if (config.provider === "gemini") {
    const parts: Array<Record<string, unknown>> = [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }];
    if (input.imageBase64) {
      parts.push({
        inline_data: {
          mime_type: input.imageMimeType || "image/jpeg",
          data: input.imageBase64,
        },
      });
    }
    const url = `${config.baseUrl}/v1beta/models/${encodeURIComponent(
      config.model
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const res = await transport(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const err = new Error(`Gemini API error (${res.status}): ${detail.slice(0, 300)}`) as Error & { statusCode?: number };
      err.statusCode = 502;
      throw err;
    }
    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  } else if (config.provider === "openai_compatible") {
    const content: Array<Record<string, unknown>> = [{ type: "text", text: userPrompt }];
    if (input.imageBase64) {
      const mime = input.imageMimeType || "image/jpeg";
      content.push({
        type: "image_url",
        image_url: { url: `data:${mime};base64,${input.imageBase64}` },
      });
    }
    const url = `${config.baseUrl}/chat/completions`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const res = await transport(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content },
        ],
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const err = new Error(`OpenAI-compatible API error (${res.status}): ${detail.slice(0, 300)}`) as Error & { statusCode?: number };
      err.statusCode = 502;
      throw err;
    }
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    rawText = payload.choices?.[0]?.message?.content ?? "";
  } else {
    // Ollama
    const message: Record<string, unknown> = {
      role: "user",
      content: `${SYSTEM_PROMPT}\n\n${userPrompt}`,
    };
    if (input.imageBase64) {
      message.images = [input.imageBase64];
    }
    const url = `${config.baseUrl}/api/chat`;
    const res = await transport(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: "json",
        messages: [message],
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const err = new Error(`Ollama API error (${res.status}): ${detail.slice(0, 300)}`) as Error & { statusCode?: number };
      err.statusCode = 502;
      throw err;
    }
    const payload = (await res.json()) as { message?: { content?: string } };
    rawText = payload.message?.content ?? "";
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(extractJsonText(rawText));
  } catch {
    const err = new Error("AI provider returned invalid JSON while parsing meal.") as Error & { statusCode?: number };
    err.statusCode = 502;
    throw err;
  }

  const normalized = Array.isArray(parsedJson) ? { items: parsedJson } : parsedJson;
  const validated = ParsedPayloadSchema.safeParse(normalized);
  if (!validated.success) {
    const err = new Error("AI provider response did not match expected macro schema.") as Error & { statusCode?: number };
    err.statusCode = 502;
    throw err;
  }

  return {
    provider: config.provider,
    model: config.model,
    items: validated.data.items,
  };
}
