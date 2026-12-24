import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { exchangeOidcCode, type AuthentikError } from "./authentik.js";
import type { AuthMethods } from "./auth-methods.js";
import { createUser } from "./new-user.js";

export const GOOGLE_ISSUER = "https://accounts.google.com";

export interface GoogleProfile {
  sub: string;
  email: string;
  displayName: string;
}

export function authError(message: string, statusCode = 403, code = "google_sign_in_failed"): AuthentikError {
  return Object.assign(new Error(message) as AuthentikError, { statusCode, code });
}

export async function googleProfile(
  google: AuthMethods["google"],
  code: string,
  codeVerifier: string,
  redirectUri: string
): Promise<GoogleProfile> {
  const { idClaims } = await exchangeOidcCode({
    name: "Google",
    issuer: GOOGLE_ISSUER,
    clientId: google.clientId,
    clientSecret: google.clientSecret,
    code,
    codeVerifier,
    redirectUri,
  });
  // The token came straight from Google over TLS, so its signature needs no check; who it is for does
  const issuer = String(idClaims.iss ?? "").replace(/^https:\/\//, "");
  if (issuer !== "accounts.google.com" || idClaims.aud !== google.clientId || Number(idClaims.exp ?? 0) * 1000 < Date.now()) {
    throw authError("Google's answer did not match this server. Please try again.", 401);
  }
  const sub = String(idClaims.sub ?? "");
  const email = String(idClaims.email ?? "").trim().toLowerCase();
  if (!sub || !email || idClaims.email_verified !== true) {
    throw authError("Your Google account has no confirmed email address.");
  }
  return { sub, email, displayName: String(idClaims.name ?? "").trim() || email.split("@")[0] };
}

/** Finds the person's account or, when registration is on, creates one. */
export async function signInWithGoogle(
  profile: GoogleProfile,
  opts: { canRegister: boolean; isAdminEmail: (email: string) => boolean; username: (name: string, email: string) => Promise<string> }
): Promise<typeof users.$inferSelect> {
  const db = getDb();
  const [known] = await db.select().from(users).where(eq(users.googleSubject, profile.sub)).limit(1);
  if (known) return known;

  // Never connect by email alone: anyone could have registered with this address before its owner did
  const [sameEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, profile.email)).limit(1);
  if (sameEmail) {
    throw authError(
      "There is already an account with this email. Sign in the way you usually do, then connect Google under Settings, Profile.",
      409,
      "email_taken"
    );
  }
  if (!opts.canRegister) throw authError("No account is connected to this Google account, and new sign-ups with Google are turned off.");

  const [{ cnt }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(users);
  return createUser({
    email: profile.email,
    // Not a hash, so no password ever matches
    passwordHash: `!google!${crypto.randomBytes(24).toString("hex")}`,
    authProvider: "google",
    googleSubject: profile.sub,
    displayName: profile.displayName,
    username: await opts.username(profile.displayName, profile.email),
    isAdmin: cnt === 0 || opts.isAdminEmail(profile.email),
  });
}
