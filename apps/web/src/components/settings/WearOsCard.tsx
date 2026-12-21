import { useEffect, useState } from "react";
import { Download, Heart, RefreshCw, Watch } from "lucide-react";
import { formatBytes, checkForAppUpdate, type ReleaseAssetInfo } from "../../lib/updater";
import { getConnectedWearNodes, isWearSyncSupported, type WearNode } from "../../lib/wear-sync";
import { Badge, Button, Card, useToast } from "../ui/primitives";

const FALLBACK_WEAR_RELEASE_URL = "https://github.com/NoahSKipp/Fitness/releases/latest";

export function WearOsCard() {
  const { toast } = useToast();
  const nativeSupported = isWearSyncSupported();
  const [nodes, setNodes] = useState<WearNode[]>([]);
  const [checkingNodes, setCheckingNodes] = useState(false);
  const [wearAsset, setWearAsset] = useState<ReleaseAssetInfo | null>(null);
  const [loadingAsset, setLoadingAsset] = useState(false);

  const scanNodes = async () => {
    if (!nativeSupported) return;
    setCheckingNodes(true);
    try {
      const found = await getConnectedWearNodes();
      setNodes(found);
      if (found.length === 0) {
        toast("No paired Wear OS watch detected yet.", "info");
      }
    } finally {
      setCheckingNodes(false);
    }
  };

  useEffect(() => {
    if (nativeSupported) {
      void getConnectedWearNodes().then(setNodes).catch(() => {});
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
              Log sets, run haptic rest timers, and record live heart rate timelines directly on your watch.
            </p>
          </div>
        </div>
        {nativeSupported ? (
          <Badge tone={nodes.length > 0 ? "emerald" : "neutral"}>
            {nodes.length > 0 ? `Connected: ${nodes[0].displayName}` : "Not Connected"}
          </Badge>
        ) : (
          <Badge tone="neutral">Android App Required</Badge>
        )}
      </div>

      <div className="rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3.5 text-xs text-[#9CA3AF] space-y-2">
        <div className="flex items-start gap-2">
          <Heart className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
          <span>
            When a Wear OS watch running Anvil is connected during a workout, live BPM streams to the phone logger and an <strong className="text-[#E5E7EB]">Avg HR + Exercise Timeline</strong> chart is automatically saved to your workout and social feed card.
          </span>
        </div>
        {nativeSupported && nodes.length > 0 && (
          <div className="pt-1 flex flex-wrap gap-1.5">
            {nodes.map((n) => (
              <span
                key={n.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {n.displayName} {n.isNearby ? "(Nearby)" : ""}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {nativeSupported && (
          <Button
            size="sm"
            variant="secondary"
            disabled={checkingNodes}
            onClick={() => void scanNodes()}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingNodes ? "animate-spin" : ""}`} />
            Check Watch Connection
          </Button>
        )}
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
      </div>
    </Card>
  );
}
