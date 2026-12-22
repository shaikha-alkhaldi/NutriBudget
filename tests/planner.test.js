'use strict';
/* Planner and data rules (pure logic, no server): food taxonomy, at-home search, meal types,
   ready meals, migration of old profiles, plans and lists. Uses the same js/data.js and js/planner.js
   the browser loads (server/planner-vm.js). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Planner, RECIPES, INGREDIENTS } = require('../server/planner-vm');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const CATEGORIES = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'data.js'), 'utf8') + ';CATEGORIES');

/* values from the vm context have their own Array prototype: compare plain copies */
const plain = x => JSON.parse(JSON.stringify(x));
const deq = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);

const TYPES = ['breakfast', 'lunch', 'dinner'];
const COMBOS = [['breakfast'], ['lunch'], ['dinner'], ['breakfast', 'lunch'], ['breakfast', 'dinner'], ['lunch', 'dinner'], ['breakfast', 'lunch', 'dinner']];
const profile = (o = {}) => ({
  budget: { amount: 45, period: 'weekly' }, household: { adults: 2, kids: 1 },
  preferences: { diet: 'anything', allergies: [], dislikes: [] }, store: 'carrefour', pantry: [],
  mealTypes: ['dinner'], days: 5, ...o
});
const byName = n => Object.keys(INGREDIENTS).find(id => INGREDIENTS[id].name === n);

/* ---------------- Taxonomy ---------------- */
test('one shared taxonomy, in order, and every food belongs to it', () => {
  deq([...CATEGORIES], ['Vegetables', 'Fruits', 'Protein', 'Dairy & Eggs', 'Bread & Bakery', 'Pantry', 'Frozen', 'Ready meals']);
  const ids = Object.keys(INGREDIENTS);
  assert.ok(ids.length >= 60 && ids.length <= 80, ids.length + ' items');
  for (const id of ids) {
    const x = INGREDIENTS[id];
    assert.ok(CATEGORIES.includes(x.category), id);
    assert.ok(['ingredient', 'ready_meal'].includes(x.kind), id);
    assert.ok(x.base > 0 && x.pack > 0 && ['g', 'ml', 'pc'].includes(x.unit), id);
    assert.equal(x.kind === 'ready_meal', x.category === 'Ready meals', id);
    if (x.kind === 'ready_meal') {
      assert.ok(x.serves >= 1 && x.mealTypes.length && x.mealTypes.every(t => TYPES.includes(t)), id);
    }
  }
  for (const c of CATEGORIES) assert.ok(ids.some(id => INGREDIENTS[id].category === c), 'empty category ' + c);
});

test('every food the stakeholder named is there, in the right category', () => {
  const want = {
    'Dairy & Eggs': ['Milk', 'Plain yogurt', 'Cream cheese', 'Labneh', 'Cheddar', 'Butter'],
    'Bread & Bakery': ['Tortillas', 'Sourdough bread', 'Toast bread', 'Arabic bread'],
    'Fruits': ['Strawberries', 'Mango', 'Bananas', 'Apples', 'Dates', 'Oranges'],
    'Protein': ['Smoked salmon', 'Frozen chicken strips', 'Chicken nuggets', 'Canned tuna', 'Chicken breast', 'Beef mince', 'White fish fillet', 'Salmon fillet', 'Shrimp'],
    'Ready meals': ['Frozen pizza', 'Boxed mac and cheese', 'Instant noodles', 'Frozen lasagna']
  };
  for (const [cat, names] of Object.entries(want)) {
    for (const n of names) {
      const id = byName(n);
      assert.ok(id, 'missing ' + n);
      assert.equal(INGREDIENTS[id].category, cat, n);
    }
  }
  // Produce was split, meat and fish moved
  assert.equal(INGREDIENTS.tomatoes.category, 'Vegetables');
  assert.equal(INGREDIENTS.lemons.category, 'Fruits');
  assert.equal(INGREDIENTS.chicken.category, 'Protein');
  assert.equal(INGREDIENTS.white_fish.category, 'Protein');
});

