import { create } from "zustand";
import { apiGet, apiPatch, apiPost, getStoredToken, setStoredToken } from "../lib/api";
import type { User } from "../lib/types";

interface AuthState {
  user: User | null;
  token: string | null;
  initialized: boolean;
  loading: boolean;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  updatePreferences: (patch: Partial<User>) => Promise<User>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),
  initialized: false,
  loading: false,

  hydrate: async () => {
    const token = getStoredToken();
    if (!token) {
      set({ user: null, token: null, initialized: true });
      return;
    }
    try {
      const data = await apiGet<{ user: User }>("/api/v1/auth/me");
      set({ user: data.user, token, initialized: true });
    } catch {
      setStoredToken(null);
      set({ user: null, token: null, initialized: true });
    }
  },

  login: async (email, password) => {
    set({ loading: true });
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
    set({ loading: true });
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
