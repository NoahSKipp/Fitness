import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Mic, MicOff, Sparkles, Trash2 } from "lucide-react";
import type { AiParsedItem, MealSlot } from "@anvil/shared";
import { apiGet, apiPost } from "../../lib/api";
import { maybeAutoWriteNutrition } from "../../lib/health-connect";
import type { AiSettings } from "../../lib/types";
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
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"text" | "image">("text");
  const [slot, setSlot] = useState<MealSlot>(mealSlot);
  const [text, setText] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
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

  const handleParse = async () => {
    setErrorMsg(null);
    setParsing(true);
    try {
      let res: { provider: string; model: string; items: AiParsedItem[] };
      if (mode === "image" && imageFile) {
        const fd = new FormData();
        fd.append("image", imageFile);
        if (text.trim()) fd.append("text", text.trim());
        fd.append("meal_slot", slot);
        fd.append("logged_date", loggedDate);
        fd.append("auto_log", "false");
        res = await apiPost("/api/v1/nutrition/ai-parse", fd);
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
      setImageFile(null);
      setImagePreview(null);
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
      description="Estimate calories & macros from natural language or a meal photo. Review and tweak before saving."
      maxWidth="max-w-2xl"
      fullScreenMobile
    >
      <div className="space-y-4 font-nutrition">
        {aiStatus && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0E14] border border-white/[0.06] px-3 py-1.5 text-[11px]">
            <span className="text-[#9CA3AF]">AI Backend</span>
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
                className="text-[#FBBF24] hover:underline cursor-pointer"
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
                    ? "bg-[#2563EB]/20 border-[#3B82F6]/50 text-[#93C5FD]"
                    : "bg-[#0B0E14] border-white/[0.08] text-[#9CA3AF] hover:text-white"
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
                    ? "bg-[#2563EB]/20 border-[#3B82F6]/50 text-[#93C5FD]"
                    : "bg-[#0B0E14] border-white/[0.08] text-[#9CA3AF] hover:text-white"
                )}
              >
                <Camera className="w-3.5 h-3.5" /> Snap / Upload Photo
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
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setImageFile(file);
                    setImagePreview(URL.createObjectURL(file));
                  }}
                />
                {imagePreview ? (
                  <div className="relative rounded-xl overflow-hidden border border-white/10">
                    <img
                      src={imagePreview}
                      alt="Meal preview"
                      className="w-full max-h-56 object-cover"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      className="absolute top-2 right-2"
                      onClick={() => fileRef.current?.click()}
                    >
                      Retake
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full rounded-xl border-2 border-dashed border-white/15 bg-[#0B0E14] py-10 flex flex-col items-center gap-2 text-[#9CA3AF] hover:text-white hover:border-[#3B82F6]/40 cursor-pointer transition-colors"
                  >
                    <Camera className="w-8 h-8 text-[#60A5FA]" />
                    <span className="text-sm font-medium">Tap to take photo or choose image</span>
                    <span className="text-[11px] text-[#6B7280]">
                      Supports Gemini Vision, OpenAI Vision & local Ollama LLaVA
                    </span>
                  </button>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label className="mb-0">
                  {mode === "image" ? "Optional portion hint" : "Describe your meal"}
                </Label>
                <button
                  type="button"
                  onClick={handleVoice}
                  className={cn(
                    "inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer",
                    listening ? "text-[#FB7185]" : "text-[#60A5FA] hover:text-[#93C5FD]"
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
              <div className="rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-4 py-3 text-xs text-[#FDA4AF] flex items-center justify-between gap-3">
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

            <Button className="w-full" onClick={handleParse} disabled={parsing}>
              <Sparkles className="w-4 h-4" />
              {parsing ? "Analyzing meal..." : "Analyze Macros"}
            </Button>
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge tone="emerald">Editable Preview</Badge>
                {providerUsed && <span className="text-[11px] text-[#6B7280]">{providerUsed}</span>}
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
                    "rounded-xl bg-[#0B0E14] border p-3 space-y-2.5",
                    item.selected ? "border-white/12" : "border-white/5 opacity-50"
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
                      className="p-1 text-[#6B7280] hover:text-[#FB7185] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    <div>
                      <Label className="text-[10px] mb-1">Serving ({item.serving_unit})</Label>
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
                      <Label className="text-[10px] mb-1">kcal</Label>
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
                      <Label className="text-[10px] mb-1 text-[#34D399]">P (g)</Label>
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
                      <Label className="text-[10px] mb-1 text-[#FBBF24]">C (g)</Label>
                      <Input
                        type="number"
                        step="any"
                        value={item.carbs_g}
                        onChange={(e) => updateItem(idx, { carbs_g: Number(e.target.value) || 0 })}
                        className="h-8 text-xs font-mono px-2"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] mb-1 text-[#FB7185]">F (g)</Label>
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

            <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
              <div className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                Total:{" "}
                <span className="text-white font-semibold">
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
