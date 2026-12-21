import { useEffect, useState } from "react";
import { FEATURES } from "../../lib/build-channel";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Server,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import {
  APP_VERSION,
  GITHUB_REPO,
  getServerUrl,
  isNativeAndroid,
  setServerUrl,
  testServerConnection,
} from "../../lib/platform";
import {
  AppUpdater,
  checkForAppUpdate,
  formatBytes,
  getCurrentAppVersion,
  type UpdateCheckResult,
} from "../../lib/updater";
import { Badge, Button, Card, Input, useToast } from "../ui/primitives";

export function AppUpdateCard() {
  const { toast } = useToast();
  const nativeAndroid = isNativeAndroid();

  const [currentVersion, setCurrentVersion] = useState(APP_VERSION);
  const [checking, setChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [needsPermission, setNeedsPermission] = useState(false);

  const [serverInput, setServerInput] = useState(() => getServerUrl());
  const [testingServer, setTestingServer] = useState(false);
  const [serverStatus, setServerStatus] = useState<string | null>(null);

  useEffect(() => {
    void getCurrentAppVersion().then(setCurrentVersion);
  }, []);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const result = await checkForAppUpdate();
      setUpdateInfo(result);
      if (result.updateAvailable) {
        toast(`Update ${result.tagName} available!`, "success");
      } else {
        toast(`You're on the latest version (v${result.currentVersion}).`, "info");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to check for updates";
      setCheckError(msg);
      toast(msg, "error");
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.apkAsset) {
      window.open(
        updateInfo?.releaseUrl ?? `https://github.com/${GITHUB_REPO}/releases/latest`,
        "_blank"
      );
      return;
    }

    if (!nativeAndroid) {
      window.open(updateInfo.apkAsset.url, "_blank");
      return;
    }

    setDownloading(true);
    setProgress(0);
    setNeedsPermission(false);
    let listener: { remove: () => Promise<void> } | null = null;
    try {
      const perm = await AppUpdater.canInstallPackages();
      if (!perm.granted) {
        setNeedsPermission(true);
        setDownloading(false);
        toast("Allow Anvil to install unknown apps, then tap Install again.", "info");
        return;
      }
      listener = await AppUpdater.addListener("downloadProgress", (evt) => {
        setProgress(Math.max(0, Math.min(100, Math.round(evt.progress))));
      });
      const res = await AppUpdater.downloadAndInstall({
        url: updateInfo.apkAsset.url,
        fileName: updateInfo.apkAsset.name,
      });
      if (res.needsPermission) {
        setNeedsPermission(true);
      } else if (res.started) {
        toast("Installer opened — confirm update on your device.", "success");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update download failed", "error");
    } finally {
      setDownloading(false);
      if (listener) await listener.remove().catch(() => {});
    }
  };

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingServer(true);
    setServerStatus(null);
    const res = await testServerConnection(serverInput);
    setTestingServer(false);
    if (res.ok) {
      setServerUrl(res.url);
      setServerInput(res.url);
      setServerStatus(`Connected (${res.latencyMs}ms${res.version ? ` · API v${res.version}` : ""})`);
      toast("Homeserver URL verified & saved!", "success");
    } else {
      setServerStatus(res.error ?? "Connection failed");
      toast(res.error ?? "Could not reach server", "error");
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-accent-soft" />
          <div>
            <h2 className="text-lg font-bold text-white">{FEATURES.inAppApkUpdater ? "App Updates & Android APK" : "Server & About"}</h2>
            <p className="text-xs text-[#a39a91]">
              {FEATURES.inAppApkUpdater ? `Check GitHub Releases (${GITHUB_REPO}) for signed APK updates and manage server connection.` : "Manage the connection to your Anvil server. App updates are delivered through Google Play."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={nativeAndroid ? "emerald" : "blue"}>
            {nativeAndroid ? "Android APK" : "Web / PWA"}
          </Badge>
          <Badge tone="neutral" className="font-code">
            v{currentVersion}
          </Badge>
        </div>
      </div>

      {/* Homeserver URL setting (always editable on Android, optional info on Web) */}
      {nativeAndroid && (
        <form
          onSubmit={handleSaveServer}
          className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3.5 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Server className="w-3.5 h-3.5 text-[#22D3EE]" />
            Connected Homeserver URL
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
              placeholder="https://fitness.yourdomain.com or http://192.168.1.50:3000"
              className="flex-1 font-code text-xs"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={testingServer}>
              {testingServer ? "Testing..." : "Test & Save"}
            </Button>
          </div>
          {serverStatus && (
            <div className="text-xs font-code text-[#a39a91]">{serverStatus}</div>
          )}
        </form>
      )}

      {FEATURES.inAppApkUpdater && (
        <>
          {/* Update Action Row */}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={handleCheckUpdates} disabled={checking || downloading}>
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
              {checking ? "Checking..." : "Check for Updates"}
            </Button>
            <a
              href={`https://github.com/${GITHUB_REPO}/releases/latest`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d1a18] border border-white/10 px-3 py-1.5 text-xs font-medium text-[#ece7e1] hover:bg-[#282421]"
            >
              GitHub Releases <ExternalLink className="w-3 h-3" />
            </a>
            {!nativeAndroid && (
              <a
                href={
                  updateInfo?.apkAsset?.url ??
                  `https://github.com/${GITHUB_REPO}/releases/latest`
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981]/15 border border-[#10B981]/30 px-3 py-1.5 text-xs font-medium text-[#34D399] hover:bg-[#10B981]/25"
              >
                <Download className="w-3.5 h-3.5" />
                Download Signed Android APK
              </a>
            )}
          </div>

          {checkError && (
            <div className="rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-3 py-2 text-xs text-[#FDA4AF]">
              {checkError}
            </div>
          )}

          {updateInfo && (
            <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                  {updateInfo.updateAvailable ? (
                    <>
                      <Download className="w-4 h-4 text-[#34D399]" />
                      New version available: {updateInfo.tagName}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
                      Up to date ({updateInfo.tagName})
                    </>
                  )}
                  {updateInfo.prerelease && (
                    <Badge tone="amber">Pre-release</Badge>
                  )}
                </div>
                {updateInfo.apkAsset && (
                  <span className="font-code text-xs text-[#8a8178]">
                    {formatBytes(updateInfo.apkAsset.sizeBytes)}
                  </span>
                )}
              </div>

              {updateInfo.releaseNotes && (
                <pre className="text-xs text-[#a39a91] whitespace-pre-wrap font-sans max-h-32 overflow-y-auto leading-relaxed">
                  {updateInfo.releaseNotes}
                </pre>
              )}

              {downloading && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-code text-accent-soft">
                    <span>Downloading APK...</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              {needsPermission && nativeAndroid && (
                <div className="rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-3 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#FBBF24]">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    Android requires permission to install updates from Anvil.
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void AppUpdater.openInstallPermissionSettings()}
                  >
                    Allow Unknown App Installs
                  </Button>
                </div>
              )}

              {updateInfo.updateAvailable && updateInfo.apkAsset && (
                <Button
                  size="sm"
                  variant="success"
                  className="w-full"
                  onClick={handleInstallUpdate}
                  disabled={downloading}
                >
                  <Download className="w-3.5 h-3.5" />
                  {nativeAndroid ? "Download & Install Update" : `Download ${updateInfo.apkAsset.name}`}
                </Button>
              )}

              <div className="text-xs text-[#8a8178]">
                Tip: Make sure your GitHub Release includes the signed `.apk` asset. Updates are installed in-place preserving your login and active workout draft.
              </div>
            </div>
          )}

          {!updateInfo && (
            <div className="text-xs text-[#8a8178]">
              {nativeAndroid
                ? "Install updates directly from GitHub Releases without losing your saved workouts or server settings."
                : "Install the signed Android APK for native barcode camera access, offline workout drafts, and one-tap in-app updates."}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
