export interface SeedFood {
  externalId: string;
  name: string;
  brand: string | null;
  servingSize: number;
  servingUnit: string;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
}

export const SEED_FOODS: SeedFood[] = [
  { externalId: "seed-chicken-breast", name: "Grilled Chicken Breast", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0, sugarG: 0, sodiumMg: 74 },
  { externalId: "seed-jasmine-rice", name: "Cooked Jasmine Rice", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3, fiberG: 0.4, sugarG: 0.1, sodiumMg: 1 },
  { externalId: "seed-olive-oil", name: "Extra Virgin Olive Oil", brand: "Generic", servingSize: 14, servingUnit: "g", caloriesKcal: 119, proteinG: 0, carbsG: 0, fatG: 13.5, fiberG: 0, sugarG: 0, sodiumMg: 0 },
  { externalId: "seed-rolled-oats", name: "Rolled Oats (Dry)", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 389, proteinG: 16.9, carbsG: 66.3, fatG: 6.9, fiberG: 10.6, sugarG: 0.9, sodiumMg: 2 },
  { externalId: "seed-whole-egg", name: "Whole Egg (Large)", brand: "Generic", servingSize: 50, servingUnit: "g", caloriesKcal: 72, proteinG: 6.3, carbsG: 0.4, fatG: 4.8, fiberG: 0, sugarG: 0.2, sodiumMg: 71 },
  { externalId: "seed-egg-whites", name: "Liquid Egg Whites", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 52, proteinG: 10.9, carbsG: 0.7, fatG: 0.2, fiberG: 0, sugarG: 0.7, sodiumMg: 166 },
  { externalId: "seed-whey-protein", name: "Whey Protein Isolate", brand: "Generic", servingSize: 30, servingUnit: "g", caloriesKcal: 112, proteinG: 25, carbsG: 1.5, fatG: 0.5, fiberG: 0, sugarG: 0.8, sodiumMg: 85 },
  { externalId: "seed-banana", name: "Banana", brand: "Generic", servingSize: 118, servingUnit: "g", caloriesKcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, fiberG: 3.1, sugarG: 14.4, sodiumMg: 1 },
  { externalId: "seed-greek-yogurt", name: "Plain Greek Yogurt (0% Fat)", brand: "Generic", servingSize: 170, servingUnit: "g", caloriesKcal: 100, proteinG: 17, carbsG: 6, fatG: 0.7, fiberG: 0, sugarG: 4.5, sodiumMg: 60 },
  { externalId: "seed-salmon", name: "Atlantic Salmon Fillet (Cooked)", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 208, proteinG: 20.4, carbsG: 0, fatG: 13.4, fiberG: 0, sugarG: 0, sodiumMg: 59 },
  { externalId: "seed-broccoli", name: "Steamed Broccoli", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 35, proteinG: 2.4, carbsG: 7.2, fatG: 0.4, fiberG: 3.3, sugarG: 1.4, sodiumMg: 41 },
  { externalId: "seed-avocado", name: "Avocado", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 160, proteinG: 2, carbsG: 8.5, fatG: 14.7, fiberG: 6.7, sugarG: 0.7, sodiumMg: 7 },
  { externalId: "seed-sweet-potato", name: "Baked Sweet Potato", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 90, proteinG: 2, carbsG: 20.7, fatG: 0.2, fiberG: 3.3, sugarG: 6.5, sodiumMg: 36 },
  { externalId: "seed-almonds", name: "Raw Almonds", brand: "Generic", servingSize: 28, servingUnit: "g", caloriesKcal: 164, proteinG: 6, carbsG: 6.1, fatG: 14.2, fiberG: 3.5, sugarG: 1.2, sodiumMg: 0 },
  { externalId: "seed-peanut-butter", name: "Natural Peanut Butter", brand: "Generic", servingSize: 32, servingUnit: "g", caloriesKcal: 190, proteinG: 8, carbsG: 6, fatG: 16, fiberG: 2.5, sugarG: 2, sodiumMg: 120 },
  { externalId: "seed-lean-beef", name: "93% Lean Ground Beef (Cooked)", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 193, proteinG: 26, carbsG: 0, fatG: 9.2, fiberG: 0, sugarG: 0, sodiumMg: 72 },
  { externalId: "seed-cottage-cheese", name: "Low-Fat Cottage Cheese (2%)", brand: "Generic", servingSize: 113, servingUnit: "g", caloriesKcal: 92, proteinG: 12.5, carbsG: 4.9, fatG: 2.6, fiberG: 0, sugarG: 4.5, sodiumMg: 350 },
  { externalId: "seed-blueberries", name: "Blueberries (Fresh)", brand: "Generic", servingSize: 100, servingUnit: "g", caloriesKcal: 57, proteinG: 0.7, carbsG: 14.5, fatG: 0.3, fiberG: 2.4, sugarG: 10, sodiumMg: 1 },
  { externalId: "seed-sourdough-bread", name: "Sourdough Bread", brand: "Generic", servingSize: 50, servingUnit: "g", caloriesKcal: 135, proteinG: 5, carbsG: 26, fatG: 1, fiberG: 1.5, sugarG: 1, sodiumMg: 260 },
  { externalId: "seed-milk-2pct", name: "Milk (2% Reduced Fat)", brand: "Generic", servingSize: 244, servingUnit: "ml", caloriesKcal: 122, proteinG: 8.1, carbsG: 11.7, fatG: 4.8, fiberG: 0, sugarG: 12.3, sodiumMg: 115 },
];
