import { create } from "zustand";
import { apiGet, apiPatch, apiPost, getStoredToken, setStoredToken } from "../lib/api";
import { isNativeAndroid } from "../lib/platform";
import { AppUpdater } from "../lib/updater";
import { clearAndroidWidgets } from "../lib/widgets";
import { stopPhoneNotifications } from "../lib/social-notifications";
import type { User } from "../lib/types";

declare global {
  interface Window {
    __pendingAnvilAuthUrl?: string;
  }
}

export interface AuthProvidersInfo {
  local_enabled: boolean;
  registration_enabled: boolean;
  authentik: {
    enabled: boolean;
    label: string;
    proxy_auth: boolean;
  };
}

interface AuthState {
  user: User | null;
  token: string | null;
  initialized: boolean;
  loading: boolean;
  externalError: string | null;
  clearExternalError: () => void;
  setExternalError: (msg: string | null) => void;
  hydrate: () => Promise<void>;
  handleAuthCallbackUrl: (rawUrl: string | null | undefined) => Promise<boolean>;
  completeExternalLogin: (token: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  updatePreferences: (patch: Partial<User>) => Promise<User>;
}

const LOCAL_MODE_KEY = "anvil_app_mode";

/** Servers older than v0.10 ignore app_mode; keep the choice on this device so it still works. */
function readLocalMode(): User["app_mode"] | undefined {
  try {
    const v = localStorage.getItem(LOCAL_MODE_KEY);
    return v === "full" || v === "workout" || v === "nutrition" ? v : undefined;
  } catch {
    return undefined;
  }
}

let lastHandledAuthCallbackUrl: string | null = null;

function parseAuthCallbackUrl(rawUrl: string): { authToken: string | null; authError: string | null } {
  let paramStr = "";
  const hashIdx = rawUrl.indexOf("#");
  if (hashIdx >= 0) {
    paramStr = rawUrl.slice(hashIdx + 1);
  } else {
    const queryIdx = rawUrl.indexOf("?");
    if (queryIdx >= 0) {
      paramStr = rawUrl.slice(queryIdx + 1);
    }
  }
  if (!paramStr || (!paramStr.includes("auth_token=") && !paramStr.includes("auth_error="))) {
    return { authToken: null, authError: null };
  }
  const params = new URLSearchParams(paramStr);
  return {
    authToken: params.get("auth_token"),
    authError: params.get("auth_error"),
  };
}

function consumeAuthHash(): { authToken: string | null; authError: string | null } {
  if (typeof window === "undefined" || !window.location.hash) {
    return { authToken: null, authError: null };
  }
  const { authToken, authError } = parseAuthCallbackUrl(window.location.hash);
  if (!authToken && !authError) {
    return { authToken: null, authError: null };
  }
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }
  return { authToken, authError };
}

