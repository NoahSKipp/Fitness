import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Columns2, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import { useAuthStore } from "../../stores/auth-store";
import { formatWeight, toKg } from "@anvil/shared";
import { resizePhotoDataUrl } from "../social/AvatarUploader";
import { Button, Input, Label, Modal, SegmentedTabs, Textarea, cn, useToast } from "../ui/primitives";

type Pose = "front" | "side" | "back" | "other";
interface Photo {
  id: string;
  taken_date: string;
  pose: Pose;
  weight_kg: number | null;
  note: string | null;
  image: string;
}

const POSES: Array<{ id: Pose; label: string }> = [
  { id: "front", label: "Front" },
  { id: "side", label: "Side" },
  { id: "back", label: "Back" },
  { id: "other", label: "Other" },
];

const today = () => new Date().toISOString().slice(0, 10);
const prettyDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function ProgressPhotosModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<string | null>(null);
  const [pose, setPose] = useState<Pose>("front");
  const [date, setDate] = useState(today());
  const [weight, setWeight] = useState("");
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [compare, setCompare] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["progress-photos"],
    queryFn: () => apiGet<{ photos: Photo[] }>("/api/v1/progress-photos"),
    enabled: open,
  });
  const photos = data?.photos ?? [];

  const addMutation = useMutation({
    mutationFn: () => {
      const w = parseFloat(weight.replace(",", "."));
      const kg = Number.isFinite(w) && w > 0 ? toKg(w, unit) : null;
      return apiPost("/api/v1/progress-photos", {
        image: draft,
        taken_date: date,
        pose,
        weight_kg: kg,
        note: note.trim() || null,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["progress-photos"] });
      setDraft(null);
      setWeight("");
      setNote("");
      toast("Photo saved", "success");
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Could not save photo", "error"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/api/v1/progress-photos/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["progress-photos"] });
      setViewing(null);
    },
  });

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setDraft(await resizePhotoDataUrl(file, 1080));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read that photo", "error");
    }
  };

  const togglePick = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-1), id]));

  const comparePair = picked
    .map((id) => photos.find((p) => p.id === id))
    .filter((p): p is Photo => Boolean(p))
    .sort((a, b) => a.taken_date.localeCompare(b.taken_date));

  const caption = (p: Photo) =>
    `${prettyDate(p.taken_date)}${p.weight_kg ? ` · ${formatWeight(p.weight_kg, unit).toFixed(1)} ${unit}` : ""}`;

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setDraft(null);
          setViewing(null);
          setCompare(false);
          setPicked([]);
        }
        onOpenChange(o);
      }}
      title="Progress Photos"
      description="Private to you. Stored on your server."
      maxWidth="max-w-lg"
      fullScreenMobile
    >
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e)} />

      {draft ? (
        <div className="space-y-4">
          <img src={draft} alt="New progress" className="w-full max-h-80 object-contain rounded-2xl bg-black" />
          <SegmentedTabs items={POSES} value={pose} onChange={(p) => setPose(p as Pose)} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Date</Label>
              <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Weight ({unit}, optional)</Label>
              <Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </div>
          </div>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            maxLength={300}
            rows={2}
          />
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={addMutation.isPending}
              onClick={() => addMutation.mutate()}
            >
              {addMutation.isPending ? "Saving..." : "Save photo"}
            </Button>
          </div>
        </div>
      ) : viewing ? (
        <div className="space-y-3">
          <img src={viewing.image} alt="Progress" className="w-full max-h-[60vh] object-contain rounded-2xl bg-black" />
          <div className="text-sm text-white font-semibold capitalize">
            {viewing.pose} · {caption(viewing)}
          </div>
          {viewing.note && <p className="text-sm text-[#a39a91]">{viewing.note}</p>}
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => setViewing(null)}>
              Back
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                if (window.confirm("Delete this photo?")) deleteMutation.mutate(viewing.id);
              }}
            >
              <Trash2 className="w-4 h-4" /> Delete
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => fileRef.current?.click()}>
              <Camera className="w-4 h-4" /> Add photo
            </Button>
            {photos.length >= 2 && (
              <Button
                variant={compare ? "primary" : "secondary"}
                onClick={() => {
                  setCompare((c) => !c);
                  setPicked([]);
                }}
              >
                <Columns2 className="w-4 h-4" /> Compare
              </Button>
            )}
          </div>

          {compare && (
            <p className="text-sm text-[#a39a91]">
              {picked.length < 2 ? "Pick two photos to compare." : "Oldest on the left, newest on the right."}
            </p>
          )}

          {compare && comparePair.length === 2 && (
            <div className="grid grid-cols-2 gap-2">
              {comparePair.map((p) => (
                <figure key={p.id} className="space-y-1">
                  <img src={p.image} alt="" className="w-full aspect-[3/4] object-cover rounded-xl bg-black" />
                  <figcaption className="text-xs text-[#a39a91] text-center">{caption(p)}</figcaption>
                </figure>
              ))}
            </div>
          )}

          {isLoading ? (
            <div className="py-10 text-center text-sm text-[#8a8178]">Loading...</div>
          ) : photos.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#8a8178]">
              No photos yet. Take one in the same light and pose each time.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {photos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => (compare ? togglePick(p.id) : setViewing(p))}
                  className={cn(
                    "press relative aspect-[3/4] rounded-xl overflow-hidden bg-black cursor-pointer border-2",
                    picked.includes(p.id) ? "border-accent" : "border-transparent"
                  )}
                >
                  <img src={p.image} alt="" loading="lazy" className="w-full h-full object-cover" />
                  <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[11px] text-white py-0.5 text-center">
                    {prettyDate(p.taken_date)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
