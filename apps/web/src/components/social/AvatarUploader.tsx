import { useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { UserAvatar } from "../layout/AppShell";
import { Button, useToast } from "../ui/primitives";

export async function resizeImageToDataUrl(
  file: File,
  maxDim: number,
  quality = 0.82,
  squareCrop = false
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Unsupported image format"));
    el.src = dataUrl;
  });

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  if (squareCrop) {
    const size = maxDim;
    canvas.width = size;
    canvas.height = size;
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  } else {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }

  return canvas.toDataURL("image/jpeg", quality);
}

export async function resizePhotoDataUrl(file: File, maxDim = 960): Promise<string> {
  return resizeImageToDataUrl(file, maxDim, 0.8, false);
}

export function AvatarUploader({
  name,
  value,
  onChange,
  size = "lg",
}: {
  name?: string | null;
  value: string | null | undefined;
  onChange: (nextDataUrl: string | null) => void;
  size?: "md" | "lg";
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const resized = await resizeImageToDataUrl(file, 256, 0.82, true);
      onChange(resized);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to process image", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={name} avatarUrl={value} size={size} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFile}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <Camera className="w-3.5 h-3.5" />
          {busy ? "Processing..." : value ? "Change Photo" : "Upload Photo"}
        </Button>
        {value && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange(null)}
          >
            <Trash2 className="w-3.5 h-3.5 text-[#FB7185]" /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}