test('every ingredient id from before the change still exists with the same name', () => {
  const old = {
    chicken: 'Chicken breast', beef_mince: 'Beef mince', shrimp: 'Shrimp', white_fish: 'White fish fillet', salmon: 'Salmon fillet',
    eggs: 'Eggs', feta: 'Feta cheese', halloumi: 'Halloumi', yogurt: 'Plain yogurt', chickpeas: 'Chickpeas (can)', lentils: 'Red lentils',
    pasta: 'Pasta', rice: 'Basmati rice', noodles: 'Egg noodles', tomato_can: 'Chopped tomatoes (can)', tomato_paste: 'Tomato paste',
    olive_oil: 'Olive oil', spices: 'Spice mix', peanut_butter: 'Peanut butter', potatoes: 'Potatoes', tomatoes: 'Tomatoes', onions: 'Onions',
    garlic: 'Garlic', lemons: 'Lemons', cucumber: 'Cucumbers', spinach: 'Spinach', lettuce: 'Lettuce', peppers: 'Bell peppers',
    carrots: 'Carrots', herbs: 'Parsley & mint', pita: 'Arabic bread', mixed_veg: 'Frozen mixed veg'
  };
  for (const [id, name] of Object.entries(old)) {
    assert.ok(INGREDIENTS[id], id);
    assert.equal(INGREDIENTS[id].name, name);
    assert.equal(INGREDIENTS[id].kind, 'ingredient');
  }
});

test('recipes: every one has meal types; 18 old dinners stay dinners; 8+ breakfasts, 6+ lunches; ready meals are never ingredients', () => {
  for (const r of RECIPES) {
    assert.ok(r.mealTypes.length && r.mealTypes.every(t => TYPES.includes(t)), r.id);
    for (const k of ['allergens', 'diet', 'minutes', 'kcal', 'health']) assert.ok(r[k] !== undefined, r.id + ' ' + k);
    for (const id of Object.keys(r.ing)) assert.equal(INGREDIENTS[id].kind, 'ingredient', r.id + ' uses ' + id);
  }
  const old = ['lemon_chicken', 'chickpea_bowls', 'tomato_lentil_pasta', 'chicken_machboos', 'shrimp_rice', 'fish_tikka', 'veggie_omelette_wraps', 'beef_kofta', 'dal_rice',
    'halloumi_salad', 'spinach_feta_pasta', 'peanut_noodles', 'baked_salmon', 'veg_fried_rice', 'shakshuka', 'chicken_shawarma_bowl', 'chicken_stir_fry', 'potato_egg_hash'];
  for (const id of old) {
    const r = RECIPES.find(x => x.id === id);
    assert.ok(r.mealTypes.includes('dinner'), id);
    if (id !== 'shakshuka') assert.ok(!r.mealTypes.includes('breakfast'), id + ' must not be relabelled as breakfast');
  }
  const newOnes = t => RECIPES.filter(r => !old.includes(r.id) && r.mealTypes.includes(t)).length;
  assert.ok(newOnes('breakfast') >= 8, 'breakfasts');
  assert.ok(newOnes('lunch') >= 6, 'lunches');
});

/* ---------------- At-home search ---------------- */
test('at-home search filters across all categories as you type', () => {
  assert.equal(Planner.searchFoods('').length, Object.keys(INGREDIENTS).length);
  deq(Planner.searchFoods('mango'), ['mango']);
  assert.ok(Planner.searchFoods('MILK').includes('milk'), 'case does not matter');
  assert.ok(Planner.searchFoods('  tortil ').includes('tortillas'), 'partial and trimmed');
  const chicken = Planner.searchFoods('chicken').map(id => INGREDIENTS[id].category);
  assert.ok(chicken.includes('Protein') && chicken.includes('Ready meals'), 'matches in several categories');
  deq(Planner.searchFoods('fruit').map(id => INGREDIENTS[id].category).filter((c, i, a) => a.indexOf(c) === i), ['Fruits']);
  deq(Planner.searchFoods('xyz not food'), []);
  // results come back in taxonomy order
  const cats = Planner.searchFoods('').map(id => CATEGORIES.indexOf(INGREDIENTS[id].category));
  deq(cats, cats.slice().sort((a, b) => a - b));
});

