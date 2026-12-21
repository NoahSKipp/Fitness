import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { ApiError, apiPost } from "../../lib/api";
import type { FoodItem } from "../../lib/types";
import { resizePhotoDataUrl } from "../social/AvatarUploader";
import { Button, Input, Label, Modal, SegmentedTabs, useToast } from "../ui/primitives";

const num = (v: string) => {
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** Add a product that no database knows. Saved for every user, found by barcode. */
export function CommunityFoodModal({
  barcode,
  onClose,
  onCreated,
}: {
  barcode: string | null;
  onClose: () => void;
  onCreated: (food: FoodItem) => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [unit, setUnit] = useState<"g" | "ml">("g");
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [fiber, setFiber] = useState("");
  const [sugar, setSugar] = useState("");
  const [salt, setSalt] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setPhoto(null);
    setName("");
    setBrand("");
    setKcal("");
    setProtein("");
    setCarbs("");
    setFat("");
    setFiber("");
    setSugar("");
    setSalt("");
  };

  const pickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setPhoto(await resizePhotoDataUrl(file, 800));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not use that photo", "error");
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcode || !name.trim()) return;
    if (!kcal.trim()) {
      toast("Enter at least the calories per 100.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ food: FoodItem }>("/api/v1/foods/community", {
        barcode,
        name: name.trim(),
        brand: brand.trim() || null,
        serving_size: 100,
        serving_unit: unit,
        calories_kcal: num(kcal),
        protein_g: num(protein),
        carbs_g: num(carbs),
        fat_g: num(fat),
        fiber_g: num(fiber),
        sugar_g: num(sugar),
        // Labels list salt; sodium = salt / 2.5
        sodium_mg: Math.round(num(salt) * 400),
        image_url: photo,
      });
      toast("Thanks! Everyone can now find this by barcode.", "success");
      reset();
      onCreated(res.food);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const existing = (err.data as { food?: FoodItem } | undefined)?.food;
        toast("Someone just added this product.", "info");
        if (existing) onCreated(existing);
        return;
      }
      toast(err instanceof Error ? err.message : "Could not save product", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(barcode)}
      onOpenChange={(o) => !o && onClose()}
      title="Add this product"
      description={barcode ? `Barcode ${barcode} isn't in any database yet.` : undefined}
      maxWidth="max-w-md"
      fullScreenMobile
    >
      <form onSubmit={save} className="space-y-4 font-nutrition">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="press relative w-24 h-24 rounded-2xl border border-dashed border-white/20 bg-[#0d0c0a] flex flex-col items-center justify-center gap-1 text-xs text-[#a39a91] overflow-hidden cursor-pointer shrink-0"
          >
            {photo ? (
              <img src={photo} alt="Product" className="w-full h-full object-cover" />
            ) : (
              <>
                <Camera className="w-6 h-6" />
                Add photo
              </>
            )}
          </button>
          {photo && (
            <button
              type="button"
              onClick={() => setPhoto(null)}
              className="text-xs text-[#a39a91] flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Remove
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void pickPhoto(e)}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Product name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label>Brand (optional)</Label>
          <Input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={120} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label>Nutrition per 100</Label>
            <SegmentedTabs
              fullWidthMobile={false}
              items={[
                { id: "g", label: "g" },
                { id: "ml", label: "ml" },
              ]}
              value={unit}
              onChange={(u) => setUnit(u as "g" | "ml")}
            />
          </div>
          <p className="text-xs text-[#8a8178]">Copy the values from the label, per 100 {unit}.</p>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["Calories (kcal)", kcal, setKcal],
                ["Protein (g)", protein, setProtein],
                ["Carbs (g)", carbs, setCarbs],
                ["Fat (g)", fat, setFat],
                ["Fiber (g)", fiber, setFiber],
                ["Sugar (g)", sugar, setSugar],
                ["Salt (g)", salt, setSalt],
              ] as Array<[string, string, (v: string) => void]>
            ).map(([label, value, set]) => (
              <div key={label} className="space-y-1">
                <Label>{label}</Label>
                <Input
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  placeholder="0"
                />
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-[#8a8178]">
          Your entry is shared with all users of this server. Please only add accurate label values.
        </p>
        <Button type="submit" size="lg" className="w-full" disabled={saving || !name.trim()}>
          {saving ? "Saving..." : "Save & use"}
        </Button>
      </form>
    </Modal>
  );
}
