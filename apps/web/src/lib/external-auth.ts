import { isNativeApp, isNativeIos, resolveApiUrl } from "./platform";
import { AppUpdater } from "./updater";

const KEY = "anvil_login_started";
const WINDOW_MS = 35 * 60_000;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Starts signing in through Google or Authentik. The secret stays on this device: without it,
 * whoever gets hold of the returning address can't sign in with it.
 */
export async function startExternalLogin(path: string): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  localStorage.setItem(KEY, JSON.stringify({ verifier, at: Date.now() }));
  // Browsers offer crypto.subtle only over https, so a plain http home server gets no challenge
  if (crypto.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    path += `&challenge=${base64Url(new Uint8Array(hash))}`;
  }
  await openAuthPath(path);
}

/** The secret of the login started here, once. Null when none was: then the link came from someone else. */
export function takeStartedLogin(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { verifier: string; at: number } | null;
    localStorage.removeItem(KEY);
    return saved && Date.now() - saved.at < WINDOW_MS ? saved.verifier : null;
  } catch {
    return null;
  }
}

/** Opens a login page of the server: in the browser in the apps (Google refuses app web views), in this tab on the web. */
export async function openAuthPath(path: string): Promise<void> {
  const url = resolveApiUrl(path);
  if (!isNativeApp()) {
    window.location.href = url;
    return;
  }
  try {
    await (isNativeIos() ? AppUpdater.openAuthUrl({ url }) : AppUpdater.openExternalUrl({ url }));
  } catch {
    window.open(url, "_blank");
  }
}