/* ---------------- Meal types ---------------- */
test('each of the 7 meal-type combinations plans the right number of meals, only of the selected types', () => {
  for (const types of COMBOS) {
    for (const days of [1, 5, 7]) {
      const p = profile({ mealTypes: types, days });
      const plan = Planner.generate(p);
      assert.equal(plan.meals.length, types.length * days, types + ' x ' + days);
      assert.ok(plan.meals.every(m => types.includes(m.mealType)), 'only selected types');
      for (let d = 0; d < days; d++) {
        const dayMeals = plan.meals.filter(m => m.day === Planner.DAYS[d]).map(m => m.mealType);
        deq(dayMeals, types, 'each day has one of each selected type, in order');
      }
      for (const m of plan.meals) assert.ok(RECIPES.find(r => r.id === m.recipeId).mealTypes.includes(m.mealType), 'recipe fits its slot');
      assert.equal(Planner.describeMeals(types, days).endsWith(`= ${types.length * days} ${types.length * days === 1 ? 'meal' : 'meals'}`), true);
    }
  }
  assert.equal(Planner.describeMeals(['dinner', 'breakfast'], 5), 'Breakfast and dinner on 5 days = 10 meals');
  assert.equal(Planner.describeMeals(['breakfast', 'lunch', 'dinner'], 1), 'Breakfast, lunch and dinner on 1 day = 3 meals');
});

test('the grocery list matches the plan for every combination', () => {
  for (const types of COMBOS) {
    const p = profile({ mealTypes: types, days: 7, pantry: ['rice', 'olive_oil'] });
    const plan = Planner.generate(p);
    const list = Planner.groceryList(plan, p);
    const need = {};
    for (const m of plan.meals) for (const [id, q] of Object.entries(RECIPES.find(r => r.id === m.recipeId).ing)) need[id] = (need[id] || 0) + q * m.servings;
    deq(list.items.map(i => i.id).sort(), Object.keys(need).sort(), types.join('+'));
    for (const it of list.items) assert.equal(it.packs, Math.ceil(need[it.id] / INGREDIENTS[it.id].pack - 1e-9), it.id);
    assert.equal(list.total, plan.total);
    // grouped in taxonomy order
    const order = list.items.map(i => CATEGORIES.indexOf(i.category));
    deq(order, order.slice().sort((a, b) => a - b));
    assert.ok(list.items.every(i => i.category === INGREDIENTS[i.id].category));
  }
});

test('no recipe repeats in a week where the pool allows it; breakfast repeats at most twice when the pool is small', () => {
  for (let k = 0; k < 10; k++) {
    const plan = Planner.generate(profile({ mealTypes: ['breakfast', 'lunch', 'dinner'], days: 7 }));
    const ids = plan.meals.map(m => m.recipeId);
    assert.equal(new Set(ids).size, ids.length, 'all 21 meals different');
  }
  // eggs and fish allergy, no nuts: 4 breakfasts left for 7 mornings
  const small = profile({ mealTypes: ['breakfast'], days: 7, preferences: { diet: 'anything', allergies: ['eggs', 'fish', 'nuts'], dislikes: [] } });
  assert.equal(Planner.eligibleRecipes(small, 'breakfast').length, 4);
  for (let k = 0; k < 10; k++) {
    const counts = {};
    for (const m of Planner.generate(small).meals) counts[m.recipeId] = (counts[m.recipeId] || 0) + 1;
    assert.ok(Object.values(counts).every(n => n <= 2), JSON.stringify(counts));
  }
});

test('swaps stay within the same meal type', () => {
  const p = profile({ mealTypes: ['breakfast', 'lunch', 'dinner'], days: 4 });
  const plan = Planner.generate(p);
  for (let i = 0; i < plan.meals.length; i++) {
    for (const mode of ['cheaper', 'healthier', 'faster', 'new']) {
      const next = Planner.swap(plan, i, mode, p);
      if (!next) continue;   // "nothing fits" is a valid answer
      assert.equal(next.meals[i].mealType, plan.meals[i].mealType);
      assert.ok(RECIPES.find(r => r.id === next.meals[i].recipeId).mealTypes.includes(plan.meals[i].mealType), mode);
      assert.equal(next.meals.length, plan.meals.length);
    }
  }
});

