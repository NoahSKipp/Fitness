import { eq } from "drizzle-orm";
import { z } from "zod";
import { AiParsedItemSchema, type AiParsedItem, type AiProvider } from "@ironspark/shared";
import type { Database } from "../db/client.js";
import { userAiSettings } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret } from "./crypto.js";

export interface ResolvedAiConfig {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  configured: boolean;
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

  const provider: AiProvider = row?.provider ?? cfg.AI_PROVIDER;
  let apiKey = "";
  if (row?.apiKeyEncrypted) {
    try {
      apiKey = decryptSecret(row.apiKeyEncrypted);
    } catch {
      apiKey = "";
    }
  }
  if (!apiKey) {
    if (provider === "gemini") apiKey = cfg.GEMINI_API_KEY;
    else if (provider === "openai_compatible") apiKey = cfg.OPENAI_API_KEY;
  }

  let baseUrl = row?.baseUrl?.trim() || "";
  if (!baseUrl) {
    if (provider === "openai_compatible") baseUrl = cfg.OPENAI_BASE_URL;
    else if (provider === "ollama") baseUrl = cfg.OLLAMA_BASE_URL;
    else baseUrl = "https://generativelanguage.googleapis.com";
  }

  const model = row?.model?.trim() || cfg.AI_MODEL.trim() || DEFAULT_MODELS[provider];
  const configured = provider === "ollama" ? Boolean(baseUrl) : Boolean(apiKey);

  return {
    provider,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    model,
    apiKey,
    configured,
  };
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

  const transport: AiTransport = customTransport ?? ((url, init) => fetch(url, init));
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
