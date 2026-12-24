import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Images, Mic, MicOff, Minus, Plus, Sparkles, Trash2, X } from "lucide-react";
import { MAX_MEAL_PHOTOS, type AiParsedItem, type MealSlot } from "@anvil/shared";
import { apiGet, apiPost } from "../../lib/api";
import { maybeAutoWriteNutrition } from "../../lib/health-connect";
import type { AiSettings } from "../../lib/types";
import { resizeImageToDataUrl } from "../social/AvatarUploader";
import { Badge, Button, Input, Label, Modal, SelectNative, Textarea, cn, useToast } from "../ui/primitives";

interface EditableItem extends AiParsedItem {
  selected: boolean;
}

export function AiMealParserModal({
  open,
  onOpenChange,
  mealSlot,
  loggedDate,
  onOpenSettings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mealSlot: MealSlot;
  loggedDate: string;
  onOpenSettings?: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"text" | "image">("text");
  const [slot, setSlot] = useState<MealSlot>(mealSlot);
  const [text, setText] = useState("");
  /** Data URLs, already made smaller. */
  const [photos, setPhotos] = useState<string[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [listening, setListening] = useState(false);

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [items, setItems] = useState<EditableItem[] | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);

  const { data: aiStatus } = useQuery({
    queryKey: ["settings", "ai"],
    queryFn: () => apiGet<AiSettings>("/api/v1/settings/ai"),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setSlot(mealSlot);
    }
  }, [open, mealSlot]);

  const handleVoice = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast("Speech dictation is not supported in this browser.", "info");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? "";
      setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  interface SpeechRecognitionLike {
    lang: string;
    interimResults: boolean;
    onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
    onerror: () => void;
    onend: () => void;
    start: () => void;
  }

  const addPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    // So that the same photo can be picked again after removing it
    e.target.value = "";
    if (files.length === 0) return;
    const free = MAX_MEAL_PHOTOS - photos.length;
    if (files.length > free) toast(`You can add up to ${MAX_MEAL_PHOTOS} photos`, "info");
    setErrorMsg(null);
    setLoadingPhotos(true);
    try {
      // One after the other: several full-size camera photos at once can use up a phone's memory
      for (const file of files.slice(0, free)) {
        const photo = await resizeImageToDataUrl(file, 1280, 0.82);
        setPhotos((prev) => [...prev, photo].slice(0, MAX_MEAL_PHOTOS));
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read the photo", "error");
    } finally {
      setLoadingPhotos(false);
    }
  };

  const handleParse = async () => {
    setErrorMsg(null);
    setParsing(true);
    try {
      let res: { provider: string; model: string; items: AiParsedItem[] };
      if (mode === "image" && photos.length > 0) {
        const data = photos.map((p) => p.slice(p.indexOf(",") + 1));
        res = await apiPost("/api/v1/nutrition/ai-parse", {
          // Servers from before 0.52.0 know only one photo
          ...(data.length === 1
            ? { image_base64: data[0], image_mime_type: "image/jpeg" }
            : { images: data.map((base64) => ({ base64, mime_type: "image/jpeg" })) }),
          text: text.trim() || undefined,
          meal_slot: slot,
          logged_date: loggedDate,
          auto_log: false,
        });
      } else {
        if (!text.trim()) {
          setErrorMsg("Describe your meal or upload a photo first.");
          setParsing(false);
          return;
        }
        res = await apiPost("/api/v1/nutrition/ai-parse", {
          text: text.trim(),
          meal_slot: slot,
          logged_date: loggedDate,
          auto_log: false,
        });
      }
      setProviderUsed(`${res.provider} · ${res.model}`);
      setItems(res.items.map((it) => ({ ...it, selected: true })));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to parse meal with AI.");
    } finally {
      setParsing(false);
    }
  };

  const handleSaveItems = async () => {
    const selected = (items ?? []).filter((it) => it.selected);
    if (selected.length === 0) return;
    setSaving(true);
    try {
      await apiPost("/api/v1/nutrition/logs", {
        entries: selected.map((it) => ({
          logged_date: loggedDate,
          meal_slot: slot,
          entry_type: "ai_parsed",
          name: it.name,
          quantity: it.quantity,
          serving_size: it.serving_size,
          serving_unit: it.serving_unit,
          calories_kcal: it.calories_kcal,
          protein_g: it.protein_g,
          carbs_g: it.carbs_g,
          fat_g: it.fat_g,
          fiber_g: it.fiber_g,
          sugar_g: it.sugar_g,
          sodium_mg: it.sodium_mg,
        })),
      });
      for (const it of selected) {
        void maybeAutoWriteNutrition({
          name: it.name,
          mealSlot: slot,
          calories: it.calories_kcal,
          protein: it.protein_g,
          carbs: it.carbs_g,
          fat: it.fat_g,
          fiber: it.fiber_g,
          sugar: it.sugar_g,
          sodiumMg: it.sodium_mg,
        });
      }
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Logged ${selected.length} AI meal item${selected.length > 1 ? "s" : ""}`, "success");
      setItems(null);
      setText("");
      setPhotos([]);
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save entries", "error");
    } finally {
      setSaving(false);
    }
  };

  const updateItem = (idx: number, patch: Partial<EditableItem>) => {
    setItems((prev) => (prev ? prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)) : null));
  };

  /** Eating one more changes the total, so everything grows with the count. */
  const setQuantity = (idx: number, item: EditableItem, quantity: number) => {
    const scale = (n: number) => Math.round(((n * quantity) / item.quantity) * 10) / 10;
    updateItem(idx, {
      quantity,
      calories_kcal: scale(item.calories_kcal),
      protein_g: scale(item.protein_g),
      carbs_g: scale(item.carbs_g),
      fat_g: scale(item.fat_g),
      fiber_g: scale(item.fiber_g),
      sugar_g: scale(item.sugar_g),
      sodium_mg: scale(item.sodium_mg),
    });
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setItems(null);
          setErrorMsg(null);
        }
      }}
      title="AI Meal Logger"
      description="Estimate calories & macros from a description or photos. Review and tweak before saving."
      maxWidth="max-w-2xl"
      fullScreenMobile
    >
      <div className="space-y-4 font-nutrition">
        {aiStatus && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-well border border-ink/[0.06] px-3 py-1.5 text-xs">
            <span className="text-ink-muted">AI Backend</span>
            {aiStatus.effective_configured ? (
              <Badge tone="emerald">
                {aiStatus.effective_source === "user"
                  ? "Personal AI"
                  : "Server AI"}{" "}
                · {aiStatus.effective_provider} ({aiStatus.effective_model})
              </Badge>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenSettings?.();
                }}
                className="text-warning hover:underline cursor-pointer"
              >
                Not configured — open Settings
              </button>
            )}
          </div>
        )}
        {!items ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("text")}
                className={cn(
                  "rounded-xl py-2.5 text-xs font-semibold border cursor-pointer transition-colors",
                  mode === "text"
                    ? "bg-raised border-ink/40 text-ink-soft"
                    : "bg-well border-ink/[0.08] text-ink-muted hover:text-ink"
                )}
              >
                Text / Voice Dictation
              </button>
              <button
                type="button"
                onClick={() => setMode("image")}
                className={cn(
                  "rounded-xl py-2.5 text-xs font-semibold border cursor-pointer transition-colors flex items-center justify-center gap-1.5",
                  mode === "image"
                    ? "bg-raised border-ink/40 text-ink-soft"
                    : "bg-well border-ink/[0.08] text-ink-muted hover:text-ink"
                )}
              >
                <Camera className="w-3.5 h-3.5" /> Photos
              </button>
            </div>

            <div>
              <Label>Meal Slot</Label>
              <SelectNative value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
                <option value="breakfast">Breakfast</option>
                <option value="lunch">Lunch</option>
                <option value="dinner">Dinner</option>
                <option value="snacks">Snacks</option>
              </SelectNative>
            </div>

            {mode === "image" && (
              <div className="space-y-2">
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addPhotos(e)} />
                <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void addPhotos(e)} />
                {photos.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {photos.map((photo, i) => (
                      <div key={i} className="relative aspect-square overflow-hidden rounded-xl border border-ink/10">
                        <img src={photo} alt={`Meal photo ${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Remove photo ${i + 1}`}
                          disabled={parsing}
                          onClick={() => setPhotos((prev) => prev.filter((_, j) => j !== i))}
                          className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1.5 cursor-pointer"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white">
                            <X className="h-4 w-4" />
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {photos.length < MAX_MEAL_PHOTOS && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="secondary" disabled={parsing || loadingPhotos} onClick={() => cameraRef.current?.click()}>
                      <Camera className="w-4 h-4" /> Take photo
                    </Button>
                    <Button type="button" variant="secondary" disabled={parsing || loadingPhotos} onClick={() => galleryRef.current?.click()}>
                      <Images className="w-4 h-4" /> Choose photos
                    </Button>
                  </div>
                )}
                <p className="text-xs text-ink-faint">
                  {loadingPhotos
                    ? "Adding photos..."
                    : photos.length > 0
                    ? `${photos.length} of ${MAX_MEAL_PHOTOS} photos. They count as one meal.`
                    : `Up to ${MAX_MEAL_PHOTOS} photos of one meal, for example the plate, a drink and a nutrition label.`}
                </p>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label className="mb-0">
                  {mode === "image" ? "Anything the photos don't show? (optional)" : "Describe your meal"}
                </Label>
                <button
                  type="button"
                  onClick={handleVoice}
                  className={cn(
                    "inline-flex items-center gap-1 text-xs font-medium cursor-pointer",
                    listening ? "text-danger" : "text-ink-soft hover:text-ink-soft"
                  )}
                >
                  {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {listening ? "Listening..." : "Dictate"}
                </button>
              </div>
              <Textarea
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder='e.g. "200g grilled chicken breast, 150g cooked jasmine rice, and a tbsp of olive oil"'
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-danger/10 border border-danger/30 px-4 py-3 text-xs text-danger flex items-center justify-between gap-3">
                <span>{errorMsg}</span>
                {onOpenSettings && errorMsg.toLowerCase().includes("settings") && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenSettings();
                    }}
                  >
                    Configure AI
                  </Button>
                )}
              </div>
            )}

            <Button className="w-full" onClick={handleParse} disabled={parsing || loadingPhotos}>
              <Sparkles className="w-4 h-4" />
              {parsing ? "Analyzing meal..." : "Analyze Macros"}
            </Button>
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge tone="emerald">Editable Preview</Badge>
                {providerUsed && <span className="text-xs text-ink-faint">{providerUsed}</span>}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setItems(null)}>
                Start Over
              </Button>
            </div>

            <div className="space-y-2.5 max-h-[50vh] overflow-y-auto pr-1">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "rounded-xl bg-well border p-3 space-y-2.5",
                    item.selected ? "border-ink/12" : "border-ink/5 opacity-50"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.selected}
                      onChange={(e) => updateItem(idx, { selected: e.target.checked })}
                      className="accent-[#10B981]"
                    />
                    <Input
                      value={item.name}
                      onChange={(e) => updateItem(idx, { name: e.target.value })}
                      className="h-8 text-xs font-medium flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => setItems((p) => (p ? p.filter((_, i) => i !== idx) : null))}
                      className="p-1 text-ink-faint hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`One ${item.name} less`}
                      disabled={item.quantity <= 1}
                      onClick={() => setQuantity(idx, item, Math.max(1, item.quantity - 1))}
                      className="flex h-11 w-11 items-center justify-center rounded-lg bg-raised text-ink cursor-pointer disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-12 text-center text-base font-semibold tabular-nums text-ink">{item.quantity}×</span>
                    <button
                      type="button"
                      aria-label={`One more ${item.name}`}
                      onClick={() => setQuantity(idx, item, item.quantity + 1)}
                      className="flex h-11 w-11 items-center justify-center rounded-lg bg-raised text-ink cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <span className="ml-2 text-xs text-ink-muted tabular-nums">
                      {item.serving_size} {item.serving_unit} each
                      {item.quantity !== 1 && <>, {Math.round(item.calories_kcal / item.quantity)} kcal each</>}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    <div>
                      <Label className="text-xs mb-1">1× ({item.serving_unit})</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.serving_size}
                        onChange={(e) =>
                          updateItem(idx, { serving_size: Number(e.target.value) || 0 })
                        }
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                    <div>
                      <Label className="text-xs mb-1">{item.quantity !== 1 ? "kcal all" : "kcal"}</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.calories_kcal}
                        onChange={(e) =>
                          updateItem(idx, { calories_kcal: Number(e.target.value) || 0 })
                        }
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 text-success">P (g)</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.protein_g}
                        onChange={(e) =>
                          updateItem(idx, { protein_g: Number(e.target.value) || 0 })
                        }
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 text-warning">C (g)</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.carbs_g}
                        onChange={(e) => updateItem(idx, { carbs_g: Number(e.target.value) || 0 })}
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 text-danger">F (g)</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.fat_g}
                        onChange={(e) => updateItem(idx, { fat_g: Number(e.target.value) || 0 })}
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-ink/[0.08]">
              <div className="font-mono text-xs text-ink-muted tabular-nums">
                Total:{" "}
                <span className="text-ink font-semibold">
                  {Math.round(
                    items.filter((i) => i.selected).reduce((s, i) => s + i.calories_kcal, 0)
                  )}{" "}
                  kcal
                </span>
              </div>
              <Button onClick={handleSaveItems} disabled={saving}>
                {saving ? "Saving..." : `Log to ${slot}`}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
