import { eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { getConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { serverSettings } from "../db/schema.js";
import { decryptSecret, encryptSecret } from "./crypto.js";

const KEY = "mail";

interface Stored {
  host?: string;
  port?: number;
  user?: string;
  passwordEncrypted?: string;
  from?: string;
  /** New password accounts have to enter a code sent to their address. */
  confirmSignUps?: boolean;
}

export interface MailSettings {
  configured: boolean;
  confirmSignUps: boolean;
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}
export interface Message {
  to: string;
  subject: string;
  text: string;
}

export class MailError extends Error {
  statusCode = 502;
}

let testTransport: ((m: Message) => Promise<void>) | null = null;
export function setMailTransportForTests(t: typeof testTransport): void {
  testTransport = t;
}

async function readStored(): Promise<Stored> {
  const [row] = await getDb().select().from(serverSettings).where(eq(serverSettings.key, KEY)).limit(1);
  return (row?.value ?? {}) as Stored;
}

function resolve(s: Stored): MailSettings {
  const cfg = getConfig();
  let password = "";
  try {
    if (s.passwordEncrypted) password = decryptSecret(s.passwordEncrypted);
  } catch {
    // The encryption key changed: the password has to be entered again
  }
  // The values belong together: never send the password of one service to the host of another
  const own = s.host
    ? { host: s.host, port: s.port ?? 587, user: s.user ?? "", password, from: s.from ?? "" }
    : { host: cfg.SMTP_HOST.trim(), port: cfg.SMTP_PORT, user: cfg.SMTP_USER, password: cfg.SMTP_PASSWORD, from: cfg.MAIL_FROM.trim() };
  const configured = Boolean(own.host && own.from);
  return { ...own, configured, confirmSignUps: configured && (s.confirmSignUps ?? true) };
}

export async function getMailSettings(): Promise<MailSettings> {
  return resolve(await readStored());
}

/** For the settings page. The password itself is never sent. */
export async function getMailAdminView() {
  const s = await readStored();
  const m = resolve(s);
  return {
    configured: m.configured,
    confirm_sign_ups: s.confirmSignUps ?? true,
    host: m.host,
    port: m.port,
    user: m.user,
    from: m.from,
    has_password: Boolean(m.password),
    from_env: !s.host && m.configured,
  };
}

export interface MailUpdate {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  from?: string;
  confirm_sign_ups?: boolean;
  clear?: boolean;
}

export async function updateMailSettings(u: MailUpdate): Promise<void> {
  const s = await readStored();
  if (u.confirm_sign_ups !== undefined) s.confirmSignUps = u.confirm_sign_ups;
  if (u.clear) {
    delete s.host;
    delete s.port;
    delete s.user;
    delete s.passwordEncrypted;
    delete s.from;
  } else if (u.host) {
    // A saved password only ever goes to the service it was entered for
    if (u.password) s.passwordEncrypted = encryptSecret(u.password);
    else if (u.host !== s.host || (u.user ?? "") !== (s.user ?? "")) delete s.passwordEncrypted;
    s.host = u.host;
    s.port = u.port ?? 587;
    s.user = u.user ?? "";
    s.from = u.from ?? "";
  }
  const value = s as Record<string, unknown>;
  await getDb()
    .insert(serverSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: serverSettings.key, set: { value, updatedAt: new Date() } });
}

export async function sendMail(message: Message): Promise<void> {
  if (testTransport) return testTransport(message);
  const m = await getMailSettings();
  if (!m.configured) throw new MailError("This server can't send emails yet.");
  const transport = nodemailer.createTransport({
    host: m.host,
    port: m.port,
    secure: m.port === 465,
    // Never send the password over an open connection
    requireTLS: Boolean(m.user) && m.port !== 465,
    auth: m.user ? { user: m.user, pass: m.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: { name: "Anvil", address: m.from }, ...message });
  } finally {
    transport.close();
  }
}