test('zero meal types is refused, and so is a selected type with fewer than 2 recipes (the message names it)', () => {
  assert.equal(Planner.checkProfile(profile({ mealTypes: [] })), 'Pick at least one meal to plan.');
  assert.equal(Planner.checkProfile(profile({ mealTypes: ['breakfast', 'lunch', 'dinner'] })), '');
  const strict = { diet: 'vegetarian', allergies: ['gluten', 'eggs'], dislikes: [] };
  assert.match(Planner.checkProfile(profile({ mealTypes: ['breakfast'], preferences: strict })), /too few breakfast recipes/);
  assert.match(Planner.checkProfile(profile({ mealTypes: ['lunch'], preferences: { diet: 'vegetarian', allergies: ['gluten', 'dairy'], dislikes: [] } })), /too few lunch recipes/);
});

test('a profile with the old `dinners` field migrates to dinner-only meal types', () => {
  const old = { ...profile(), dinners: 4 }; delete old.mealTypes; delete old.days;
  const p = Planner.migrateProfile(old);
  deq(p.mealTypes, ['dinner']); assert.equal(p.days, 4); assert.equal('dinners' in p, false);
  assert.equal(Planner.migrateProfile(p).days, 4, 'idempotent');
  deq(Planner.migrateProfile({}).mealTypes, ['dinner']); assert.equal(Planner.migrateProfile({}).days, 5);
  const plan = Planner.generate(old);   // the planner also accepts the old shape
  assert.equal(plan.meals.length, 4); assert.ok(plan.meals.every(m => m.mealType === 'dinner'));
});

test('old saved plans and lists still load: meals become dinners, list items move to the new categories', () => {
  const oldPlan = { weekId: '2026-W40', meals: [{ day: 'Mon', recipeId: 'lemon_chicken', servings: 2, cost: 1.2 }] };
  assert.equal(Planner.normalizePlan(oldPlan).meals[0].mealType, 'dinner');
  assert.equal(Planner.mealInfo(Planner.normalizePlan(oldPlan).meals[0]).name, 'Lemon herb chicken');
  const oldList = { items: [
    { id: 'pita', name: 'Arabic bread', category: 'Bakery', cost: 0.25 },
    { id: 'chicken', name: 'Chicken breast', category: 'Meat & Fish', cost: 2.4 },
    { id: 'lemons', name: 'Lemons', category: 'Produce', cost: 0.45, checked: true },
    { id: 'tomatoes', name: 'Tomatoes', category: 'Produce', cost: 0.5 }
  ] };
  const l = Planner.normalizeList(oldList);
  deq(l.items.map(i => i.category), ['Vegetables', 'Fruits', 'Protein', 'Bread & Bakery']);
  assert.equal(l.items.find(i => i.id === 'lemons').checked, true, 'ticks are kept');
});

/* ---------------- At home and ready meals ---------------- */
test('at-home ingredients cost 0 and are tagged; everything else is priced', () => {
  const p = profile({ pantry: ['rice', 'onions', 'olive_oil'], mealTypes: ['lunch', 'dinner'], days: 7 });
  const list = Planner.groceryList(Planner.generate(p), p);
  for (const it of list.items) {
    assert.equal(it.inPantry, p.pantry.includes(it.id), it.id);
    if (it.inPantry) assert.equal(it.cost, 0); else assert.ok(it.cost > 0, it.id);
  }
});

