/* =========================================================
   NutriBudget — seed data (MVP)
   In production this lives in Firestore collections:
     ingredients/{id}, recipes/{id}, stores/{id}
   Use this file as the seed source (scripts/seed.js).
   All prices are BHD, 3 decimals.
   ========================================================= */

const STORES = [
  { id: 'carrefour', name: 'Carrefour', factor: 1.00 },
  { id: 'lulu',      name: 'Lulu',      factor: 0.95 },
  { id: 'alosra',    name: 'Al Osra',   factor: 1.12 },
  { id: 'nesto',     name: 'Nesto',     factor: 0.97 },
  { id: 'nearest',   name: 'Your nearest grocery', factor: 1.05 }
];

/* One shared food taxonomy, in shopping order. Used by the at-home picker AND the grocery list. */
const CATEGORIES = ['Vegetables', 'Fruits', 'Protein', 'Dairy & Eggs', 'Bread & Bakery', 'Pantry', 'Frozen', 'Ready meals'];
const MEAL_TYPES = [
  { id: 'breakfast', label: 'Breakfast', hint: 'Quick mornings' },
  { id: 'lunch',     label: 'Lunch',     hint: 'Midday meals' },
  { id: 'dinner',    label: 'Dinner',    hint: 'Evening meals' }
];

/* unit: g | ml | pc. pack = size of one pack in that unit. base = price of one pack (BHD).
   category: one of CATEGORIES. kind: 'ingredient' (used in recipes, bought by the pack) or
   'ready_meal' (a whole meal from the kitchen: never a recipe ingredient, never bought; one pack serves `serves`
   people and it can fill the meal types in `mealTypes`). Ids never change: saved pantries and plans use them. */
const ingItem = (name, category, unit, pack, base) => ({ name, category, kind: 'ingredient', unit, pack, base });
const readyMeal = (name, base, serves, mealTypes, emoji, minutes, diet, allergens) =>
  ({ name, category: 'Ready meals', kind: 'ready_meal', unit: 'pc', pack: 1, base, serves, mealTypes, emoji, minutes, diet, allergens });
