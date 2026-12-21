import { resolveExerciseMediaUrls } from "@anvil/shared";
import { FEATURES } from "./build-channel";

/** Hosts that serve third-party exercise datasets we do not own the rights to. */
const THIRD_PARTY_MEDIA_HOSTS = /(^|\.)jsdelivr\.net$|(^|\.)githubusercontent\.com$|(^|\.)repdb\.co$/i;

function isThirdParty(url: string): boolean {
  try {
    return THIRD_PARTY_MEDIA_HOSTS.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Resolve demo media for an exercise, honouring the build channel.
 * Media the user supplied themselves (custom exercises, own server uploads)
 * is always allowed; bundled third-party datasets are dropped on Play builds,
 * and the UI falls back to the anatomical muscle map.
 */
export function resolveExerciseMedia(
  name: string,
  imageUrls?: string[] | null,
  slug?: string | null
): string[] {
  const urls = resolveExerciseMediaUrls(name, imageUrls, slug);
  return FEATURES.thirdPartyExerciseMedia ? urls : urls.filter((u) => !isThirdParty(u));
}
