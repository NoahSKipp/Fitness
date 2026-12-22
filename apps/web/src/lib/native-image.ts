import { Capacitor, registerPlugin } from "@capacitor/core";

interface ImageSharePlugin {
  share(opts: { base64: string; filename: string; text?: string }): Promise<{ ok: boolean }>;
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

export async function nativeShareImage(blob: Blob, filename: string, text: string): Promise<void> {
  await Native.share({ base64: await toBase64(blob), filename, text });
}

/** Saves into the gallery (Pictures/Anvil). Resolves with where it went. */
export async function nativeSaveImage(blob: Blob, filename: string): Promise<string> {
  const res = await Native.save({ base64: await toBase64(blob), filename });
  return res.location ?? "Pictures/Anvil";
}