const INGREDIENTS = {
  // Vegetables
  potatoes:     ingItem('Potatoes', 'Vegetables', 'g', 1000, 0.350),
  tomatoes:     ingItem('Tomatoes', 'Vegetables', 'g', 1000, 0.500),
  onions:       ingItem('Onions', 'Vegetables', 'g', 1000, 0.300),
  garlic:       ingItem('Garlic', 'Vegetables', 'g', 200, 0.300),
  cucumber:     ingItem('Cucumbers', 'Vegetables', 'g', 1000, 0.450),
  spinach:      ingItem('Spinach', 'Vegetables', 'g', 250, 0.550),
  lettuce:      ingItem('Lettuce', 'Vegetables', 'pc', 1, 0.400),
  peppers:      ingItem('Bell peppers', 'Vegetables', 'g', 500, 0.650),
  carrots:      ingItem('Carrots', 'Vegetables', 'g', 1000, 0.350),
  herbs:        ingItem('Parsley & mint', 'Vegetables', 'pc', 2, 0.200),
  aubergine:    ingItem('Aubergine', 'Vegetables', 'g', 1000, 0.600),
  zucchini:     ingItem('Zucchini', 'Vegetables', 'g', 1000, 0.650),
  mushrooms:    ingItem('Mushrooms', 'Vegetables', 'g', 250, 0.550),
  broccoli:     ingItem('Broccoli', 'Vegetables', 'g', 500, 0.700),
  sweet_potatoes: ingItem('Sweet potatoes', 'Vegetables', 'g', 1000, 0.650),
  // Fruits
  lemons:       ingItem('Lemons', 'Fruits', 'pc', 6, 0.450),
  strawberries: ingItem('Strawberries', 'Fruits', 'g', 250, 0.900),
  mango:        ingItem('Mango', 'Fruits', 'g', 1000, 1.200),
  bananas:      ingItem('Bananas', 'Fruits', 'g', 1000, 0.450),
  apples:       ingItem('Apples', 'Fruits', 'g', 1000, 0.700),
  dates:        ingItem('Dates', 'Fruits', 'g', 500, 1.000),
  oranges:      ingItem('Oranges', 'Fruits', 'g', 1000, 0.500),
  avocado:      ingItem('Avocado', 'Fruits', 'pc', 2, 0.650),
  // Protein
  chicken:      ingItem('Chicken breast', 'Protein', 'g', 1000, 2.400),
  beef_mince:   ingItem('Beef mince', 'Protein', 'g', 500, 1.900),
  shrimp:       ingItem('Shrimp', 'Protein', 'g', 500, 2.600),
  white_fish:   ingItem('White fish fillet', 'Protein', 'g', 500, 2.100),
  salmon:       ingItem('Salmon fillet', 'Protein', 'g', 400, 3.400),
  smoked_salmon: ingItem('Smoked salmon', 'Protein', 'g', 100, 1.450),
  chicken_strips: ingItem('Frozen chicken strips', 'Protein', 'g', 750, 2.100),
  chicken_nuggets: ingItem('Chicken nuggets', 'Protein', 'g', 750, 1.900),
  tuna_can:     ingItem('Canned tuna', 'Protein', 'g', 160, 0.450),
  lamb:         ingItem('Lamb cubes', 'Protein', 'g', 500, 2.900),
  turkey_slices: ingItem('Turkey slices', 'Protein', 'g', 150, 0.900),
  // Dairy & Eggs
  eggs:         ingItem('Eggs', 'Dairy & Eggs', 'pc', 12, 0.950),
  milk:         ingItem('Milk', 'Dairy & Eggs', 'ml', 1000, 0.550),
  yogurt:       ingItem('Plain yogurt', 'Dairy & Eggs', 'g', 500, 0.450),
  cream_cheese: ingItem('Cream cheese', 'Dairy & Eggs', 'g', 200, 0.850),
  labneh:       ingItem('Labneh', 'Dairy & Eggs', 'g', 400, 0.750),
  cheddar:      ingItem('Cheddar', 'Dairy & Eggs', 'g', 200, 0.950),
  butter:       ingItem('Butter', 'Dairy & Eggs', 'g', 200, 0.900),
  feta:         ingItem('Feta cheese', 'Dairy & Eggs', 'g', 200, 0.850),
  halloumi:     ingItem('Halloumi', 'Dairy & Eggs', 'g', 250, 1.250),
  mozzarella:   ingItem('Mozzarella', 'Dairy & Eggs', 'g', 200, 0.950),
  laban:        ingItem('Laban', 'Dairy & Eggs', 'ml', 1000, 0.400),
  // Bread & Bakery
  pita:         ingItem('Arabic bread', 'Bread & Bakery', 'pc', 6, 0.250),
  tortillas:    ingItem('Tortillas', 'Bread & Bakery', 'pc', 8, 0.650),
  sourdough:    ingItem('Sourdough bread', 'Bread & Bakery', 'pc', 10, 1.200),   // pc = slices
  toast_bread:  ingItem('Toast bread', 'Bread & Bakery', 'pc', 20, 0.450),       // pc = slices
  burger_buns:  ingItem('Burger buns', 'Bread & Bakery', 'pc', 6, 0.500),
  // Pantry
  rice:         ingItem('Basmati rice', 'Pantry', 'g', 2000, 1.600),
  pasta:        ingItem('Pasta', 'Pantry', 'g', 500, 0.400),
  noodles:      ingItem('Egg noodles', 'Pantry', 'g', 400, 0.550),
  lentils:      ingItem('Red lentils', 'Pantry', 'g', 1000, 0.750),
  chickpeas:    ingItem('Chickpeas (can)', 'Pantry', 'g', 400, 0.280),
  tomato_can:   ingItem('Chopped tomatoes (can)', 'Pantry', 'g', 400, 0.250),
  tomato_paste: ingItem('Tomato paste', 'Pantry', 'g', 135, 0.180),
  olive_oil:    ingItem('Olive oil', 'Pantry', 'ml', 1000, 2.200),
  spices:       ingItem('Spice mix', 'Pantry', 'g', 100, 0.500),
  peanut_butter: ingItem('Peanut butter', 'Pantry', 'g', 340, 0.900),
  oats:         ingItem('Oats', 'Pantry', 'g', 500, 0.650),
  zaatar:       ingItem("Za'atar", 'Pantry', 'g', 200, 0.700),
  honey:        ingItem('Honey', 'Pantry', 'g', 500, 2.200),
  tahini:       ingItem('Tahini', 'Pantry', 'g', 300, 0.950),
  bulgur:       ingItem('Bulgur', 'Pantry', 'g', 500, 0.450),
  corn_can:     ingItem('Sweetcorn (can)', 'Pantry', 'g', 340, 0.300),
  // Frozen
  mixed_veg:    ingItem('Frozen mixed veg', 'Frozen', 'g', 1000, 0.800),
  frozen_peas:  ingItem('Frozen peas', 'Frozen', 'g', 1000, 0.700),
  frozen_fries: ingItem('Frozen fries', 'Frozen', 'g', 1000, 0.950),
  frozen_berries: ingItem('Frozen berries', 'Frozen', 'g', 500, 1.300),
  frozen_paratha: ingItem('Frozen paratha', 'Frozen', 'pc', 5, 0.600),
  // Ready meals (price = one pack; only used when the user has them at home, so they always cost 0 in a plan)
  frozen_pizza:   readyMeal('Frozen pizza', 1.500, 3, ['lunch', 'dinner'], '🍕', 15, 'vegetarian', ['gluten', 'dairy']),
  mac_cheese:     readyMeal('Boxed mac and cheese', 0.750, 3, ['lunch', 'dinner'], '🧀', 12, 'vegetarian', ['gluten', 'dairy']),
  instant_noodles: readyMeal('Instant noodles', 0.150, 1, ['lunch'], '🍜', 5, 'vegetarian', ['gluten']),
  frozen_lasagna: readyMeal('Frozen lasagna', 2.400, 4, ['lunch', 'dinner'], '🍝', 45, 'meat', ['gluten', 'dairy']),
  frozen_biryani: readyMeal('Frozen chicken biryani', 1.300, 2, ['lunch', 'dinner'], '🍛', 10, 'meat', []),
  foul_can:       readyMeal('Foul medames (can)', 0.350, 2, ['breakfast', 'lunch'], '🥫', 10, 'vegetarian', [])
};

