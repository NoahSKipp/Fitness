import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Heart,
  RefreshCw,
  Sparkles,
  Watch,
} from "lucide-react";
import { checkForAppUpdate, formatBytes, type ReleaseAssetInfo } from "../../lib/updater";
import {
  getConnectedWearNodes,
  isWearSyncSupported,
  syncRoutinesCatalogToWear,
  type WearNode,
} from "../../lib/wear-sync";
import { useAuthStore } from "../../stores/auth-store";
import { Badge, Button, Card, cn, useToast } from "../ui/primitives";
import { WearInstallerModal } from "./WearInstallerModal";

const FALLBACK_WEAR_RELEASE_URL = "https://github.com/NoahSKipp/Fitness/releases/latest";

export function WearOsCard() {
  const { toast } = useToast();
  const weightUnit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const nativeSupported = isWearSyncSupported();
  const [nodes, setNodes] = useState<WearNode[]>([]);
  const [checkingNodes, setCheckingNodes] = useState(false);
  const [syncingRoutines, setSyncingRoutines] = useState(false);
  const [wearAsset, setWearAsset] = useState<ReleaseAssetInfo | null>(null);
  const [loadingAsset, setLoadingAsset] = useState(false);
  const [installerOpen, setInstallerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const primaryNode = nodes[0] ?? null;
  const watchHasApp = nodes.some((n) => n.hasAnvilApp === true);

  const scanNodes = async (silent = false) => {
    if (!nativeSupported) return;
    setCheckingNodes(true);
    try {
      const found = await getConnectedWearNodes();
      setNodes(found);
      if (!silent && found.length === 0) {
        toast("No paired Wear OS watch detected yet.", "info");
      } else if (!silent && found.some((n) => n.hasAnvilApp)) {
        void syncRoutinesCatalogToWear(weightUnit);
      }
    } finally {
      setCheckingNodes(false);
    }
  };

  const handleSyncRoutines = async () => {
    if (!nativeSupported) return;
    setSyncingRoutines(true);
    try {
      const sent = await syncRoutinesCatalogToWear(weightUnit);
      if (sent > 0) {
        toast("Routines synced to your watch!", "success");
      } else {
        toast("Routines cached for your watch — open Anvil on watch to refresh.", "info");
      }
    } finally {
      setSyncingRoutines(false);
    }
  };

  useEffect(() => {
    if (nativeSupported) {
      void scanNodes(true);
    }
    setLoadingAsset(true);
    void checkForAppUpdate()
      .then((res) => setWearAsset(res.wearApkAsset))
      .catch(() => {})
      .finally(() => setLoadingAsset(false));
  }, [nativeSupported]);

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Watch className="w-4 h-4 text-[#0085FF]" />
          <div>
            <h2 className="text-base font-semibold text-white">Wear OS Companion</h2>
            <p className="text-xs text-[#9CA3AF]">
              Browse routines, start workouts, log sets, run haptic rest timers, and record live heart rate timelines on your watch.
            </p>
          </div>
        </div>
        {nativeSupported ? (
          primaryNode ? (
            watchHasApp ? (
              <Badge tone="emerald">Watch Ready · {primaryNode.displayName}</Badge>
            ) : (
              <Badge tone="amber">Watch Paired · App Not Installed</Badge>
            )
          ) : (
            <Badge tone="neutral">Not Connected</Badge>
          )
        ) : (
          <Badge tone="neutral">Android App Required</Badge>
        )}
      </div>

      <div className="rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3.5 text-xs text-[#9CA3AF] space-y-2">
        <div className="flex items-start gap-2">
          <Heart className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
          <span>
            When a Wear OS watch running Anvil is connected during a workout, live BPM streams to the phone logger and an{" "}
            <strong className="text-[#E5E7EB]">Avg HR + Exercise Timeline</strong> chart is automatically saved to your workout and social feed card.
          </span>
        </div>
        {nativeSupported && nodes.length > 0 && (
          <div className="pt-1 flex flex-wrap gap-1.5">
            {nodes.map((n) => (
              <span
                key={n.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                  n.hasAnvilApp
                    ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-300"
                    : "bg-amber-500/15 border-amber-500/25 text-amber-300"
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    n.hasAnvilApp ? "bg-emerald-400" : "bg-amber-400"
                  )}
                />
                {n.displayName}
                {n.hasAnvilApp ? " · Anvil Installed" : " · Needs Install"}
                {n.isNearby ? " (Nearby)" : ""}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {nativeSupported ? (
          <>
            <Button size="sm" onClick={() => setInstallerOpen(true)}>
              {watchHasApp ? (
                <Download className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {watchHasApp ? "Update Watch App" : "Automatic Watch Installer"}
            </Button>
            {watchHasApp && (
              <Button
                size="sm"
                variant="secondary"
                disabled={syncingRoutines}
                onClick={() => void handleSyncRoutines()}
              >
                <RefreshCw className={cn("w-3.5 h-3.5", syncingRoutines && "animate-spin")} />
                {syncingRoutines ? "Syncing..." : "Sync Routines to Watch"}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={checkingNodes}
              onClick={() => void scanNodes(false)}
            >
              <RefreshCw className={cn("w-3.5 h-3.5", checkingNodes && "animate-spin")} />
              Check Connection
            </Button>
            <a
              href={wearAsset?.url ?? FALLBACK_WEAR_RELEASE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1C1E] hover:bg-[#262629] border border-white/[0.06] px-3 h-8 text-xs font-medium text-[#D4D4D8] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {wearAsset ? `Manual APK (${formatBytes(wearAsset.sizeBytes)})` : "Manual APK"}
            </a>
          </>
        ) : (
          <a
            href={wearAsset?.url ?? FALLBACK_WEAR_RELEASE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0085FF] hover:bg-[#1A94FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {wearAsset
              ? `Download Wear OS APK (${formatBytes(wearAsset.sizeBytes)})`
              : loadingAsset
              ? "Checking Wear OS APK..."
              : "Download Wear OS APK"}
          </a>
        )}
      </div>

      {/* Inline Collapsible Watch Setup Guide (visible on Android & Web/PWA) */}
      <div className="border-t border-white/[0.06] pt-3">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
        >
          {guideOpen ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          Watch Setup Guide (What to enable on your watch)
        </button>

        {guideOpen && (
          <div className="mt-3 rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3.5 space-y-2.5 text-xs text-[#D4D4D8]">
            <ol className="space-y-2 pl-4 list-decimal leading-relaxed">
              <li>
                <strong className="text-white">Connect to the same Wi-Fi:</strong> On your watch, open{" "}
                <em>Settings → Connections → Wi-Fi</em> and join the same network as your phone.
              </li>
              <li>
                <strong className="text-white">Enable Developer options:</strong>
                <ul className="mt-1 space-y-1 pl-4 list-disc text-[#9CA3AF]">
                  <li>
                    <strong className="text-[#E5E7EB]">Samsung Galaxy Watch:</strong>{" "}
                    <em>Settings → About watch → Software information</em> → tap <em>Software version</em> 7×.
                  </li>
                  <li>
                    <strong className="text-[#E5E7EB]">Pixel Watch / Wear OS 3–5:</strong>{" "}
                    <em>Settings → System → About → Versions</em> → tap <em>Build number</em> 7×.
                  </li>
                </ul>
              </li>
              <li>
                <strong className="text-white">Turn on Wireless debugging:</strong> Open{" "}
                <em>Settings → Developer options</em>, turn ON <em>ADB debugging</em>, then turn ON{" "}
                <em>Wireless debugging</em> (<em>Always allow on this network</em>).
              </li>
              <li>
                <strong className="text-white">One-time pairing:</strong> Tap <em>Pair new device</em> on the watch, enter the Pairing IP, Port &amp; 6-digit code in the{" "}
                <strong className="text-[#60A5FA]">Automatic Watch Installer</strong>, then enter the main Wireless debugging port to push &amp; launch Anvil.
              </li>
              <li>
                <strong className="text-white">After installing:</strong> Tap <em>Allow</em> for Body Sensors / Heart Rate on the watch, then turn <em>Wireless debugging</em> OFF to save battery.
              </li>
            </ol>
            {!nativeSupported && (
              <p className="text-[11px] text-[#8E8E93] pt-1 border-t border-white/[0.06]">
                Open the <strong className="text-[#D4D4D8]">Anvil Android app</strong> on your phone to use the one-tap Automatic Watch Installer directly over Wi-Fi, or install the APK manually with <code>adb install</code>.
              </p>
            )}
          </div>
        )}
      </div>

      {nativeSupported && (
        <WearInstallerModal
          open={installerOpen}
          onOpenChange={setInstallerOpen}
          initialAsset={wearAsset}
          isUpdate={watchHasApp}
          onInstalled={() => void scanNodes(true)}
        />
      )}
    </Card>
  );
}
