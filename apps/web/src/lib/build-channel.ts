/**
 * Distribution channels
 * ---------------------
 * "selfhost": GitHub release APK / Docker PWA. Everything is enabled.
 * "play":     Google Play build (VITE_BUILD_CHANNEL=play). Features that Play
 *             policy forbids, or that depend on third-party content we are not
 *             licensed to redistribute, are switched off at build time.
 */
export type BuildChannel = "selfhost" | "play";

export const BUILD_CHANNEL: BuildChannel =
  import.meta.env.VITE_BUILD_CHANNEL === "play" ? "play" : "selfhost";

export const IS_PLAY_BUILD = BUILD_CHANNEL === "play";

export const FEATURES = {
  /** Play forbids apps that update themselves outside Google Play. */
  inAppApkUpdater: !IS_PLAY_BUILD,
  /** Wireless-ADB sideloading of the watch app is not allowed on Play. */
  watchSideloadInstaller: !IS_PLAY_BUILD,
  /**
   * Hot-linked third-party exercise GIF datasets (licences unverified or unlicensed).
   * Off everywhere: the app ships its own original animations instead.
   */
  thirdPartyExerciseMedia: false,
} as const;
