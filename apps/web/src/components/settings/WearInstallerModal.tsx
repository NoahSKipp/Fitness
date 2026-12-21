import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Heart,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Watch,
  Wifi,
  WifiOff,
} from "lucide-react";
import { checkForAppUpdate, formatBytes, type ReleaseAssetInfo } from "../../lib/updater";
import {
  getWearInstallerState,
  installWearApkOnWatch,
  pairWearWatch,
  resetWearPairing,
  startWearDiscovery,
  stopWearDiscovery,
  subscribeWearInstallerEvents,
  type WearAdbEndpoint,
  type WearInstallProgressEvent,
} from "../../lib/wear-installer";
import { Badge, Button, Input, Label, Modal, cn, useToast } from "../ui/primitives";

const PHASE_LABELS: Record<WearInstallProgressEvent["phase"], string> = {
  downloading: "Downloading Wear OS APK",
  connecting: "Connecting over Wireless ADB",
  pushing: "Pushing APK to watch",
  installing: "Installing & launching on watch",
  done: "Installed on watch",
};

const PHASE_ORDER: WearInstallProgressEvent["phase"][] = [
  "downloading",
  "connecting",
  "pushing",
  "installing",
];

function parsePort(raw: string): number {
  const n = parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

function splitHostInput(rawHost: string, currentPort: string): { host: string; port: string } {
  const trimmed = rawHost.trim();
  const ipv4Match = trimmed.match(/^([^:\s]+):(\d{1,5})$/);
  if (ipv4Match) {
    return { host: ipv4Match[1], port: ipv4Match[2] };
  }
  return { host: rawHost, port: currentPort };
}

export function WearInstallerModal({
  open,
  onOpenChange,
  initialAsset,
  isUpdate,
  onInstalled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialAsset: ReleaseAssetInfo | null;
  isUpdate?: boolean;
  onInstalled: () => void;
}) {
  const { toast } = useToast();
  const step3Ref = useRef<HTMLDivElement>(null);

  const [asset, setAsset] = useState<ReleaseAssetInfo | null>(initialAsset);
  const [loadingAsset, setLoadingAsset] = useState(false);

  const [wifiConnected, setWifiConnected] = useState(true);
  const [hasPairedKey, setHasPairedKey] = useState(false);
  const [endpoints, setEndpoints] = useState<WearAdbEndpoint[]>([]);
  const [scanning, setScanning] = useState(false);

  const [step1Open, setStep1Open] = useState(true);
  const [step2Open, setStep2Open] = useState(true);
  const [watchFlavor, setWatchFlavor] = useState<"samsung" | "pixel">("samsung");

  // Step 2: Pair inputs
  const [pairHost, setPairHost] = useState("");
  const [pairPort, setPairPort] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [pairTouched, setPairTouched] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);

  // Step 3: Connect/install inputs
  const [connectHost, setConnectHost] = useState("");
  const [connectPort, setConnectPort] = useState("");
  const [connectTouched, setConnectTouched] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<WearInstallProgressEvent | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [needsPairingBanner, setNeedsPairingBanner] = useState(false);
  const [installSucceeded, setInstallSucceeded] = useState(false);
  const [launchedOnWatch, setLaunchedOnWatch] = useState(false);

  useEffect(() => {
    if (initialAsset) setAsset(initialAsset);
  }, [initialAsset]);

  const refreshAsset = async () => {
    setLoadingAsset(true);
    try {
      const res = await checkForAppUpdate();
      setAsset(res.wearApkAsset);
      if (!res.wearApkAsset) {
        toast("Latest release does not include a Wear OS APK yet.", "info");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to fetch latest Wear OS APK.", "error");
    } finally {
      setLoadingAsset(false);
    }
  };

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    let cleanupListeners: (() => void) | null = null;

    setInstallError(null);
    setPairError(null);
    setNeedsPairingBanner(false);
    setInstallSucceeded(false);
    setInstallProgress(null);

    if (!initialAsset) {
      void refreshAsset();
    }

    void (async () => {
      const state = await getWearInstallerState();
      if (cancelled) return;
      if (state) {
        setWifiConnected(state.wifiConnected);
        setHasPairedKey(state.hasPairedKey);
        setStep1Open(!state.hasPairedKey);
        setStep2Open(!state.hasPairedKey);
        if (state.lastHost) {
          setPairHost((prev) => prev || state.lastHost || "");
          setConnectHost((prev) => prev || state.lastHost || "");
        }
        if (state.lastConnectPort) {
          setConnectPort((prev) => prev || String(state.lastConnectPort));
        }
        if (state.discoveredEndpoints.length > 0) {
          setEndpoints(state.discoveredEndpoints);
        }
      }

      cleanupListeners = await subscribeWearInstallerEvents({
        onEndpoints: (list) => {
          if (!cancelled) setEndpoints(list);
        },
        onProgress: (ev) => {
          if (!cancelled) setInstallProgress(ev);
        },
      });

      if (!cancelled) {
        setScanning(true);
        const initial = await startWearDiscovery();
        if (!cancelled && initial.length > 0) {
          setEndpoints(initial);
        }
      }
    })();

    return () => {
      cancelled = true;
      setScanning(false);
      void stopWearDiscovery();
      cleanupListeners?.();
    };
  }, [open]);

  const pairingEndpoints = useMemo(
    () => endpoints.filter((e) => e.kind === "pairing"),
    [endpoints]
  );
  const connectEndpoints = useMemo(
    () => endpoints.filter((e) => e.kind === "connect" || e.kind === "legacy"),
    [endpoints]
  );

  // Auto-fill pairing endpoint once detected if user hasn't typed manually
  useEffect(() => {
    if (!pairTouched && pairingEndpoints.length > 0) {
      const ep = pairingEndpoints[0];
      setPairHost(ep.host);
      setPairPort(String(ep.port));
    }
  }, [pairingEndpoints, pairTouched]);

  // Auto-fill connect endpoint once detected if user hasn't typed manually
  useEffect(() => {
    if (!connectTouched && connectEndpoints.length > 0) {
      const ep = connectEndpoints[0];
      setConnectHost(ep.host);
      setConnectPort(String(ep.port));
    }
  }, [connectEndpoints, connectTouched]);

  const handlePair = async () => {
    setPairError(null);
    const cleanCode = pairCode.replace(/[\s-]/g, "");
    const parsedHost = splitHostInput(pairHost, pairPort);
    const portNum = parsePort(parsedHost.port);
    if (!parsedHost.host.trim() || portNum < 1 || portNum > 65535) {
      setPairError("Enter the Pairing IP and Port shown under 'Pair new device' on your watch.");
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      setPairError("Enter the 6-digit pairing code shown on your watch.");
      return;
    }

    setPairing(true);
    try {
      const res = await pairWearWatch({
        host: parsedHost.host.trim(),
        port: portNum,
        code: cleanCode,
      });
      setHasPairedKey(true);
      setNeedsPairingBanner(false);
      setPairCode("");
      setPairHost(res.host);
      setConnectHost((prev) => prev || res.host);
      setStep2Open(false);
      toast("Watch paired! Now enter the Connect Port in Step 3.", "success");
      setTimeout(() => {
        step3Ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 150);
    } catch (err) {
      setPairError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setPairing(false);
    }
  };

  const handleResetPairing = async () => {
    try {
      await resetWearPairing();
      setHasPairedKey(false);
      setStep2Open(true);
      setNeedsPairingBanner(false);
      setPairError(null);
      toast("Saved watch pairing key cleared.", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to reset pairing.", "error");
    }
  };

  const handleInstall = async () => {
    setInstallError(null);
    setNeedsPairingBanner(false);
    setInstallSucceeded(false);

    if (!asset?.url) {
      setInstallError("Latest Wear OS APK URL is not loaded yet. Tap Refresh above.");
      return;
    }

    const parsedHost = splitHostInput(connectHost, connectPort);
    const portNum = parsePort(parsedHost.port);
    if (!parsedHost.host.trim() || portNum < 1 || portNum > 65535) {
      setInstallError("Enter your watch IP address and Connect Port from the Wireless debugging screen.");
      return;
    }

    setInstalling(true);
    setInstallProgress({ phase: "downloading", progress: 0, message: "Preparing Wear OS APK..." });
    try {
      const res = await installWearApkOnWatch({
        host: parsedHost.host.trim(),
        port: portNum,
        apkUrl: asset.url,
        fileName: asset.name,
      });
      if (res.ok) {
        setHasPairedKey(true);
        setInstallSucceeded(true);
        setLaunchedOnWatch(Boolean(res.launched));
        setInstallProgress({ phase: "done", progress: 100, message: "Installed & launched on watch!" });
        toast("Anvil Wear OS app installed!", "success");
        onInstalled();
      } else {
        setInstallProgress(null);
        setInstallError(res.error ?? "Installation failed.");
        if (res.needsPairing) {
          setNeedsPairingBanner(true);
          setStep2Open(true);
        }
      }
    } catch (err) {
      setInstallProgress(null);
      setInstallError(err instanceof Error ? err.message : "Installation failed.");
    } finally {
      setInstalling(false);
    }
  };

  const activePhaseIdx = installProgress
    ? installProgress.phase === "done"
      ? PHASE_ORDER.length
      : PHASE_ORDER.indexOf(installProgress.phase)
    : -1;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!installing) onOpenChange(next);
      }}
      title={isUpdate ? "Update Wear OS Watch App" : "Automatic Watch Installer"}
      description="Installs Anvil directly onto your paired Wear OS watch over Wi-Fi — no PC or Play Store needed."
      fullScreenMobile
      maxWidth="max-w-xl"
    >
      <div className="space-y-4 pb-4">
        {/* Top Status Strip */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3">
          <Badge tone={wifiConnected ? "emerald" : "amber"}>
            {wifiConnected ? (
              <>
                <Wifi className="w-3 h-3" /> Wi-Fi Ready
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3" /> Same Wi-Fi Required
              </>
            )}
          </Badge>

          {asset ? (
            <Badge tone="blue" className="font-mono">
              <Download className="w-3 h-3" /> {asset.name} · {formatBytes(asset.sizeBytes)}
            </Badge>
          ) : (
            <button
              type="button"
              onClick={() => void refreshAsset()}
              disabled={loadingAsset}
              className="inline-flex items-center gap-1 rounded-md bg-[#1C1C1E] px-2 py-0.5 text-[11px] font-medium text-[#8E8E93] hover:text-white cursor-pointer"
            >
              <RefreshCw className={cn("w-3 h-3", loadingAsset && "animate-spin")} />
              {loadingAsset ? "Loading APK..." : "Refresh APK"}
            </button>
          )}

          <div className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[#8E8E93]">
            <Radar className={cn("w-3.5 h-3.5 text-[#0085FF]", scanning && "animate-pulse")} />
            <span>
              {endpoints.length > 0
                ? `${endpoints.length} endpoint${endpoints.length === 1 ? "" : "s"} found`
                : "Scanning Wi-Fi..."}
            </span>
          </div>
        </div>

        {/* Success Screen */}
        {installSucceeded && (
          <div className="rounded-2xl bg-[#0F241D]/80 border border-[#10B981]/35 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-white">
                  Anvil is installed{launchedOnWatch ? " & open" : ""} on your watch!
                </div>
                <p className="text-xs text-[#A7F3D0]">
                  Finish these quick checks on your watch so live heart rate & rest timers work smoothly:
                </p>
              </div>
            </div>
            <ol className="space-y-1.5 pl-8 text-xs text-[#D1FAE5] list-decimal">
              <li>
                <span className="inline-flex items-center gap-1">
                  <Heart className="w-3 h-3 text-rose-400 inline" />
                  Tap <strong>Allow</strong> when asked for Body Sensors / Heart Rate permission.
                </span>
              </li>
              <li>
                Turn <strong>Wireless debugging OFF</strong> on your watch to save battery and stay secure.
              </li>
              <li>
                For future updates, just turn Wireless debugging back ON and tap{" "}
                <strong>Update Watch App</strong> — no re-pairing needed.
              </li>
            </ol>
            <div className="flex justify-end pt-1">
              <Button size="sm" variant="success" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        )}

        {/* Step 1 — Prepare Your Watch */}
        <section className="rounded-2xl bg-[#0C0C0E] border border-white/[0.07] overflow-hidden">
          <button
            type="button"
            onClick={() => setStep1Open((v) => !v)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer hover:bg-white/[0.02]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-6 h-6 rounded-full bg-[#1C1C1E] border border-white/10 text-xs font-semibold text-white flex items-center justify-center shrink-0">
                1
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">Prepare Your Watch</div>
                <div className="text-[11px] text-[#8E8E93]">Enable Wi-Fi, Developer options & Wireless debugging</div>
              </div>
            </div>
            {step1Open ? (
              <ChevronDown className="w-4 h-4 text-[#8E8E93] shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#8E8E93] shrink-0" />
            )}
          </button>

          {step1Open && (
            <div className="px-4 pb-4 pt-1 border-t border-white/[0.06] space-y-3 text-xs text-[#D4D4D8]">
              <div className="flex gap-1.5 pt-2">
                <button
                  type="button"
                  onClick={() => setWatchFlavor("samsung")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer",
                    watchFlavor === "samsung"
                      ? "bg-[#0085FF]/15 border-[#0085FF]/40 text-[#60A5FA]"
                      : "bg-[#161618] border-white/[0.08] text-[#8E8E93] hover:text-white"
                  )}
                >
                  Samsung Galaxy Watch
                </button>
                <button
                  type="button"
                  onClick={() => setWatchFlavor("pixel")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer",
                    watchFlavor === "pixel"
                      ? "bg-[#0085FF]/15 border-[#0085FF]/40 text-[#60A5FA]"
                      : "bg-[#161618] border-white/[0.08] text-[#8E8E93] hover:text-white"
                  )}
                >
                  Pixel Watch / Wear OS 3–5
                </button>
              </div>

              <ol className="space-y-2 pl-4 list-decimal leading-relaxed">
                <li>
                  Connect your watch to the <strong className="text-white">same Wi-Fi network</strong> as this phone (on watch: <em>Settings → Connections → Wi-Fi</em>; temporarily turn off Bluetooth if the watch won&apos;t join Wi-Fi).
                </li>
                {watchFlavor === "samsung" ? (
                  <li>
                    Unlock Developer options: <em>Settings → About watch → Software information</em> → tap{" "}
                    <strong className="text-white">Software version 7 times</strong>.
                  </li>
                ) : (
                  <li>
                    Unlock Developer options: <em>Settings → System → About → Versions</em> → tap{" "}
                    <strong className="text-white">Build number 7 times</strong>.
                  </li>
                )}
                <li>
                  Go back and open <strong className="text-white">Settings → Developer options</strong> on your watch.
                </li>
                <li>
                  Turn ON <strong className="text-white">ADB debugging</strong>, then turn ON{" "}
                  <strong className="text-white">Wireless debugging</strong> (tap{" "}
                  <em>Always allow on this network</em> if prompted).
                </li>
              </ol>
            </div>
          )}
        </section>

        {/* Step 2 — Pair Watch (First Time Only) */}
        <section className="rounded-2xl bg-[#0C0C0E] border border-white/[0.07] overflow-hidden">
          <button
            type="button"
            onClick={() => setStep2Open((v) => !v)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer hover:bg-white/[0.02]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={cn(
                  "w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 border",
                  hasPairedKey
                    ? "bg-[#10B981]/20 border-[#10B981]/40 text-[#34D399]"
                    : "bg-[#1C1C1E] border-white/10 text-white"
                )}
              >
                {hasPairedKey ? <CheckCircle2 className="w-3.5 h-3.5" /> : "2"}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">Pair Watch</span>
                  <Badge tone={hasPairedKey ? "emerald" : "neutral"}>
                    {hasPairedKey ? "Paired" : "First Time Only"}
                  </Badge>
                </div>
                <div className="text-[11px] text-[#8E8E93]">
                  One-time Wireless ADB pairing code handshake
                </div>
              </div>
            </div>
            {step2Open ? (
              <ChevronDown className="w-4 h-4 text-[#8E8E93] shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#8E8E93] shrink-0" />
            )}
          </button>

          {step2Open && (
            <div className="px-4 pb-4 pt-3 border-t border-white/[0.06] space-y-3">
              {needsPairingBanner && (
                <div className="flex items-start gap-2 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-2.5 text-xs text-[#FBBF24]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Your watch requested pairing before installing. Enter the pairing code below first.</span>
                </div>
              )}

              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                On your watch inside <strong className="text-white">Wireless debugging</strong>, tap{" "}
                <strong className="text-white">Pair new device</strong>. Keep that screen open while pairing.
              </p>

              {pairingEndpoints.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pairingEndpoints.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => {
                        setPairTouched(false);
                        setPairHost(ep.host);
                        setPairPort(String(ep.port));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#10B981]/15 border border-[#10B981]/30 px-2.5 py-1 text-[11px] font-medium text-[#34D399] cursor-pointer hover:bg-[#10B981]/25"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#34D399]" />
                      Detected watch pairing at {ep.host}:{ep.port}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <Label>Pairing IP</Label>
                  <Input
                    value={pairHost}
                    onChange={(e) => {
                      const split = splitHostInput(e.target.value, pairPort);
                      setPairTouched(true);
                      setPairHost(split.host);
                      if (split.port !== pairPort) setPairPort(split.port);
                    }}
                    placeholder="192.168.1.42"
                    className="font-mono text-xs"
                  />
                </div>
                <div>
                  <Label>Pairing Port</Label>
                  <Input
                    inputMode="numeric"
                    value={pairPort}
                    onChange={(e) => {
                      setPairTouched(true);
                      setPairPort(e.target.value.replace(/\D/g, "").slice(0, 5));
                    }}
                    placeholder="37891"
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <Label>6-Digit Pairing Code</Label>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="font-mono text-base tracking-[0.35em] text-center"
                />
              </div>

              {pairError && (
                <div className="rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-3 py-2 text-xs text-[#FDA4AF]">
                  {pairError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                {hasPairedKey ? (
                  <button
                    type="button"
                    onClick={() => void handleResetPairing()}
                    className="inline-flex items-center gap-1 text-[11px] text-[#8E8E93] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset saved pairing
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#6E6E73]">
                    <ShieldCheck className="w-3.5 h-3.5" /> Key stays locally on this phone
                  </span>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pairing || pairCode.length !== 6}
                  onClick={() => void handlePair()}
                >
                  {pairing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Pairing...
                    </>
                  ) : (
                    "Pair Watch"
                  )}
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* Step 3 — Install & Launch Watch App */}
        <section
          ref={step3Ref}
          className="rounded-2xl bg-[#0C0C0E] border border-white/[0.07] p-4 space-y-3"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#0085FF]/20 border border-[#0085FF]/40 text-xs font-semibold text-[#60A5FA] flex items-center justify-center shrink-0">
              3
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Install & Launch Watch App</div>
              <div className="text-[11px] text-[#8E8E93]">
                Use the main IP &amp; port on the Wireless debugging screen (not the pairing port)
              </div>
            </div>
          </div>

          {connectEndpoints.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {connectEndpoints.map((ep) => {
                const selected = connectHost === ep.host && connectPort === String(ep.port);
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      setConnectTouched(false);
                      setConnectHost(ep.host);
                      setConnectPort(String(ep.port));
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors",
                      selected
                        ? "bg-[#0085FF]/20 border-[#0085FF]/50 text-white"
                        : "bg-[#161618] border-white/[0.1] text-[#9CA3AF] hover:text-white"
                    )}
                  >
                    <Watch className="w-3 h-3 text-[#0085FF]" />
                    {ep.host}:{ep.port}
                    <span className="text-[10px] opacity-70">
                      ({ep.kind === "legacy" ? "ADB" : "TLS"})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <Label>Watch IP</Label>
              <Input
                value={connectHost}
                onChange={(e) => {
                  const split = splitHostInput(e.target.value, connectPort);
                  setConnectTouched(true);
                  setConnectHost(split.host);
                  if (split.port !== connectPort) setConnectPort(split.port);
                }}
                placeholder="192.168.1.42"
                className="font-mono text-xs"
              />
            </div>
            <div>
              <Label>Connect Port</Label>
              <Input
                inputMode="numeric"
                value={connectPort}
                onChange={(e) => {
                  setConnectTouched(true);
                  setConnectPort(e.target.value.replace(/\D/g, "").slice(0, 5));
                }}
                placeholder="41235"
                className="font-mono text-xs"
              />
            </div>
          </div>

          {installProgress && installProgress.phase !== "done" && (
            <div className="rounded-xl bg-[#161618] border border-white/[0.06] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-white flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0085FF]" />
                  {installProgress.message ?? PHASE_LABELS[installProgress.phase]}
                </span>
                <span className="font-mono text-[11px] text-[#60A5FA]">
                  {installProgress.bytesTransferred && installProgress.totalBytes
                    ? `${formatBytes(installProgress.bytesTransferred)} / ${formatBytes(installProgress.totalBytes)}`
                    : `${installProgress.progress}%`}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className={cn(
                    "h-full bg-[#0085FF] transition-all duration-150",
                    (installProgress.phase === "connecting" || installProgress.phase === "installing") &&
                      "animate-pulse"
                  )}
                  style={{
                    width:
                      installProgress.phase === "connecting"
                        ? "35%"
                        : `${Math.max(5, installProgress.progress)}%`,
                  }}
                />
              </div>
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {PHASE_ORDER.map((phase, idx) => {
                  const done = idx < activePhaseIdx;
                  const active = idx === activePhaseIdx;
                  return (
                    <div
                      key={phase}
                      className={cn(
                        "truncate text-center",
                        done && "text-[#34D399]",
                        active && "text-white font-semibold",
                        !done && !active && "text-[#6E6E73]"
                      )}
                    >
                      {done ? "✓ " : ""}
                      {phase === "downloading"
                        ? "Download"
                        : phase === "connecting"
                        ? "Connect"
                        : phase === "pushing"
                        ? "Push"
                        : "Install"}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {installError && (
            <div className="rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-3 py-2 text-xs text-[#FDA4AF]">
              {installError}
            </div>
          )}

          <Button
            size="lg"
            className="w-full"
            disabled={installing || !asset?.url}
            onClick={() => void handleInstall()}
          >
            {installing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Installing on Watch...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                {isUpdate ? "Update Watch App" : "Download & Install on Watch"}
              </>
            )}
          </Button>
        </section>
      </div>
    </Modal>
  );
}
