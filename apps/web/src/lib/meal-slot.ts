import type { MealSlot } from "@anvil/shared";

/** Sensible meal for the current time of day. */
export function defaultMealSlot(now: Date = new Date()): MealSlot {
  const h = now.getHours() + now.getMinutes() / 60;
  if (h >= 4 && h < 10.5) return "breakfast";
  if (h >= 10.5 && h < 15) return "lunch";
  if (h >= 15 && h < 17.5) return "snacks";
  if (h >= 17.5 && h < 21.5) return "dinner";
  return "snacks";
}