async function drainPendingNativeAuthUrl(): Promise<string | null> {
  let found: string | null = null;
  if (typeof window !== "undefined" && window.__pendingAnvilAuthUrl) {
    found = window.__pendingAnvilAuthUrl;
    delete window.__pendingAnvilAuthUrl;
  }
  if (isNativeAndroid()) {
    try {
      const res = await AppUpdater.getPendingAuthCallback();
      if (res?.url) found = res.url;
    } catch {
      // ignore if plugin call unavailable
    }
  }
  return found;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: getStoredToken(),
  initialized: false,
  loading: false,
  externalError: null,

  clearExternalError: () => set({ externalError: null }),
  setExternalError: (msg) => set({ externalError: msg }),

  handleAuthCallbackUrl: async (rawUrl) => {
    if (!rawUrl || rawUrl === lastHandledAuthCallbackUrl) return false;
    const { authToken, authError } = parseAuthCallbackUrl(rawUrl);
    if (!authToken && !authError) return false;
    lastHandledAuthCallbackUrl = rawUrl;
    if (typeof window !== "undefined") {
      delete window.__pendingAnvilAuthUrl;
    }
    if (authError) {
      set({ externalError: authError, initialized: true });
    } else if (authToken) {
      await get().completeExternalLogin(authToken);
    }
    return true;
  },

  completeExternalLogin: async (token: string) => {
    set({ loading: true, externalError: null });
    try {
      setStoredToken(token);
      const data = await apiGet<{ user: User }>("/api/v1/auth/me");
      set({ user: data.user, token, loading: false, initialized: true, externalError: null });
    } catch (err) {
      setStoredToken(null);
      set({
        user: null,
        token: null,
        loading: false,
        initialized: true,
        externalError: err instanceof Error ? err.message : "Failed to complete Authentik login.",
      });
    }
  },

  hydrate: async () => {
    let { authToken, authError } = consumeAuthHash();
    if (!authToken && !authError) {
      const pendingUrl = await drainPendingNativeAuthUrl();
      if (pendingUrl) {
        const parsed = parseAuthCallbackUrl(pendingUrl);
        if (parsed.authToken || parsed.authError) {
          lastHandledAuthCallbackUrl = pendingUrl;
          authToken = parsed.authToken;
          authError = parsed.authError;
        }
      }
    }

    if (authError) {
      set({ user: null, token: null, initialized: true, externalError: authError });
      return;
    }

    const token = authToken || getStoredToken();
    if (authToken) {
      setStoredToken(authToken);
    }

    if (token) {
      try {
        const data = await apiGet<{ user: User }>("/api/v1/auth/me");
        set({ user: data.user, token, initialized: true, externalError: null });
        return;
      } catch {
        setStoredToken(null);
      }
    }

    // Attempt silent Authentik forward-auth proxy login if explicitly enabled on server
    try {
      const providers = await apiGet<AuthProvidersInfo>("/api/v1/auth/providers");
      if (providers.authentik?.proxy_auth) {
        const proxyRes = await apiPost<{ token: string; user: User }>("/api/v1/auth/authentik/proxy");
        setStoredToken(proxyRes.token);
        set({ user: proxyRes.user, token: proxyRes.token, initialized: true, externalError: null });
        return;
      }
    } catch {
      // ignore if offline or proxy headers absent
    }

    // Guard against clobbering a concurrent deep-link external login that completed during hydrate
    if (get().user || get().token || get().loading) {
      set({ initialized: true });
      return;
    }

    set({ user: null, token: null, initialized: true });
  },

  login: async (email, password) => {
    set({ loading: true, externalError: null });
    try {
      const data = await apiPost<{ token: string; user: User }>("/api/v1/auth/login", {
        email,
        password,
      });
      setStoredToken(data.token);
      set({ user: data.user, token: data.token, loading: false, initialized: true });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  register: async (email, password, displayName) => {
    set({ loading: true, externalError: null });
    try {
      const data = await apiPost<{ token: string; user: User }>("/api/v1/auth/register", {
        email,
        password,
        display_name: displayName,
      });
      setStoredToken(data.token);
      set({ user: data.user, token: data.token, loading: false, initialized: true });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  logout: async () => {
    try {
      await apiPost("/api/v1/auth/logout");
    } catch {
      // ignore
    }
    lastHandledAuthCallbackUrl = null;
    if (typeof window !== "undefined") {
      delete window.__pendingAnvilAuthUrl;
      delete window.__pendingAnvilWidgetAction;
    }
    void clearAndroidWidgets();
    stopPhoneNotifications();
    setStoredToken(null);
    set({ user: null, token: null });
  },

  updatePreferences: async (patch) => {
    const data = await apiPatch<{ user: User }>("/api/v1/auth/me", patch);
    if (patch.app_mode) {
      try {
        localStorage.setItem(LOCAL_MODE_KEY, patch.app_mode);
      } catch {
        // storage unavailable
      }
    }
    const user: User = { ...data.user, app_mode: data.user.app_mode ?? patch.app_mode ?? readLocalMode() };
    set({ user });
    return user;
  },
}));
