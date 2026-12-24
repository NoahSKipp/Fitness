import { eq } from "drizzle-orm";
import { getConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { serverSettings } from "../db/schema.js";
import { isAuthentikConfigured } from "./authentik.js";
import { decryptSecret, encryptSecret } from "./crypto.js";

const KEY = "auth_methods";

/** What an administrator chose. Everything that is missing falls back to the environment variables. */
interface Stored {
  local?: { login?: boolean; register?: boolean };
  google?: { login?: boolean; register?: boolean; clientId?: string; clientSecretEncrypted?: string };
  authentik?: { login?: boolean; register?: boolean; registerUrl?: string };
}

export interface AuthMethods {
  /** Run as a service for others: Authentik is for self-hosted servers only. */
  hosted: boolean;
  local: { login: boolean; register: boolean };
  google: { configured: boolean; login: boolean; register: boolean; clientId: string; clientSecret: string };
  authentik: { configured: boolean; login: boolean; register: boolean; registerUrl: string };
  /** Login through headers set by Authentik's proxy, which needs no client keys. */
  authentikProxy: { login: boolean; register: boolean };
}

function safeDecrypt(v: string | undefined): string {
  if (!v) return "";
  try {
    return decryptSecret(v);
  } catch {
    return "";
  }
}

async function readStored(): Promise<Stored> {
  const [row] = await getDb().select().from(serverSettings).where(eq(serverSettings.key, KEY)).limit(1);
  return (row?.value ?? {}) as Stored;
}

/** The switches as set, also for methods that are not set up. */
function switches(s: Stored) {
  const cfg = getConfig();
  return {
    local: { login: s.local?.login ?? true, register: s.local?.register ?? cfg.ALLOW_REGISTRATION },
    google: { login: s.google?.login ?? true, register: s.google?.register ?? cfg.ALLOW_REGISTRATION },
    authentik: { login: s.authentik?.login ?? true, register: s.authentik?.register ?? cfg.AUTHENTIK_AUTO_REGISTER },
  };
}

function resolve(s: Stored): AuthMethods {
  const cfg = getConfig();
  const on = switches(s);
  // Keys belong together: never mix an id from one place with a secret from the other
  const own = s.google?.clientId
    ? { clientId: s.google.clientId, clientSecret: safeDecrypt(s.google.clientSecretEncrypted) }
    : { clientId: cfg.GOOGLE_CLIENT_ID.trim(), clientSecret: cfg.GOOGLE_CLIENT_SECRET.trim() };
  const google = Boolean(own.clientId && own.clientSecret);
  const authentik = !cfg.HOSTED_SERVICE && isAuthentikConfigured(cfg);
  // Registering without being able to sign in afterwards makes no sense
  const both = (available: boolean, m: { login: boolean; register: boolean }) => ({
    login: available && m.login,
    register: available && m.login && m.register,
  });
  return {
    hosted: cfg.HOSTED_SERVICE,
    local: both(true, on.local),
    google: { configured: google, ...both(google, on.google), ...own },
    authentik: { configured: authentik, ...both(authentik, on.authentik), registerUrl: s.authentik?.registerUrl ?? "" },
    authentikProxy: both(!cfg.HOSTED_SERVICE && cfg.AUTHENTIK_TRUST_PROXY_HEADERS, on.authentik),
  };
}

export async function getAuthMethods(): Promise<AuthMethods> {
  return resolve(await readStored());
}

/** For the settings page. The secret itself is never sent. */
export async function getAuthMethodsAdminView() {
  const s = await readStored();
  const r = resolve(s);
  const on = switches(s);
  return {
    hosted: r.hosted,
    local: on.local,
    google: {
      ...on.google,
      configured: r.google.configured,
      client_id: r.google.clientId,
      has_secret: Boolean(r.google.clientSecret),
      from_env: !s.google?.clientId && Boolean(r.google.clientId),
    },
    authentik: { ...on.authentik, configured: r.authentik.configured, register_url: r.authentik.registerUrl },
  };
}

export interface AuthMethodsUpdate {
  local?: { login?: boolean; register?: boolean };
  google?: { login?: boolean; register?: boolean; client_id?: string; client_secret?: string; clear?: boolean };
  authentik?: { login?: boolean; register?: boolean; register_url?: string };
}

export class AuthMethodsError extends Error {}

export async function updateAuthMethods(u: AuthMethodsUpdate): Promise<void> {
  const s = await readStored();
  const pick = (v: { login?: boolean; register?: boolean }) => ({
    ...(v.login !== undefined ? { login: v.login } : {}),
    ...(v.register !== undefined ? { register: v.register } : {}),
  });
  if (u.local) s.local = { ...s.local, ...pick(u.local) };
  if (u.authentik) {
    s.authentik = { ...s.authentik, ...pick(u.authentik) };
    if (u.authentik.register_url !== undefined) s.authentik.registerUrl = u.authentik.register_url.trim();
  }
  if (u.google) {
    s.google = { ...s.google, ...pick(u.google) };
    if (u.google.clear) {
      delete s.google.clientId;
      delete s.google.clientSecretEncrypted;
    } else {
      const id = u.google.client_id?.trim();
      const secret = u.google.client_secret?.trim();
      // A new id needs its own secret
      if (id && id !== s.google.clientId) {
        if (!secret) throw new AuthMethodsError("Enter the client secret that belongs to this client ID.");
        s.google.clientId = id;
      }
      if (secret) {
        if (!s.google.clientId) throw new AuthMethodsError("Enter the client ID as well.");
        s.google.clientSecretEncrypted = encryptSecret(secret);
      }
    }
  }
  const next = resolve(s);
  if (!next.local.login && !next.google.login && !next.authentik.login) {
    throw new AuthMethodsError("At least one way to sign in has to stay on.");
  }
  const value = s as Record<string, unknown>;
  await getDb()
    .insert(serverSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: serverSettings.key, set: { value, updatedAt: new Date() } });
}
