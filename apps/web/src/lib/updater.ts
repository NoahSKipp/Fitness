import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { APP_VERSION, GITHUB_REPO, isNativeAndroid } from "./platform";

export interface DownloadProgressEvent {
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
}

export interface AppUpdaterPlugin {
  getAppInfo(): Promise<{ versionName: string; versionCode: number; packageName: string }>;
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
  updateAvailable: boolean;
  releaseUrl: string;
  publishedAt: string | null;
  releaseNotes: string;
  apkAsset: ReleaseAssetInfo | null;
}

function parseSemver(v: string): [number, number, number] {
  const cleaned = v.trim().replace(/^v/i, "").split("-")[0];
  const parts = cleaned.split(".").map((p) => parseInt(p, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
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

  const data = (await res.json()) as {
    tag_name?: string;
    html_url?: string;
    body?: string;
    published_at?: string;
    assets?: Array<{ name: string; browser_download_url: string; size: number }>;
  };

  const tagName = data.tag_name ?? `v${currentVersion}`;
  const latestVersion = tagName.replace(/^v/i, "");
  const apk = (data.assets ?? []).find((a) => a.name.toLowerCase().endsWith(".apk")) ?? null;

  return {
    currentVersion,
    latestVersion,
    tagName,
    updateAvailable: isNewerVersion(latestVersion, currentVersion),
    releaseUrl: data.html_url ?? `https://github.com/${GITHUB_REPO}/releases/latest`,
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