/* Quantities are PER SERVING.
   mealTypes: which meals a recipe can fill (breakfast | lunch | dinner)
   diet: meat | pescatarian | vegetarian
   allergens: nuts, dairy, gluten, eggs, shellfish, fish
   health: 1 to 5 (5 = healthiest), minutes = total time */
const RECIPES = [
  { id: 'lemon_chicken', name: 'Lemon herb chicken', emoji: '🍋', mealTypes: ['dinner'], diet: 'meat', allergens: [], minutes: 35, kcal: 520, health: 4,
    ing: { chicken: 180, potatoes: 200, lemons: 0.5, garlic: 6, herbs: 0.25, olive_oil: 10 } },
  { id: 'chickpea_bowls', name: 'Chickpea garden bowls', emoji: '🥗', mealTypes: ['lunch', 'dinner'], diet: 'vegetarian', allergens: [], minutes: 20, kcal: 480, health: 5,
    ing: { chickpeas: 200, cucumber: 120, tomatoes: 120, rice: 75, lemons: 0.25, herbs: 0.25, olive_oil: 10 } },
  { id: 'tomato_lentil_pasta', name: 'Tomato lentil pasta', emoji: '🍝', mealTypes: ['dinner'], diet: 'vegetarian', allergens: ['gluten'], minutes: 25, kcal: 560, health: 4,
    ing: { pasta: 100, lentils: 40, tomato_can: 200, onions: 60, garlic: 5, olive_oil: 8 } },
  { id: 'chicken_machboos', name: 'Chicken machboos', emoji: '🍛', mealTypes: ['dinner'], diet: 'meat', allergens: [], minutes: 60, kcal: 640, health: 3,
    ing: { chicken: 180, rice: 100, onions: 80, tomatoes: 80, spices: 6, lemons: 0.25 } },
  { id: 'shrimp_rice', name: 'Garlic shrimp rice', emoji: '🍤', mealTypes: ['dinner'], diet: 'pescatarian', allergens: ['shellfish'], minutes: 25, kcal: 510, health: 4,
    ing: { shrimp: 150, rice: 80, garlic: 8, peppers: 80, lemons: 0.25, olive_oil: 8 } },
  { id: 'fish_tikka', name: 'Fish tikka with rice', emoji: '🐟', mealTypes: ['dinner'], diet: 'pescatarian', allergens: ['fish', 'dairy'], minutes: 30, kcal: 530, health: 4,
    ing: { white_fish: 170, yogurt: 60, rice: 80, spices: 5, cucumber: 80, lemons: 0.25 } },
  { id: 'veggie_omelette_wraps', name: 'Veggie omelette wraps', emoji: '🌯', mealTypes: ['lunch', 'dinner'], diet: 'vegetarian', allergens: ['eggs', 'gluten'], minutes: 15, kcal: 450, health: 4,
    ing: { eggs: 2, pita: 1.5, spinach: 40, tomatoes: 80, onions: 30 } },
  { id: 'beef_kofta', name: 'Beef kofta & salad', emoji: '🥙', mealTypes: ['lunch', 'dinner'], diet: 'meat', allergens: ['gluten'], minutes: 30, kcal: 610, health: 3,
    ing: { beef_mince: 150, onions: 40, herbs: 0.25, pita: 1, lettuce: 0.25, tomatoes: 80, cucumber: 60, spices: 4 } },
  { id: 'dal_rice', name: 'Red lentil dal & rice', emoji: '🍲', mealTypes: ['dinner'], diet: 'vegetarian', allergens: [], minutes: 35, kcal: 500, health: 5,
    ing: { lentils: 80, rice: 70, onions: 50, garlic: 5, tomato_can: 100, spices: 5 } },
  { id: 'halloumi_salad', name: 'Warm halloumi salad', emoji: '🧀', mealTypes: ['lunch', 'dinner'], diet: 'vegetarian', allergens: ['dairy'], minutes: 15, kcal: 470, health: 4,
    ing: { halloumi: 90, lettuce: 0.3, tomatoes: 100, cucumber: 80, peppers: 60, olive_oil: 10 } },
  { id: 'spinach_feta_pasta', name: 'Spinach & feta pasta', emoji: '🥬', mealTypes: ['dinner'], diet: 'vegetarian', allergens: ['dairy', 'gluten'], minutes: 20, kcal: 590, health: 3,
    ing: { pasta: 100, spinach: 70, feta: 50, garlic: 5, olive_oil: 10 } },
  { id: 'peanut_noodles', name: 'Peanut veggie noodles', emoji: '🥜', mealTypes: ['dinner'], diet: 'vegetarian', allergens: ['nuts', 'gluten', 'eggs'], minutes: 20, kcal: 620, health: 3,
    ing: { noodles: 100, peanut_butter: 30, carrots: 80, peppers: 80, garlic: 4 } },
  { id: 'baked_salmon', name: 'Baked salmon & potatoes', emoji: '🍣', mealTypes: ['dinner'], diet: 'pescatarian', allergens: ['fish'], minutes: 35, kcal: 600, health: 5,
    ing: { salmon: 150, potatoes: 220, lemons: 0.25, herbs: 0.25, olive_oil: 10 } },
  { id: 'veg_fried_rice', name: 'Vegetable fried rice', emoji: '🍚', mealTypes: ['dinner'], diet: 'vegetarian', allergens: ['eggs'], minutes: 20, kcal: 520, health: 3,
    ing: { rice: 90, mixed_veg: 150, eggs: 1, garlic: 4, onions: 30 } },
  { id: 'shakshuka', name: 'Shakshuka', emoji: '🍳', mealTypes: ['breakfast', 'dinner'], diet: 'vegetarian', allergens: ['eggs', 'gluten'], minutes: 25, kcal: 430, health: 4,
    ing: { eggs: 2, tomato_can: 200, peppers: 80, onions: 50, pita: 1, spices: 3 } },
  { id: 'chicken_shawarma_bowl', name: 'Chicken shawarma bowl', emoji: '🥘', mealTypes: ['lunch', 'dinner'], diet: 'meat', allergens: ['dairy'], minutes: 30, kcal: 580, health: 4,
    ing: { chicken: 170, rice: 75, yogurt: 50, cucumber: 70, tomatoes: 70, spices: 5, garlic: 4 } },
  { id: 'chicken_stir_fry', name: 'Chicken veggie stir-fry', emoji: '🥢', mealTypes: ['dinner'], diet: 'meat', allergens: [], minutes: 20, kcal: 490, health: 5,
    ing: { chicken: 160, mixed_veg: 150, rice: 70, garlic: 5, olive_oil: 8 } },
  { id: 'potato_egg_hash', name: 'Potato & egg hash', emoji: '🥔', mealTypes: ['dinner'], diet: 'vegetarian', allergens: ['eggs'], minutes: 25, kcal: 470, health: 3,
    ing: { potatoes: 250, eggs: 2, onions: 50, peppers: 60, olive_oil: 8 } },

  /* ---------- Breakfast ---------- */
  { id: 'oats_banana', name: 'Oats with banana', emoji: '🥣', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['gluten', 'dairy'], minutes: 10, kcal: 380, health: 5,
    ing: { oats: 60, milk: 200, bananas: 100, honey: 10 } },
  { id: 'labneh_zaatar_toast', name: "Labneh and za'atar toast", emoji: '🍞', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['dairy', 'gluten'], minutes: 10, kcal: 360, health: 4,
    ing: { toast_bread: 2, labneh: 60, zaatar: 5, olive_oil: 8, cucumber: 60 } },
  { id: 'cheese_omelette', name: 'Cheese omelette', emoji: '🍳', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['eggs', 'dairy', 'gluten'], minutes: 12, kcal: 420, health: 3,
    ing: { eggs: 2, cheddar: 30, butter: 8, tomatoes: 60, toast_bread: 1 } },
  { id: 'fruit_yogurt_bowl', name: 'Fruit and yogurt bowl', emoji: '🍓', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['dairy'], minutes: 8, kcal: 330, health: 5,
    ing: { yogurt: 150, strawberries: 60, mango: 80, honey: 10 } },
  { id: 'tortilla_egg_wrap', name: 'Tortilla egg wrap', emoji: '🌯', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['eggs', 'gluten', 'dairy'], minutes: 12, kcal: 430, health: 4,
    ing: { tortillas: 1, eggs: 2, cheddar: 20, peppers: 40, spinach: 20 } },
  { id: 'salmon_cream_sourdough', name: 'Smoked salmon and cream cheese sourdough', emoji: '🥯', mealTypes: ['breakfast'], diet: 'pescatarian', allergens: ['fish', 'dairy', 'gluten'], minutes: 10, kcal: 420, health: 4,
    ing: { sourdough: 2, smoked_salmon: 50, cream_cheese: 30, cucumber: 40, lemons: 0.1 } },
  { id: 'banana_pancakes', name: 'Banana oat pancakes', emoji: '🥞', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['eggs', 'gluten', 'dairy'], minutes: 20, kcal: 410, health: 4,
    ing: { bananas: 100, oats: 40, eggs: 1, milk: 60, honey: 10 } },
  { id: 'halloumi_plate', name: 'Halloumi breakfast plate', emoji: '🧀', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['dairy', 'gluten'], minutes: 15, kcal: 450, health: 3,
    ing: { halloumi: 60, tomatoes: 80, cucumber: 60, pita: 1, olive_oil: 5 } },
  { id: 'avocado_egg_toast', name: 'Avocado egg toast', emoji: '🥑', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['eggs', 'gluten'], minutes: 10, kcal: 420, health: 5,
    ing: { sourdough: 2, avocado: 0.5, eggs: 1, lemons: 0.1 } },
  { id: 'pb_banana_toast', name: 'Peanut butter banana toast', emoji: '🍌', mealTypes: ['breakfast'], diet: 'vegetarian', allergens: ['nuts', 'gluten'], minutes: 5, kcal: 420, health: 3,
    ing: { toast_bread: 2, peanut_butter: 25, bananas: 100 } },

  /* ---------- Lunch ---------- */
  { id: 'tuna_salad_wrap', name: 'Tuna salad wrap', emoji: '🌯', mealTypes: ['lunch'], diet: 'pescatarian', allergens: ['fish', 'gluten'], minutes: 15, kcal: 480, health: 4,
    ing: { tuna_can: 80, tortillas: 1, lettuce: 0.15, tomatoes: 60, cucumber: 50, lemons: 0.1 } },
  { id: 'lentil_soup', name: 'Lentil soup and bread', emoji: '🍲', mealTypes: ['lunch'], diet: 'vegetarian', allergens: ['gluten'], minutes: 30, kcal: 420, health: 5,
    ing: { lentils: 70, onions: 50, carrots: 60, spices: 3, pita: 1, lemons: 0.2 } },
  { id: 'hummus_veg_plate', name: 'Hummus and veggie plate', emoji: '🥙', mealTypes: ['lunch'], diet: 'vegetarian', allergens: ['gluten'], minutes: 10, kcal: 450, health: 5,
    ing: { chickpeas: 150, tahini: 20, lemons: 0.25, garlic: 3, carrots: 60, cucumber: 60, pita: 1 } },
  { id: 'chicken_tortilla_wrap', name: 'Chicken tortilla wrap', emoji: '🌮', mealTypes: ['lunch'], diet: 'meat', allergens: ['gluten', 'dairy'], minutes: 20, kcal: 540, health: 4,
    ing: { chicken: 120, tortillas: 1, lettuce: 0.15, tomatoes: 50, yogurt: 30, spices: 3 } },
  { id: 'tuna_pasta_salad', name: 'Tuna pasta salad', emoji: '🥗', mealTypes: ['lunch'], diet: 'pescatarian', allergens: ['fish', 'gluten'], minutes: 20, kcal: 520, health: 4,
    ing: { pasta: 80, tuna_can: 70, corn_can: 40, cucumber: 50, lemons: 0.15, olive_oil: 8 } },
  { id: 'chicken_fattoush', name: 'Fattoush with chicken', emoji: '🥬', mealTypes: ['lunch'], diet: 'meat', allergens: ['gluten'], minutes: 20, kcal: 470, health: 5,
    ing: { chicken: 110, lettuce: 0.2, tomatoes: 80, cucumber: 60, pita: 0.5, lemons: 0.2, herbs: 0.2, olive_oil: 8 } },
  { id: 'cheese_quesadilla', name: 'Cheese and veggie quesadilla', emoji: '🫓', mealTypes: ['lunch'], diet: 'vegetarian', allergens: ['dairy', 'gluten'], minutes: 15, kcal: 520, health: 3,
    ing: { tortillas: 2, cheddar: 40, peppers: 50, corn_can: 30 } },
  { id: 'chicken_strips_fries', name: 'Chicken strips and oven fries', emoji: '🍗', mealTypes: ['lunch', 'dinner'], diet: 'meat', allergens: ['gluten'], minutes: 25, kcal: 610, health: 2,
    ing: { chicken_strips: 120, frozen_fries: 150, cucumber: 50, lemons: 0.1 } }
];


