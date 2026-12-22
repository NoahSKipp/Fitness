import { useEffect, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { renderShareCard, shareImage, type ShareCardData } from "../../lib/share-card";
import { Button, Modal, Skeleton, useToast } from "../ui/primitives";

export function ShareCardModal({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ShareCardData | null;
}) {
  const { toast } = useToast();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !data) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    setBlob(null);
    setUrl(null);
    renderShareCard(data)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
      })
      .catch((err) => toast(err instanceof Error ? err.message : "Could not render the card", "error"));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data]);

  const filename = `anvil-${(data?.title ?? "workout").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;

  const share = async () => {
    if (!blob) return;
    const ok = await shareImage(blob, filename, `${data?.title ?? "Workout"} on Anvil`);
    if (!ok) toast("Sharing isn't available here. Use Save image, or press and hold the picture.", "info");
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Share workout" maxWidth="max-w-md">
      <div className="space-y-4">
        {url ? (
          <img src={url} alt="Workout share card" className="mx-auto w-full max-w-[22rem] rounded-2xl border border-white/10" />
        ) : (
          <Skeleton className="mx-auto aspect-[4/5] w-full max-w-[22rem] rounded-2xl" />
        )}
        <div className="flex gap-2">
          <Button className="flex-1" onClick={share} disabled={!blob}>
            <Share2 className="w-4 h-4" /> Share
          </Button>
          {url && (
            <a
              href={url}
              download={filename}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/[0.06]"
            >
              <Download className="w-4 h-4" /> Save image
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
