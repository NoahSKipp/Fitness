import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import {
  Camera,
  ExternalLink,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Plus,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  Utensils,
} from "lucide-react";
import type { MealSlot } from "@anvil/shared";
import { MealSlotChips } from "./MealSlotChips";
import { ApiError, apiGet, apiPost } from "../../lib/api";
import { CommunityFoodModal } from "./CommunityFoodModal";
import { maybeAutoWriteNutrition } from "../../lib/health-connect";
import type { FoodItem } from "../../lib/types";
import { Badge, Button, Input, Label, Modal, cn, useToast } from "../ui/primitives";

const GROCERY_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
] as const;

const HTML5_GROCERY_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
];

const RECENT_BARCODES_KEY = "anvil_recent_barcodes_v1";

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string; format?: string }>>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

const NUTRISCORE_COLORS: Record<string, string> = {
  a: "bg-[#038141] text-white",
  b: "bg-[#85BB2F] text-black",
  c: "bg-[#FECB02] text-black",
  d: "bg-[#EE8100] text-white",
  e: "bg-[#E63E11] text-white",
};

function playScanFeedback() {
  try {
    if (navigator.vibrate) navigator.vibrate(45);
  } catch {
    // ignore vibration unsupported
  }
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 1180;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  } catch {
    // ignore audio errors
  }
}

