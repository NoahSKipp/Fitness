import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { APP_VERSION, GITHUB_REPO, isNativeApp, isNativeIos } from "./platform";

export interface DownloadProgressEvent {
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
}

export interface AppUpdaterPlugin {
  getAppInfo(): Promise<{ versionName: string; versionCode: number; packageName: string }>;
  getPendingAuthCallback(): Promise<{ url: string | null }>;
  canInstallPackages(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  openExternalUrl(options: { url: string }): Promise<void>;
  downloadAndInstall(options: { url: string; fileName: string }): Promise<{
    started: boolean;
    needsPermission?: boolean;
    filePath?: string;
  }>;
  /** iPhone only: a sign-in page in a sheet over the app. */
  openAuthUrl(options: { url: string }): Promise<void>;
  /** iPhone only: the sideload stores that can install an update. */
  installedStores(): Promise<{ stores: string[] }>;
  /** iPhone only: hands a download, or with `source` the update list, to that store. */
  openInStore(options: { url: string; source?: boolean }): Promise<void>;
  addListener(
    eventName: "downloadProgress",
    listenerFunc: (event: DownloadProgressEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "authCallback",
    listenerFunc: (event: { url?: string }) => void
  ): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPlugin>("AppUpdater");

/** The update list that SideStore and AltStore read. Every release brings a new one. */
export const IOS_SOURCE_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/altstore.json`;

export interface ReleaseAssetInfo {
  name: string;
  url: string;
  sizeBytes: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  prerelease: boolean;
  updateAvailable: boolean;
  releaseUrl: string;
  publishedAt: string | null;
  releaseNotes: string;
  apkAsset: ReleaseAssetInfo | null;
  wearApkAsset: ReleaseAssetInfo | null;
  ipaAsset: ReleaseAssetInfo | null;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(v: string): ParsedSemver {
  const withoutPrefix = v.trim().replace(/^v/i, "");
  const [corePart, prePart] = withoutPrefix.split("-", 2);
  const core = corePart.split(".").map((p) => parseInt(p, 10));
  return {
    major: Number.isFinite(core[0]) ? core[0] : 0,
    minor: Number.isFinite(core[1]) ? core[1] : 0,
    patch: Number.isFinite(core[2]) ? core[2] : 0,
    prerelease: prePart ? prePart.split(".").filter(Boolean) : [],
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareSemver(latest, current) > 0;
}

export async function getCurrentAppVersion(): Promise<string> {
  if (isNativeApp()) {
    try {
      const info = await AppUpdater.getAppInfo();
      if (info.versionName) return info.versionName;
    } catch {
      // fall back to bundled version
    }
  }
  return APP_VERSION;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  prerelease?: boolean;
  html_url?: string;
  body?: string;
  published_at?: string;
  assets?: Array<{ name: string; browser_download_url: string; size: number }>;
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = await getCurrentAppVersion();
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json" },
  });

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error("No GitHub release published yet.");
    }
    throw new Error(`Update check failed (HTTP ${res.status})`);
  }

  const data = (await res.json()) as GitHubRelease;
  const tagName = data.tag_name ?? `v${currentVersion}`;
  const latestVersion = tagName.replace(/^v/i, "");
  const assets = data.assets ?? [];
  const apk =
    assets.find(
      (a) => a.name.toLowerCase().endsWith(".apk") && !a.name.toLowerCase().includes("wear")
    ) ?? null;
  const wearApk =
    assets.find(
      (a) => a.name.toLowerCase().endsWith(".apk") && a.name.toLowerCase().includes("wear")
    ) ?? null;

  const ipa = assets.find((a) => a.name.toLowerCase().endsWith(".ipa")) ?? null;

  return {
    currentVersion,
    latestVersion,
    tagName,
    prerelease: Boolean(data.prerelease),
    // A release can go out without the iPhone app when only that part failed to build
    updateAvailable: isNewerVersion(latestVersion, currentVersion) && (!isNativeIos() || ipa !== null),
    releaseUrl: data.html_url ?? `https://github.com/${GITHUB_REPO}/releases/latest`,
    publishedAt: data.published_at ?? null,
    releaseNotes: (data.body ?? "").trim(),
    apkAsset: apk
      ? { name: apk.name, url: apk.browser_download_url, sizeBytes: apk.size }
      : null,
    wearApkAsset: wearApk
      ? { name: wearApk.name, url: wearApk.browser_download_url, sizeBytes: wearApk.size }
      : null,
    ipaAsset: ipa ? { name: ipa.name, url: ipa.browser_download_url, sizeBytes: ipa.size } : null,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
