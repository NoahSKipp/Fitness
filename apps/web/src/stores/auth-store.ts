import { create } from "zustand";
import { ApiError, SESSION_ENDED, apiGet, apiPatch, apiPost, getStoredToken, setStoredToken } from "../lib/api";
import { takeStartedLogin } from "../lib/external-auth";
import { isNativeAndroid } from "../lib/platform";
import { AppUpdater } from "../lib/updater";
import { clearAndroidWidgets, syncAndroidWidgets } from "../lib/widgets";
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
  /** Whether the server can send codes by email. */
  password_reset?: boolean;
  /** Missing on servers from before 0.51.0 */
  google?: { enabled: boolean; register: boolean };
  authentik: {
    enabled: boolean;
    register?: boolean;
    label: string;
    proxy_auth: boolean;
  };
}

export interface EmailConfirmation {
  ticket: string;
  email: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  initialized: boolean;
  loading: boolean;
  externalError: string | null;
  /** Result of connecting Google, shown as a toast. */
  linkNotice: { text: string; ok: boolean } | null;
  completeGoogleLink: (cb: AuthCallback) => Promise<void>;
  clearExternalError: () => void;
  setExternalError: (msg: string | null) => void;
  hydrate: () => Promise<void>;
  handleAuthCallbackUrl: (rawUrl: string | null | undefined) => Promise<boolean>;
  completeExternalLogin: (cb: AuthCallback) => Promise<void>;
  /** Takes over the new session after a password change or "sign out everywhere". */
  adoptSession: (session: { token: string; user: User }) => void;
  login: (email: string, password: string) => Promise<void>;
  /** Returns what is needed to enter the emailed code, or null when the account is ready. */
  register: (email: string, password: string, displayName: string) => Promise<EmailConfirmation | null>;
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

interface AuthCallback {
  authCode: string | null;
  authToken: string | null;
  authError: string | null;
  linkToken: string | null;
  linkError: string | null;
}
const NO_CALLBACK: AuthCallback = { authCode: null, authToken: null, authError: null, linkToken: null, linkError: null };
const isCallback = (cb: AuthCallback) => Object.values(cb).some(Boolean);

/** Turns the address a login came back with into a session, but only for a login started on this device. */
async function sessionFrom({ authCode, authToken }: AuthCallback): Promise<string> {
  const verifier = takeStartedLogin();
  if (!verifier) throw new Error("This sign-in was not started here or took too long. Please try again.");
  if (!authCode) return authToken!;
  return (await apiPost<{ token: string }>("/api/v1/auth/exchange", { code: authCode, verifier })).token;
}

let lastHandledAuthCallbackUrl: string | null = null;

function parseAuthCallbackUrl(rawUrl: string): AuthCallback {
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
  if (!/(^|&)(auth|link)_(token|code|error)=/.test(paramStr)) return NO_CALLBACK;
  const params = new URLSearchParams(paramStr);
  return {
    authCode: params.get("auth_code"),
    authToken: params.get("auth_token"),
    authError: params.get("auth_error"),
    linkToken: params.get("link_token"),
    linkError: params.get("link_error"),
  };
}

function consumeAuthHash(): AuthCallback {
  if (typeof window === "undefined" || !window.location.hash) return NO_CALLBACK;
  const callback = parseAuthCallbackUrl(window.location.hash);
  if (!isCallback(callback)) return NO_CALLBACK;
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }
  return callback;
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
  linkNotice: null,

  completeGoogleLink: async ({ linkToken, linkError }) => {
    if (linkError || !linkToken) {
      set({ linkNotice: { text: linkError ?? "Could not connect Google", ok: false } });
      return;
    }
    try {
      const data = await apiPost<{ user: User }>("/api/v1/auth/google/link", { token: linkToken });
      set({ user: data.user, linkNotice: { text: "Google is connected", ok: true } });
    } catch (err) {
      set({ linkNotice: { text: err instanceof Error ? err.message : "Could not connect Google", ok: false } });
    }
  },

  clearExternalError: () => set({ externalError: null }),
  setExternalError: (msg) => set({ externalError: msg }),

  handleAuthCallbackUrl: async (rawUrl) => {
    if (!rawUrl || rawUrl === lastHandledAuthCallbackUrl) return false;
    const callback = parseAuthCallbackUrl(rawUrl);
    if (!isCallback(callback)) return false;
    const { authCode, authToken, authError } = callback;
    lastHandledAuthCallbackUrl = rawUrl;
    if (typeof window !== "undefined") {
      delete window.__pendingAnvilAuthUrl;
    }
    if (callback.linkToken || callback.linkError) {
      await get().completeGoogleLink(callback);
    } else if (authError) {
      set({ externalError: authError, initialized: true });
    } else if (authCode || authToken) {
      await get().completeExternalLogin(callback);
    }
    return true;
  },

  adoptSession: ({ token, user }) => {
    setStoredToken(token);
    set({ token, user });
    // Widgets, the watch and phone notifications sign in with a copy of the session
    void syncAndroidWidgets(user);
  },

  completeExternalLogin: async (callback) => {
    set({ loading: true, externalError: null });
    try {
      const token = await sessionFrom(callback);
      setStoredToken(token);
      const data = await apiGet<{ user: User }>("/api/v1/auth/me");
      set({ user: data.user, token, loading: false, initialized: true, externalError: null });
    } catch (err) {
      // A link from somewhere else must not end the session that is already open
      if (get().user) {
        set({ loading: false });
        return;
      }
      setStoredToken(null);
      set({
        user: null,
        token: null,
        loading: false,
        initialized: true,
        externalError: err instanceof Error ? err.message : "Signing in didn't work. Please try again.",
      });
    }
  },

  hydrate: async () => {
    let callback = consumeAuthHash();
    if (!isCallback(callback)) {
      const pendingUrl = await drainPendingNativeAuthUrl();
      if (pendingUrl) {
        const parsed = parseAuthCallbackUrl(pendingUrl);
        if (isCallback(parsed)) {
          lastHandledAuthCallbackUrl = pendingUrl;
          callback = parsed;
        }
      }
    }
    const { authCode, authToken, authError } = callback;

    if (authError) {
      set({ user: null, token: null, initialized: true, externalError: authError });
      return;
    }

    if (authCode || authToken) {
      await get().completeExternalLogin(callback);
      if (get().user || !getStoredToken()) return;
    }
    const token = getStoredToken();

    if (token) {
      try {
        const data = await apiGet<{ user: User }>("/api/v1/auth/me");
        set({ user: data.user, token, initialized: true, externalError: null });
        if (callback.linkToken || callback.linkError) void get().completeGoogleLink(callback);
        return;
      } catch (err) {
        // Keep the session when the server is only unreachable or busy
        if (err instanceof ApiError && err.status === 401) setStoredToken(null);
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
      const data = await apiPost<{ token: string; user: User; confirm?: EmailConfirmation }>("/api/v1/auth/register", {
        email,
        password,
        display_name: displayName,
      });
      if (data.confirm) {
        set({ loading: false });
        return data.confirm;
      }
      setStoredToken(data.token);
      set({ user: data.user, token: data.token, loading: false, initialized: true });
      return null;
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

if (typeof window !== "undefined") {
  window.addEventListener(SESSION_ENDED, () => {
    if (!useAuthStore.getState().user) return;
    void useAuthStore.getState().logout();
    useAuthStore.setState({ externalError: "You were signed out. Please sign in again." });
  });
}
