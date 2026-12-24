import { CapacitorHttp } from "@capacitor/core";
import { isNativeApp, resolveApiUrl } from "./platform";

const TOKEN_KEY = "anvil_jwt_token";
/** Fired when the server no longer accepts this session, for example after a password change elsewhere. */
export const SESSION_ENDED = "anvil-session-ended";

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function nativeHttpFallback<T>(
  url: string,
  method: string,
  headers: Headers,
  body: BodyInit | null | undefined
): Promise<T> {
  const headerRecord: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerRecord[key] = value;
  });

  let data: unknown = undefined;
  if (typeof body === "string" && body.length > 0) {
    const contentType = headers.get("Content-Type") ?? "";
    if (contentType.includes("application/json")) {
      try {
        data = JSON.parse(body);
      } catch {
        data = body;
      }
    } else {
      data = body;
    }
  }

  const res = await CapacitorHttp.request({
    url,
    method: method.toUpperCase(),
    headers: headerRecord,
    data,
    responseType: "json",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const payload = res.data;
  if (res.status >= 400) {
    const msg =
      (payload &&
        typeof payload === "object" &&
        "message" in payload &&
        String((payload as { message: unknown }).message)) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, payload);
  }

  return payload as T;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const url = resolveApiUrl(path);
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      ...(isNativeApp() ? {} : { credentials: "include" as RequestCredentials }),
    });
  } catch (err) {
    if (isNativeApp() && !(options.body instanceof FormData)) {
      return nativeHttpFallback<T>(url, options.method ?? "GET", headers, options.body);
    }
    throw err;
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);

  if (!res.ok) {
    const ended = (payload as { error?: string } | null)?.error === "session_ended";
    if (ended && token && token === getStoredToken()) window.dispatchEvent(new Event(SESSION_ENDED));
    const msg =
      (payload && typeof payload === "object" && "message" in payload && String((payload as { message: unknown }).message)) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, payload);
  }

  return payload as T;
}

export function apiGet<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "GET" });
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "POST",
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function apiPut<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "PUT",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "PATCH",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "DELETE" });
}