test('ready meals at home: one suitable slot each, at most 2 a week, 0 BHD, enough packs, never on the list', () => {
  const pantry = ['frozen_pizza', 'mac_cheese', 'frozen_lasagna', 'instant_noodles', 'rice'];
  for (const types of COMBOS) {
    for (let k = 0; k < 5; k++) {
      const p = profile({ mealTypes: types, days: 7, pantry, household: { adults: 3, kids: 2 } });
      const plan = Planner.generate(p);
      const ready = plan.meals.filter(m => m.readyId);
      assert.ok(ready.length <= 2, 'at most 2 a week');
      assert.equal(new Set(ready.map(m => m.readyId)).size, ready.length, 'each in one slot only');
      for (const m of ready) {
        const x = INGREDIENTS[m.readyId];
        assert.ok(x.mealTypes.includes(m.mealType), 'suitable slot');
        assert.equal(m.cost, 0);
        assert.equal(m.packs, Math.ceil(m.servings / x.serves - 1e-9), 'enough packs for the household');
        assert.ok(m.packs * x.serves >= m.servings);
        assert.equal(Planner.mealInfo(m).ready, true);
      }
      if (types.some(t => t !== 'breakfast')) assert.equal(ready.length, 2, types + ': lunch or dinner slots get both');
      else assert.equal(ready.length, 0, 'none of these ready meals fits breakfast');
      const list = Planner.groceryList(plan, p);
      assert.ok(list.items.every(i => INGREDIENTS[i.id].kind === 'ingredient'), 'never a purchase');
      assert.equal(plan.meals.length, types.length * 7, 'the slot is still counted as a meal');
    }
  }
  // a breakfast-capable ready meal can fill breakfast
  const b = Planner.generate(profile({ mealTypes: ['breakfast'], days: 5, pantry: ['foul_can'] }));
  assert.equal(b.meals.filter(m => m.readyId === 'foul_can').length, 1);
});

test('ready meals follow allergies and diet', () => {
  const gf = Planner.generate(profile({ mealTypes: ['lunch', 'dinner'], pantry: ['frozen_pizza', 'mac_cheese', 'frozen_biryani'], preferences: { diet: 'anything', allergies: ['gluten'], dislikes: [] } }));
  deq(gf.meals.filter(m => m.readyId).map(m => m.readyId), ['frozen_biryani']);
  const veg = Planner.generate(profile({ mealTypes: ['dinner'], pantry: ['frozen_lasagna'], preferences: { diet: 'vegetarian', allergies: [], dislikes: [] } }));
  assert.equal(veg.meals.filter(m => m.readyId).length, 0);
});

test('a ready meal can be swapped out like any meal; it stays a recipe of the same type and the list is unchanged otherwise', () => {
  const p = profile({ mealTypes: ['lunch', 'dinner'], days: 5, pantry: ['frozen_pizza'] });
  const plan = Planner.generate(p);
  const i = plan.meals.findIndex(m => m.readyId);
  assert.ok(i >= 0);
  assert.equal(Planner.swap(plan, i, 'cheaper', p), null, 'nothing is cheaper than free');
  const next = Planner.swap(plan, i, 'new', p);
  assert.equal(next.meals[i].readyId, undefined);
  assert.equal(next.meals[i].mealType, plan.meals[i].mealType);
  assert.ok(RECIPES.find(r => r.id === next.meals[i].recipeId).mealTypes.includes(plan.meals[i].mealType));
  deq(p.pantry, ['frozen_pizza'], 'still at home');
  // removed from At home later: replaced at the next save
  const gone = Planner.dropMissingReady(plan, { ...p, pantry: [] });
  assert.equal(gone.meals.filter(m => m.readyId).length, 0);
  assert.equal(Planner.dropMissingReady(plan, p), plan, 'unchanged while still at home');
});

test('store change reprices recipes and keeps ready meals at 0', () => {
  const p = profile({ mealTypes: ['dinner'], days: 5, pantry: ['frozen_pizza'] });
  const plan = Planner.generate(p);
  const lulu = Planner.reprice(plan, { ...p, store: 'lulu' });
  assert.equal(lulu.store, 'lulu');
  assert.ok(lulu.meals.filter(m => m.readyId).every(m => m.cost === 0));
});

test('rough minimum cost grows with the number of meals (gentle onboarding warning)', () => {
  const one = Planner.roughMinCost(profile({ mealTypes: ['dinner'], days: 5 }));
  const all = Planner.roughMinCost(profile({ mealTypes: ['breakfast', 'lunch', 'dinner'], days: 7 }));
  assert.ok(one > 0 && all > one * 2, one + ' ' + all);
});
