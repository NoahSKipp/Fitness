export const FOOD_REGIONS = [
  { id: "world", label: "Worldwide", lc: "en" },
  { id: "de", label: "Germany", lc: "de" },
  { id: "at", label: "Austria", lc: "de" },
  { id: "ch", label: "Switzerland", lc: "de" },
  { id: "es", label: "Spain", lc: "es" },
  { id: "fr", label: "France", lc: "fr" },
  { id: "it", label: "Italy", lc: "it" },
  { id: "pt", label: "Portugal", lc: "pt" },
  { id: "nl", label: "Netherlands", lc: "nl" },
  { id: "be", label: "Belgium", lc: "fr" },
  { id: "pl", label: "Poland", lc: "pl" },
  { id: "se", label: "Sweden", lc: "sv" },
  { id: "uk", label: "United Kingdom", lc: "en" },
  { id: "us", label: "United States", lc: "en" },
  { id: "ca", label: "Canada", lc: "en" },
  { id: "au", label: "Australia", lc: "en" },
  { id: "mx", label: "Mexico", lc: "es" },
  { id: "br", label: "Brazil", lc: "pt" },
] as const;

export type FoodRegionId = (typeof FOOD_REGIONS)[number]["id"];
export const FOOD_REGION_IDS = FOOD_REGIONS.map((r) => r.id) as [FoodRegionId, ...FoodRegionId[]];
