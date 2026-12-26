import { Capacitor } from "@capacitor/core";

export const APP_VERSION =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.56.0";
export const GITHUB_REPO = "NoahSKipp/Fitness";

const SERVER_URL_KEY = "anvil_server_url";

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function isNativeIos(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}

/** Where steps, sleep and heart rate come from on this device. */
export const HEALTH_APP = isNativeIos() ? "Apple Health" : "Health Connect";

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getServerUrl(): string {
  try {
    const saved = localStorage.getItem(SERVER_URL_KEY) ?? "";
    return normalizeServerUrl(saved);
  } catch {
    return "";
  }
}

export function setServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  try {
    if (normalized) localStorage.setItem(SERVER_URL_KEY, normalized);
    else localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getServerUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (base) return `${base}${normalizedPath}`;
  return normalizedPath;
}

export function getPublicBaseUrl(): string {
  const base = getServerUrl();
  if (base) return base;
  if (typeof window !== "undefined") return window.location.origin;
  return "";
}

export interface ServerTestResult {
  ok: boolean;
  url: string;
  latencyMs: number;
  version?: string;
  db?: string;
  error?: string;
}

export async function testServerConnection(rawUrl: string): Promise<ServerTestResult> {
  const url = normalizeServerUrl(rawUrl);
  if (!url) {
    return { ok: false, url: "", latencyMs: 0, error: "Enter a server URL (e.g. https://fitness.home.lan)" };
  }
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${url}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      return { ok: false, url, latencyMs, error: `Server responded with HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => null)) as {
      status?: string;
      db?: string;
      version?: string;
    } | null;
    if (!data || data.status !== "ok") {
      return { ok: false, url, latencyMs, error: "Unexpected response from /health endpoint" };
    }
    return { ok: true, url, latencyMs, version: data.version, db: data.db };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "Connection timed out after 8s"
        : err instanceof Error
        ? err.message
        : "Could not reach server";
    return { ok: false, url, latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
