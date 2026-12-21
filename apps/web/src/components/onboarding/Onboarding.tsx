import { useState } from "react";
import { Apple, Check, Dumbbell, Flame } from "lucide-react";
import { useAuthStore } from "../../stores/auth-store";
import { APP_MODES, type AppMode } from "../../lib/app-mode";
import { BrandLogo, BrandWordmark } from "../ui/BrandMark";
import { FOOD_REGIONS, type FoodRegionId } from "@anvil/shared";
import { Button, SelectNative, cn, useToast } from "../ui/primitives";

function guessRegion(): FoodRegionId {
  const cc = (navigator.language.split("-")[1] ?? "").toLowerCase();
  const mapped = cc === "gb" ? "uk" : cc;
  return (FOOD_REGIONS.find((r) => r.id === mapped)?.id ?? "world") as FoodRegionId;
}

const MODE_ICONS: Record<AppMode, React.ComponentType<{ className?: string }>> = {
  full: Flame,
  workout: Dumbbell,
  nutrition: Apple,
};

/** Two-step first-run flow: what do you want to track, then units. */
export function Onboarding() {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<AppMode>("full");
  const [unit, setUnit] = useState<"kg" | "lb">(user?.weight_unit ?? "kg");
  const [region, setRegion] = useState<FoodRegionId>(guessRegion());
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    setSaving(true);
    try {
      await updatePreferences({ app_mode: mode, weight_unit: unit, food_region: region, onboarding_done: true });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save your choices", "error");
      setSaving(false);
    }
  };

  const first = user?.display_name?.split(" ")[0];

  return (
    <div className="fixed inset-0 z-[70] bg-[#0a0908] text-[#f6f3ef] overflow-y-auto safe-pt safe-pb">
      <div className="mx-auto max-w-md min-h-full flex flex-col px-5 py-8">
        <div className="flex items-center gap-2.5">
          <BrandLogo className="w-9 h-9" />
          <BrandWordmark size="md" />
        </div>

        <div className="flex gap-1.5 mt-6" aria-hidden>
          {[0, 1].map((i) => (
            <span
              key={i}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-300",
                i <= step ? "bg-accent" : "bg-white/10"
              )}
            />
          ))}
        </div>

        <div key={step} className="flex-1 animate-fade-up pt-8">
          {step === 0 ? (
            <>
              <h1 className="text-3xl font-bold tracking-tight">
                {first ? `Welcome, ${first}.` : "Welcome."}
              </h1>
              <p className="mt-2 text-base text-[#a39a91]">
                What do you want Anvil to track? You can change this any time in Settings.
              </p>
              <div className="mt-6 space-y-3" role="radiogroup" aria-label="What to track">
                {APP_MODES.map((m) => {
                  const Icon = MODE_ICONS[m.id];
                  const selected = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setMode(m.id)}
                      className={cn(
                        "press w-full flex items-center gap-4 rounded-2xl border p-4 text-left cursor-pointer transition-colors",
                        selected
                          ? "border-accent bg-accent/10"
                          : "border-white/[0.08] bg-[#151311] hover:border-white/20"
                      )}
                    >
                      <span
                        className={cn(
                          "w-12 h-12 rounded-xl flex items-center justify-center shrink-0",
                          selected ? "bg-accent text-on-accent" : "bg-white/[0.06] text-[#a39a91]"
                        )}
                      >
                        <Icon className="w-6 h-6" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-semibold">{m.title}</span>
                        <span className="block text-sm text-[#a39a91]">{m.blurb}</span>
                      </span>
                      {selected && <Check className="w-5 h-5 text-accent shrink-0 animate-pop-in" />}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <h1 className="text-3xl font-bold tracking-tight">Pick your units</h1>
              <p className="mt-2 text-base text-[#a39a91]">
                Used for weights across the app. More units live in Settings.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Weight unit">
                {(["kg", "lb"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    role="radio"
                    aria-checked={unit === u}
                    onClick={() => setUnit(u)}
                    className={cn(
                      "press rounded-2xl border py-6 text-2xl font-bold cursor-pointer transition-colors",
                      unit === u
                        ? "border-accent bg-accent/10 text-white"
                        : "border-white/[0.08] bg-[#151311] text-[#a39a91]"
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
              {mode !== "workout" && (
                <div className="mt-6 space-y-2">
                  <label className="text-sm font-semibold text-white" htmlFor="ob-region">
                    Where do you shop?
                  </label>
                  <SelectNative
                    id="ob-region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value as FoodRegionId)}
                  >
                    {FOOD_REGIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </SelectNative>
                  <p className="text-xs text-[#8a8178]">Food search shows products from your country first.</p>
                </div>
              )}
              <p className="mt-6 text-sm text-[#8a8178]">
                {mode === "workout"
                  ? "You're set up for training. Start a workout from the + button."
                  : mode === "nutrition"
                  ? "You're set up for nutrition. Set calorie targets in Settings, then log your first meal with +."
                  : "Log workouts and meals from the + button. Set calorie targets in Settings."}
              </p>
            </>
          )}
        </div>

        <div className="pt-6 flex gap-3">
          {step > 0 && (
            <Button variant="secondary" size="lg" onClick={() => setStep(0)} disabled={saving}>
              Back
            </Button>
          )}
          <Button
            size="lg"
            className="flex-1"
            disabled={saving}
            onClick={() => (step === 0 ? setStep(1) : void finish())}
          >
            {step === 0 ? "Continue" : saving ? "Saving..." : "Start"}
          </Button>
        </div>
      </div>
    </div>
  );
}
