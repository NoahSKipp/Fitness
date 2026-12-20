import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { APP_VERSION, GITHUB_REPO, isNativeAndroid } from "./platform";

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
  if (isNativeAndroid()) {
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
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=20`, {
    headers: { Accept: "application/vnd.github+json" },
  });

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error("No GitHub release published yet.");
    }
    throw new Error(`Update check failed (HTTP ${res.status})`);
  }

  const allReleases = ((await res.json()) as GitHubRelease[]).filter((r) => !r.draft && Boolean(r.tag_name));
  if (allReleases.length === 0) {
    throw new Error("No GitHub release published yet.");
  }

  const anvilReleases = allReleases.filter((r) => {
    const hasAnvilApk = (r.assets ?? []).some((a) => {
      const lower = a.name.toLowerCase();
      return lower.startsWith("anvil-") && lower.endsWith(".apk");
    });
    const isAnvilName = (r.name ?? "").toLowerCase().startsWith("anvil");
    return hasAnvilApk || isAnvilName;
  });

  const candidates = anvilReleases.length > 0 ? anvilReleases : allReleases;
  candidates.sort((a, b) => compareSemver(b.tag_name ?? "0.0.0", a.tag_name ?? "0.0.0"));
  const data = candidates[0];

  const tagName = data.tag_name ?? `v${currentVersion}`;
  const latestVersion = tagName.replace(/^v/i, "");
  const apk = (data.assets ?? []).find((a) => a.name.toLowerCase().endsWith(".apk")) ?? null;

  return {
    currentVersion,
    latestVersion,
    tagName,
    prerelease: Boolean(data.prerelease),
    updateAvailable: isNewerVersion(latestVersion, currentVersion),
    releaseUrl: data.html_url ?? `https://github.com/${GITHUB_REPO}/releases`,
    publishedAt: data.published_at ?? null,
    releaseNotes: (data.body ?? "").trim(),
    apkAsset: apk
      ? { name: apk.name, url: apk.browser_download_url, sizeBytes: apk.size }
      : null,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
