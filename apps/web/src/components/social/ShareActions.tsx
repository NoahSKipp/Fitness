import { useEffect, useState } from "react";
import { ClipboardCopy, Download, Share2, Users } from "lucide-react";
import { shareImage } from "../../lib/share-card";
import { hasNativeImageShare, nativeSaveImage, nativeShareImage, shareTargets, type ShareTarget } from "../../lib/native-image";
import { useToast } from "../ui/primitives";

function ShareAction({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-[4.5rem] shrink-0 flex-col items-center gap-1.5 text-xs font-medium text-ink-soft cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
    >
      <span className="flex h-13 w-13 items-center justify-center overflow-hidden rounded-full bg-raised">{icon}</span>
      <span className="w-full truncate text-center">{label}</span>
    </button>
  );
}

/** Row of round buttons: installed apps, the share sheet, save and copy as text. */
export function ShareActions({
  blob,
  filename,
  caption,
  text,
  onUsed,
  onPost,
}: {
  /** Null while the picture is still being drawn. */
  blob: Blob | null;
  filename: string;
  caption: string;
  /** Adds "Copy text" when given. */
  text?: () => string;
  onUsed?: () => void;
  /** Adds "Post to feed" when given. */
  onPost?: () => void;
}) {
  const { toast } = useToast();
  const [targets, setTargets] = useState<ShareTarget[]>([]);
  useEffect(() => {
    void shareTargets().then(setTargets);
  }, []);

  const share = async (target?: string) => {
    if (!blob) return;
    onUsed?.();
    try {
      if (hasNativeImageShare()) {
        await nativeShareImage(blob, filename, caption, target);
        return;
      }
      const ok = await shareImage(blob, filename, caption);
      if (!ok) toast("Sharing isn't available here. Use Save instead.", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not share the picture", "error");
    }
  };

  const save = async () => {
    if (!blob) return;
    onUsed?.();
    try {
      if (hasNativeImageShare()) {
        toast(`Saved to ${await nativeSaveImage(blob, filename)}`, "success");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast("Image saved", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the image", "error");
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text!());
      toast("Copied as text", "success");
    } catch {
      toast("Could not copy the text", "error");
    }
  };

  return (
    <div className="-mx-4 flex gap-1 overflow-x-auto px-4 no-scrollbar sm:-mx-5 sm:px-5">
      {onPost && <ShareAction label="Anvil feed" icon={<Users className="h-5 w-5" />} onClick={onPost} />}
      {targets.map((t) => (
        <ShareAction
          key={t.id}
          label={t.label}
          icon={<img src={t.icon} alt="" className="h-full w-full object-cover" />}
          disabled={!blob}
          onClick={() => void share(t.id)}
        />
      ))}
      <ShareAction
        label={targets.length > 0 ? "More" : "Share"}
        icon={<Share2 className="h-5 w-5" />}
        disabled={!blob}
        onClick={() => void share()}
      />
      <ShareAction label="Save" icon={<Download className="h-5 w-5" />} disabled={!blob} onClick={() => void save()} />
      {text && <ShareAction label="Copy text" icon={<ClipboardCopy className="h-5 w-5" />} onClick={() => void copyText()} />}
    </div>
  );
}
