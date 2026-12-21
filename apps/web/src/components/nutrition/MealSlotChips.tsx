import { MEAL_SLOTS, type MealSlot } from "@anvil/shared";
import { cn } from "../ui/primitives";

const LABEL: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

export function MealSlotChips({
  value,
  onChange,
}: {
  value: MealSlot;
  onChange: (slot: MealSlot) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#0d0c0a] p-1 border border-white/[0.06]" role="radiogroup" aria-label="Meal">
      {MEAL_SLOTS.map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          onClick={() => onChange(s)}
          className={cn(
            "h-8 rounded-lg text-xs font-semibold cursor-pointer transition-colors",
            value === s ? "bg-accent text-black" : "text-[#a39a91] hover:text-white"
          )}
        >
          {LABEL[s]}
        </button>
      ))}
    </div>
  );
}
