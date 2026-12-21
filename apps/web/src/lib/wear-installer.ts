import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface WearAdbEndpoint {
  id: string;
  serviceName: string;
  host: string;
  port: number;
  kind: "pairing" | "connect" | "legacy";
}

export interface WearInstallerState {
  supported: boolean;
  hasPairedKey: boolean;
  lastHost: string | null;
  lastConnectPort: number | null;
  wifiConnected: boolean;
  discoveredEndpoints: WearAdbEndpoint[];
}

export interface WearInstallProgressEvent {
  phase: "downloading" | "connecting" | "pushing" | "installing" | "done";
  progress: number;
  bytesTransferred?: number;
  totalBytes?: number;
  message?: string;
}

export interface WearInstallResult {
  ok: boolean;
  needsPairing?: boolean;
  error?: string;
  output?: string;
  launched?: boolean;
}

interface WearInstallerPluginInterface {
  getState(): Promise<WearInstallerState>;
  startDiscovery(): Promise<{ ok: boolean; endpoints: WearAdbEndpoint[] }>;
  stopDiscovery(): Promise<{ ok: boolean }>;
  resetPairing(): Promise<{ ok: boolean }>;
  pairWatch(options: { host: string; port: number; code: string }): Promise<{
    paired: boolean;
    host: string;
  }>;
  installWearApk(options: {
    host: string;
    port: number;
    apkUrl: string;
    fileName?: string;
  }): Promise<WearInstallResult>;
  addListener(
    eventName: "wearEndpointDiscovered",
    listenerFunc: (data: { endpoints: WearAdbEndpoint[] }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearInstallProgress",
    listenerFunc: (data: WearInstallProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const WearInstaller = registerPlugin<WearInstallerPluginInterface>("WearInstaller");

export function isWearInstallerSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function getWearInstallerState(): Promise<WearInstallerState | null> {
  if (!isWearInstallerSupported()) return null;
  try {
    return await WearInstaller.getState();
  } catch {
    return null;
  }
}

export async function startWearDiscovery(): Promise<WearAdbEndpoint[]> {
  if (!isWearInstallerSupported()) return [];
  try {
    const res = await WearInstaller.startDiscovery();
    return Array.isArray(res?.endpoints) ? res.endpoints : [];
  } catch {
    return [];
  }
}

export async function stopWearDiscovery(): Promise<void> {
  if (!isWearInstallerSupported()) return;
  try {
    await WearInstaller.stopDiscovery();
  } catch {
    // non-fatal
  }
}

export async function resetWearPairing(): Promise<void> {
  if (!isWearInstallerSupported()) return;
  await WearInstaller.resetPairing();
}

export async function pairWearWatch(options: {
  host: string;
  port: number;
  code: string;
}): Promise<{ paired: boolean; host: string }> {
  return WearInstaller.pairWatch(options);
}

export async function installWearApkOnWatch(options: {
  host: string;
  port: number;
  apkUrl: string;
  fileName?: string;
}): Promise<WearInstallResult> {
  return WearInstaller.installWearApk(options);
}

export async function subscribeWearInstallerEvents(handlers: {
  onEndpoints?: (endpoints: WearAdbEndpoint[]) => void;
  onProgress?: (event: WearInstallProgressEvent) => void;
}): Promise<() => void> {
  if (!isWearInstallerSupported()) return () => {};
  const handles: PluginListenerHandle[] = [];
  try {
    if (handlers.onEndpoints) {
      handles.push(
        await WearInstaller.addListener("wearEndpointDiscovered", (data) => {
          handlers.onEndpoints?.(Array.isArray(data?.endpoints) ? data.endpoints : []);
        })
      );
    }
    if (handlers.onProgress) {
      handles.push(
        await WearInstaller.addListener("wearInstallProgress", (data) => {
          handlers.onProgress?.(data);
        })
      );
    }
  } catch {
    // ignore listener errors
  }
  return () => {
    for (const h of handles) {
      void h.remove().catch(() => {});
    }
  };
}
