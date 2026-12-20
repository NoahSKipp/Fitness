import { create } from "zustand";
import { apiGet, apiPatch, apiPost, getStoredToken, setStoredToken } from "../lib/api";
import type { User } from "../lib/types";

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
  completeExternalLogin: (token: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  updatePreferences: (patch: Partial<User>) => Promise<User>;
}

function consumeAuthHash(): { authToken: string | null; authError: string | null } {
  if (typeof window === "undefined" || !window.location.hash) {
    return { authToken: null, authError: null };
  }
  const rawHash = window.location.hash.replace(/^#/, "");
  if (!rawHash.includes("auth_token=") && !rawHash.includes("auth_error=")) {
    return { authToken: null, authError: null };
  }
  const params = new URLSearchParams(rawHash);
  const authToken = params.get("auth_token");
  const authError = params.get("auth_error");
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }
  return { authToken, authError };
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),
  initialized: false,
  loading: false,
  externalError: null,

  clearExternalError: () => set({ externalError: null }),
  setExternalError: (msg) => set({ externalError: msg }),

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
    const { authToken, authError } = consumeAuthHash();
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
    setStoredToken(null);
    set({ user: null, token: null });
  },

  updatePreferences: async (patch) => {
    const data = await apiPatch<{ user: User }>("/api/v1/auth/me", patch);
    set({ user: data.user });
    return data.user;
  },
}));
