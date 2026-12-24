import { Capacitor, registerPlugin } from "@capacitor/core";

export interface ShareTarget {
  /** Android package name. */
  id: string;
  label: string;
  /** The app's own icon as a data URL. */
  icon: string;
}

interface ImageSharePlugin {
  share(opts: { base64: string; filename: string; text?: string; target?: string }): Promise<{ ok: boolean }>;
  targets(): Promise<{ apps: ShareTarget[] }>;
  save(opts: { base64: string; filename: string }): Promise<{ ok: boolean; location?: string }>;
}

const Native = registerPlugin<ImageSharePlugin>("ImageShare");

export const hasNativeImageShare = () => Capacitor.isNativePlatform();

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Installed apps such as WhatsApp or Snapchat that can take the card directly. */
export async function shareTargets(): Promise<ShareTarget[]> {
  if (!hasNativeImageShare()) return [];
  try {
    return (await Native.targets()).apps ?? [];
  } catch {
    return [];
  }
}

/** Opens the given app, or the phone's share sheet when there is no target. */
export async function nativeShareImage(blob: Blob, filename: string, text: string, target?: string): Promise<void> {
  await Native.share({ base64: await toBase64(blob), filename, text, ...(target ? { target } : {}) });
}

/** Saves into the gallery (Pictures/Anvil). Resolves with where it went. */
export async function nativeSaveImage(blob: Blob, filename: string): Promise<string> {
  const res = await Native.save({ base64: await toBase64(blob), filename });
  return res.location ?? "Pictures/Anvil";
}