const ALLERGENS = [
  { id: 'nuts', label: 'Nuts' }, { id: 'dairy', label: 'Dairy' }, { id: 'gluten', label: 'Gluten' },
  { id: 'eggs', label: 'Eggs' }, { id: 'shellfish', label: 'Shellfish' }, { id: 'fish', label: 'Fish' }
];

/* Rewards: levels every 300 points. Coupons are placeholders until partner deals exist. */
const LEVEL_SIZE = 300;
const COUPONS = [
  { level: 2, title: '5% off fresh produce', note: 'Partner coupon (placeholder)' },
  { level: 3, title: '1 BHD off a 15 BHD shop', note: 'Partner coupon (placeholder)' },
  { level: 4, title: 'Free delivery on one order', note: 'Partner coupon (placeholder)' },
  { level: 5, title: '10% off pantry staples', note: 'Partner coupon (placeholder)' }
];

/* Deterministic per-store price: base x store factor x small per-item variation.
   Replace with Firestore prices/{ingredientId} -> { carrefour: 0.000, lulu: ... } later. */
function priceOf(ingId, storeId) {
  const ing = INGREDIENTS[ingId];
  const store = STORES.find(s => s.id === storeId) || STORES[0];
  let h = 0;
  const key = ingId + storeId;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const variation = 1 + ((h % 9) - 4) / 100; // -4% .. +4%
  return Math.round(ing.base * store.factor * variation * 1000) / 1000;
}
