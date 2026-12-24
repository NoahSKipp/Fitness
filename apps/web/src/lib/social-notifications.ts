import { registerPlugin } from "@capacitor/core";
import { isNativeAndroid } from "./platform";

interface SocialNotificationsPlugin {
  enable(): Promise<{ allowed: boolean }>;
  disable(): Promise<void>;
  clearShown(): Promise<void>;
  status(): Promise<{ allowed: boolean }>;
  requestPermission(): Promise<{ allowed: boolean }>;
  openSettings(): Promise<void>;
}

const Native = registerPlugin<SocialNotificationsPlugin>("SocialNotifications");
const OFF_KEY = "anvil_social_push_off";

function wanted(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === null;
  } catch {
    return true;
  }
}

/** Starts the background check for new follows, likes and comments, unless it was switched off. */
export function startPhoneNotifications(): void {
  if (isNativeAndroid() && wanted()) void Native.enable().catch(() => {});
}

/** For signing out: the next person on this phone must not see these. */
export function stopPhoneNotifications(): void {
  if (isNativeAndroid()) void Native.disable().catch(() => {});
}

export function clearShownNotifications(): void {
  if (isNativeAndroid()) void Native.clearShown().catch(() => {});
}

/** Whether they arrive on this phone: wanted here and allowed by Android. */
export async function phoneNotificationsOn(): Promise<boolean> {
  if (!isNativeAndroid() || !wanted()) return false;
  try {
    return (await Native.status()).allowed;
  } catch {
    return false;
  }
}

/** Returns whether they are on afterwards. Opens Android's settings when it no longer asks by itself. */
export async function setPhoneNotifications(on: boolean): Promise<boolean> {
  if (!on) {
    localStorage.setItem(OFF_KEY, "1");
    await Native.disable();
    return false;
  }
  localStorage.removeItem(OFF_KEY);
  await Native.enable();
  const { allowed } = await Native.requestPermission();
  if (!allowed) await Native.openSettings();
  return allowed;
}