function loadRecentCodes(): Array<{ code: string; name: string }> {
  try {
    const raw = localStorage.getItem(RECENT_BARCODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentCode(code: string, name: string) {
  try {
    const next = [{ code, name }, ...loadRecentCodes().filter((x) => x.code !== code)].slice(0, 5);
    localStorage.setItem(RECENT_BARCODES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage error
  }
}

export function BarcodeScannerModal({
  open,
  onOpenChange,
  mealSlot: initialSlot = "lunch",
  loggedDate,
  mode = "log",
  onPickFood,
  pickButtonLabel = "Add to Recipe",
  onOpenFoodDetail,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mealSlot?: MealSlot;
  loggedDate?: string;
  mode?: "log" | "pick";
  onPickFood?: (food: FoodItem, servings: number) => void;
  pickButtonLabel?: string;
  onOpenFoodDetail?: (food: FoodItem) => void;
}) {
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialSlot);
  useEffect(() => {
    if (open) setMealSlot(initialSlot);
  }, [open, initialSlot]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const html5Ref = useRef<Html5Qrcode | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const lastCandidateRef = useRef<{ code: string; hits: number }>({ code: "", hits: 0 });
  const lookingRef = useRef(false);
  const dismissedRef = useRef<string>("");

  const [engine, setEngine] = useState<"native" | "html5" | "idle">("idle");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [foundFood, setFoundFood] = useState<FoodItem | null>(null);
  const [missingCode, setMissingCode] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [measureMode, setMeasureMode] = useState<"servings" | "grams">("servings");
  const [qty, setQty] = useState("1");
  const [gramsVal, setGramsVal] = useState("100");
  const [recentCodes, setRecentCodes] = useState<Array<{ code: string; name: string }>>([]);
  const [scanSession, setScanSession] = useState(0);

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const stopAllScanners = async () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const h = html5Ref.current;
    html5Ref.current = null;
    if (h) {
      try {
        if (h.isScanning) await h.stop();
        h.clear();
      } catch {
        // ignore stop errors
      }
    }
    setTorchOn(false);
    setTorchSupported(false);
    setEngine("idle");
  };

  const lookupBarcode = async (code: string) => {
    const clean = code.replace(/\s+/g, "").trim();
    if (!clean || lookingRef.current || missingCode === clean || dismissedRef.current === clean) return;
    lookingRef.current = true;
    setLooking(true);
    setCameraError(null);
    try {
      const res = await apiGet<{ food: FoodItem }>(
        `/api/v1/foods/barcode/${encodeURIComponent(clean)}`
      );
      playScanFeedback();
      setFoundFood(res.food);
      setQty("1");
      setGramsVal(String(res.food.serving_size || 100));
      setMeasureMode("servings");
      saveRecentCode(clean, res.food.name);
      setRecentCodes(loadRecentCodes());
      await stopAllScanners();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        playScanFeedback();
        setMissingCode(clean);
      } else {
        toast(err instanceof Error ? err.message : `Could not look up ${clean}`, "error");
      }
    } finally {
      lookingRef.current = false;
      setLooking(false);
      lastCandidateRef.current = { code: "", hits: 0 };
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      toast("Flashlight is unavailable on this camera.", "info");
    }
  };

  const handlePhotoScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLooking(true);
    try {
      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (Detector) {
        const bitmap = await createImageBitmap(file);
        const det = new Detector({ formats: [...GROCERY_FORMATS] });
        const found = await det.detect(bitmap);
        bitmap.close();
        if (found.length > 0 && found[0].rawValue) {
          setLooking(false);
          await lookupBarcode(found[0].rawValue);
          return;
        }
      }
      // Fallback via html5-qrcode file scan
      const tempId = "anvil-barcode-photo-temp";
      let el = document.getElementById(tempId);
      if (!el) {
        el = document.createElement("div");
        el.id = tempId;
        el.style.display = "none";
        document.body.appendChild(el);
      }
      const qr = new Html5Qrcode(tempId, { formatsToSupport: HTML5_GROCERY_FORMATS, verbose: false });
      const decoded = await qr.scanFile(file, false);
      qr.clear();
      setLooking(false);
      if (decoded) await lookupBarcode(decoded);
    } catch {
      setLooking(false);
      toast("No barcode detected in that photo. Try closer lighting or type the EAN manually.", "error");
    }
  };

  useEffect(() => {
    if (!open) {
      void stopAllScanners();
      setFoundFood(null);
      setCameraError(null);
      setManualCode("");
      setQty("1");
      return;
    }
    setRecentCodes(loadRecentCodes());
    if (foundFood) return;

    let cancelled = false;

    const startCamera = async () => {
      await stopAllScanners();
      if (cancelled) return;

      try {
        const devices = await navigator.mediaDevices?.enumerateDevices?.();
        if (devices) {
          setHasMultipleCameras(devices.filter((d) => d.kind === "videoinput").length > 1);
        }
      } catch {
        // ignore enumerate failure
      }

      // 1) Try native BarcodeDetector engine first (much faster & sharper on Android WebView / Chrome)
      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (Detector && navigator.mediaDevices?.getUserMedia) {
        try {
          const supported = Detector.getSupportedFormats
            ? await Detector.getSupportedFormats()
            : [...GROCERY_FORMATS];
          const chosenFormats = GROCERY_FORMATS.filter((f) => supported.includes(f));
          if (chosenFormats.length > 0) {
            const stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: facing },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
            if (cancelled) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            streamRef.current = stream;
            const track = stream.getVideoTracks()[0];
            const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
            setTorchSupported(Boolean(caps?.torch));
            if (caps?.focusMode?.includes("continuous")) {
              void track
                .applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] })
                .catch(() => {});
            }

            if (videoRef.current) {
              videoRef.current.srcObject = stream;
              await videoRef.current.play();
            }

            const detector = new Detector({ formats: chosenFormats });
            setEngine("native");

            let lastDetectTs = 0;
            const loop = async (ts: number) => {
              if (cancelled || !streamRef.current || !videoRef.current) return;
              if (ts - lastDetectTs >= 140 && videoRef.current.readyState >= 2 && !lookingRef.current) {
                lastDetectTs = ts;
                try {
                  const codes = await detector.detect(videoRef.current);
                  if (codes.length > 0) {
                    const val = codes[0].rawValue?.trim();
                    if (val && /^\d{6,14}$|^[A-Za-z0-9\-]{4,32}$/.test(val)) {
                      if (lastCandidateRef.current.code === val) {
                        lastCandidateRef.current.hits += 1;
                      } else {
                        lastCandidateRef.current = { code: val, hits: 1 };
                      }
                      // 2-frame consistency lock avoids phantom reads
                      if (lastCandidateRef.current.hits >= 2) {
                        await lookupBarcode(val);
                        return;
                      }
                    }
                  }
                } catch {
                  // ignore single-frame detect errors
                }
              }
              rafRef.current = requestAnimationFrame((nextTs) => void loop(nextTs));
            };
            rafRef.current = requestAnimationFrame((ts) => void loop(ts));
            return;
          }
        } catch {
          // fall through to html5-qrcode fallback
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
          }
        }
      }

      // 2) Fallback: Html5Qrcode restricted strictly to 1D grocery barcodes
      const elemId = "anvil-barcode-reader";
      if (!document.getElementById(elemId)) {
        setTimeout(() => {
          if (!cancelled) setScanSession((n) => n + 1);
        }, 120);
        return;
      }
      try {
        const html5 = new Html5Qrcode(elemId, {
          formatsToSupport: HTML5_GROCERY_FORMATS,
          verbose: false,
        });
        html5Ref.current = html5;
        setEngine("html5");
        await html5.start(
          { facingMode: facing },
          {
            fps: 12,
            qrbox: { width: 270, height: 110 },
            aspectRatio: 1.5,
          },
          (decoded) => {
            if (lastCandidateRef.current.code === decoded) {
              lastCandidateRef.current.hits += 1;
            } else {
              lastCandidateRef.current = { code: decoded, hits: 1 };
            }
            if (lastCandidateRef.current.hits >= 2 || decoded.length >= 12) {
              void lookupBarcode(decoded);
            }
          },
          () => {}
        );
      } catch {
        setEngine("idle");
        setCameraError(
          "Camera unavailable or permission denied. Upload a photo of the barcode or enter the EAN/UPC below."
        );
      }
    };

    const timer = setTimeout(() => void startCamera(), 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void stopAllScanners();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facing, scanSession, foundFood]);

  const supportsGrams =
    foundFood &&
    (foundFood.serving_unit.toLowerCase() === "g" || foundFood.serving_unit.toLowerCase() === "ml");

  const mult =
    foundFood && supportsGrams && measureMode === "grams"
      ? Math.max(0.01, (parseFloat(gramsVal) || 0) / Math.max(1, foundFood.serving_size))
      : Math.max(0.05, parseFloat(qty) || 1);

  const handleConfirm = async (scanNext = false) => {
    if (!foundFood) return;
    if (mode === "pick" && onPickFood) {
      onPickFood(foundFood, Math.round(mult * 1000) / 1000);
      toast(`Added ${foundFood.name}`, "success");
      setFoundFood(null);
      setManualCode("");
      if (!scanNext) {
        onOpenChange(false);
      } else {
        setScanSession((n) => n + 1);
      }
      return;
    }

    const calories = Math.round(foundFood.calories_kcal * mult * 100) / 100;
    const protein = Math.round(foundFood.protein_g * mult * 100) / 100;
    const carbs = Math.round(foundFood.carbs_g * mult * 100) / 100;
    const fat = Math.round(foundFood.fat_g * mult * 100) / 100;
    const fiber = Math.round(foundFood.fiber_g * mult * 100) / 100;
    const sugar = Math.round(foundFood.sugar_g * mult * 100) / 100;
    const sodium = Math.round(foundFood.sodium_mg * mult * 100) / 100;

    try {
      await apiPost("/api/v1/nutrition/logs", {
        logged_date: loggedDate ?? new Date().toISOString().slice(0, 10),
        meal_slot: mealSlot,
        entry_type: "food",
        food_id: foundFood.id,
        name: foundFood.name,
        brand: foundFood.brand,
        quantity: Math.round(mult * 1000) / 1000,
        serving_size: foundFood.serving_size,
        serving_unit: foundFood.serving_unit,
        calories_kcal: calories,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fiber_g: fiber,
        sugar_g: sugar,
        sodium_mg: sodium,
      });
      void maybeAutoWriteNutrition({
        name: foundFood.name,
        mealSlot,
        calories,
        protein,
        carbs,
        fat,
        fiber,
        sugar,
        sodiumMg: sodium,
      });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Logged ${foundFood.name} to ${mealSlot}`, "success");
      setFoundFood(null);
      setManualCode("");
      if (!scanNext) {
        onOpenChange(false);
      } else {
        setScanSession((n) => n + 1);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to log food", "error");
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={mode === "pick" ? "Scan Ingredient Barcode" : "Barcode Scanner"}
      description="Instant grocery lookup via native detector, OpenFoodFacts & local cache."
      maxWidth="max-w-md"
      fullScreenMobile
    >
      {mode === "log" && (
        <div className="mb-3">
          <MealSlotChips value={mealSlot} onChange={setMealSlot} />
        </div>
      )}
      <CommunityFoodModal
        barcode={missingCode}
        onClose={() => {
          dismissedRef.current = missingCode ?? "";
          setMissingCode(null);
        }}
        onCreated={(food) => {
          setMissingCode(null);
          setFoundFood(food);
          setQty("1");
          setGramsVal(String(food.serving_size || 100));
          setMeasureMode("servings");
          saveRecentCode(food.barcode ?? "", food.name);
          setRecentCodes(loadRecentCodes());
          void stopAllScanners();
        }}
      />
      <div className="space-y-4 font-nutrition">
        {!foundFood && (
          <>
            {/* Pro Viewfinder */}
            <div className="relative rounded-2xl overflow-hidden bg-black border border-white/[0.10] aspect-[4/3] max-h-72 flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={cn(
                  "w-full h-full object-cover",
                  engine !== "native" && "hidden"
                )}
              />
              <div
                id="anvil-barcode-reader"
                className={cn("w-full h-full", engine === "native" && "hidden")}
              />

              {/* Targeting reticle + animated laser */}
              {engine !== "idle" && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <div className="relative w-[78%] h-28 rounded-xl border border-white/20 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]">
                    <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-[3px] border-l-[3px] border-accent rounded-tl-xl" />
                    <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-[3px] border-r-[3px] border-accent rounded-tr-xl" />
                    <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-[3px] border-l-[3px] border-accent rounded-bl-xl" />
                    <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-[3px] border-r-[3px] border-accent rounded-br-xl" />
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-accent shadow-[0_0_12px_var(--color-accent)] animate-pulse" />
                  </div>
                  <div className="mt-3 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
                    {looking ? "Looking up product..." : "Align barcode inside frame"}
                  </div>
                </div>
              )}

              {/* Camera Controls Overlay */}
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void toggleTorch()}
                    aria-label="Toggle flashlight"
                    className="w-9 h-9 rounded-full bg-black/65 text-white border border-white/15 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                  >
                    {torchOn ? <FlashlightOff className="w-4 h-4 text-[#FBBF24]" /> : <Flashlight className="w-4 h-4" />}
                  </button>
                )}
                {hasMultipleCameras && (
                  <button
                    type="button"
                    onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
                    aria-label="Switch camera"
                    className="w-9 h-9 rounded-full bg-black/65 text-white border border-white/15 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                  >
                    <SwitchCamera className="w-4 h-4" />
                  </button>
                )}
              </div>

              {engine === "idle" && cameraError && (
                <div className="absolute inset-0 bg-[#0d0c0a] p-5 text-xs text-[#a39a91] flex flex-col items-center justify-center text-center gap-2.5">
                  <Camera className="w-7 h-7 text-[#4B5563]" />
                  <span>{cameraError}</span>
                </div>
              )}
            </div>

            {/* Action strip: Scan from photo + engine indicator */}
            <div className="flex items-center justify-between gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handlePhotoScan(e)}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => photoInputRef.current?.click()}
              >
                <ImagePlus className="w-3.5 h-3.5" /> Scan from Photo
              </Button>
              <Badge tone="neutral">
                <ScanBarcode className="w-3 h-3" />
                {engine === "native" ? "Native Engine" : engine === "html5" ? "1D Scanner" : "Manual"}
              </Badge>
            </div>
          </>
        )}

        {/* Manual EAN/UPC entry */}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            dismissedRef.current = "";
            void lookupBarcode(manualCode);
          }}
        >
          <Input
            placeholder="Manual EAN / UPC (e.g. 5449000000996)"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            className="font-mono text-xs"
            inputMode="numeric"
          />
          <Button type="submit" disabled={looking}>
            {looking ? "..." : "Lookup"}
          </Button>
        </form>

        {/* Recent scanned codes */}
        {!foundFood && recentCodes.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#8a8178]">
              Recent Scans
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recentCodes.map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => {
                    dismissedRef.current = "";
                    void lookupBarcode(r.code);
                  }}
                  className="rounded-lg bg-[#0d0c0a] border border-white/[0.08] hover:border-accent/50 px-2.5 py-1 text-xs text-[#d8d0c8] truncate max-w-[180px] cursor-pointer"
                >
                  {r.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Rich Found Product Card */}
        {foundFood && (
          <div className="rounded-2xl bg-[#0d0c0a] border border-[#10B981]/35 p-4 space-y-3.5">
            <div className="flex items-start gap-3">
              {foundFood.image_url ? (
                <img
                  src={foundFood.image_url}
                  alt={foundFood.name}
                  className="w-16 h-16 rounded-xl object-contain bg-white border border-white/10 p-1 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-[#1d1a18] border border-white/10 flex items-center justify-center shrink-0 text-accent-soft">
                  <Utensils className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-bold text-white leading-snug">{foundFood.name}</div>
                  {foundFood.nutriscore_grade && (
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded text-xs font-black shrink-0",
                        NUTRISCORE_COLORS[foundFood.nutriscore_grade.toLowerCase()] ?? "bg-white/10 text-white"
                      )}
                    >
                      {foundFood.nutriscore_grade}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#a39a91] mt-0.5">
                  {foundFood.brand ?? foundFood.source} · {foundFood.serving_size}
                  {foundFood.serving_unit}
                </div>
                {onOpenFoodDetail && (
                  <button
                    type="button"
                    onClick={() => onOpenFoodDetail(foundFood)}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-accent-soft hover:text-white cursor-pointer"
                  >
                    View Food Page <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {supportsGrams && (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#151311] p-1 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setMeasureMode("servings")}
                  className={cn(
                    "py-1 text-xs font-semibold rounded-md cursor-pointer",
                    measureMode === "servings" ? "bg-accent text-on-accent" : "text-[#a39a91]"
                  )}
                >
                  Servings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMeasureMode("grams");
                    setGramsVal(String(Math.round(foundFood.serving_size * (parseFloat(qty) || 1))));
                  }}
                  className={cn(
                    "py-1 text-xs font-semibold rounded-md cursor-pointer",
                    measureMode === "grams" ? "bg-accent text-on-accent" : "text-[#a39a91]"
                  )}
                >
                  Exact {foundFood.serving_unit}
                </button>
              </div>
            )}

            <div>
              <Label>{supportsGrams && measureMode === "grams" ? `Amount (${foundFood.serving_unit})` : "Servings"}</Label>
              {supportsGrams && measureMode === "grams" ? (
                <Input
                  type="number"
                  inputMode="decimal"
                  step="1"
                  value={gramsVal}
                  onChange={(e) => setGramsVal(e.target.value)}
                  className="font-mono"
                />
              ) : (
                <Input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="font-mono"
                />
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-[#151311] p-2 border border-white/[0.06]">
                <div className="text-xs text-[#8a8178]">kcal</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {Math.round(foundFood.calories_kcal * mult)}
                </div>
              </div>
              <div className="rounded-lg bg-[#151311] p-2 border border-white/[0.06]">
                <div className="text-xs text-[#8a8178]">Protein</div>
                <div className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                  {(foundFood.protein_g * mult).toFixed(1)}g
                </div>
              </div>
              <div className="rounded-lg bg-[#151311] p-2 border border-white/[0.06]">
                <div className="text-xs text-[#8a8178]">Carbs</div>
                <div className="font-mono text-sm font-bold text-[#FBBF24] tabular-nums">
                  {(foundFood.carbs_g * mult).toFixed(1)}g
                </div>
              </div>
              <div className="rounded-lg bg-[#151311] p-2 border border-white/[0.06]">
                <div className="text-xs text-[#8a8178]">Fat</div>
                <div className="font-mono text-sm font-bold text-[#FB7185] tabular-nums">
                  {(foundFood.fat_g * mult).toFixed(1)}g
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Button className="w-full" onClick={() => void handleConfirm(false)}>
                <Plus className="w-4 h-4" />
                {mode === "pick" ? pickButtonLabel : `Log to ${mealSlot}`}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" onClick={() => void handleConfirm(true)}>
                  <ScanBarcode className="w-3.5 h-3.5" />
                  {mode === "pick" ? "Add & Scan Next" : "Log & Scan Next"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFoundFood(null);
                    setScanSession((n) => n + 1);
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Scan Another
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
