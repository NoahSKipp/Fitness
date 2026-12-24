import { STANDARD_PLATES, type WeightUnit } from "@anvil/shared";

/** The bar and plates at your gym, kept on this device per unit. */
export interface PlateSetup {
  bar: number;
  plates: number[];
}

export const PLATE_SIZES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 2, 1.5, 1.25, 1, 0.5],
  lb: [55, 45, 35, 25, 10, 5, 2.5, 1.25, 1, 0.5],
};
export const BAR_PRESETS: Record<WeightUnit, number[]> = { kg: [20, 15, 10], lb: [45, 35, 25] };

const key = (unit: WeightUnit) => `anvil-plates-${unit}`;

export function loadPlateSetup(unit: WeightUnit): PlateSetup {
  const fallback = { bar: BAR_PRESETS[unit][0], plates: STANDARD_PLATES[unit] };
  try {
    const raw = JSON.parse(localStorage.getItem(key(unit)) ?? "null") as Partial<PlateSetup> | null;
    return {
      bar: typeof raw?.bar === "number" && raw.bar >= 0 ? raw.bar : fallback.bar,
      plates: Array.isArray(raw?.plates) ? raw.plates.filter((p) => PLATE_SIZES[unit].includes(p)) : fallback.plates,
    };
  } catch {
    return fallback;
  }
}

export function savePlateSetup(unit: WeightUnit, setup: PlateSetup): void {
  try {
    localStorage.setItem(key(unit), JSON.stringify(setup));
  } catch {
    // storage full or blocked: the choice lasts until the calculator closes
  }
}
