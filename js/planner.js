/* =========================================================
   NutriBudget — planner logic (pure functions, no storage)
   Depends on data.js. Safe to keep as-is when moving to Firebase.
   ========================================================= */

const Planner = (() => {
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const r3 = n => Math.round(n * 1000) / 1000;
  const fmt = n => (Math.round(n * 1000) / 1000).toFixed(3) + ' BHD';

  /* ISO week id, e.g. 2026-W51 */
  function weekId(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
  }

  function servings(profile) {
    const h = profile.household || { adults: 2, kids: 0 };
    // a child counts as 0.6 of an adult portion
    return Math.max(1, Math.round((h.adults + h.kids * 0.6) * 10) / 10);
  }

  function weeklyBudget(profile) {
    const b = profile.budget || { amount: 45, period: 'weekly' };
    return b.period === 'monthly' ? r3(b.amount * 12 / 52) : r3(b.amount);
  }

  const MT_ORDER = ['breakfast', 'lunch', 'dinner'];
  const MT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
  const clampDays = d => Math.min(7, Math.max(1, Math.round(Number(d)) || 5));

  /* Profiles saved before meal types existed have `dinners` instead of mealTypes + days.
     Pure: returns a new object, never touches storage. Safe to call on any profile, any number of times. */
  function migrateProfile(p) {
    if (!p || typeof p !== 'object') return p;
    const out = { ...p };
    const types = Array.isArray(out.mealTypes) ? MT_ORDER.filter(t => out.mealTypes.includes(t)) : [];
    if (!Array.isArray(out.mealTypes)) out.mealTypes = ['dinner'];
    else out.mealTypes = types;
    if (!Number.isInteger(out.days) || out.days < 1 || out.days > 7) out.days = clampDays(out.dinners !== undefined ? out.dinners : out.days);
    delete out.dinners;
    return out;
  }
  function mealTypesOf(profile) {
    const t = profile && Array.isArray(profile.mealTypes) ? profile.mealTypes : ['dinner'];
    return MT_ORDER.filter(x => t.includes(x));
  }
  function daysOf(profile) {
    if (!profile) return 5;
    return clampDays(profile.days !== undefined ? profile.days : profile.dinners);
  }
  const typeLabel = t => MT_LABEL[t] || MT_LABEL.dinner;

  /* "Breakfast and dinner on 5 days = 10 meals" */
  function describeMeals(types, days) {
    types = MT_ORDER.filter(t => types.includes(t));
    const n = types.length * days;
    const names = types.map(t => MT_LABEL[t].toLowerCase());
    const words = names.length <= 1 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    const w = words.charAt(0).toUpperCase() + words.slice(1);
    return `${w} on ${days} ${days === 1 ? 'day' : 'days'} = ${n} ${n === 1 ? 'meal' : 'meals'}`;
  }
  function mealsCount(profile) { return mealTypesOf(profile).length * daysOf(profile); }

  /* Allergy, diet and dislike rules, shared by recipes and ready meals */
  function allowed(item, names, profile) {
    const p = profile.preferences || {};
    const allergies = p.allergies || [];
    const diet = p.diet || 'anything';
    const dislikes = (p.dislikes || []).map(s => s.toLowerCase().trim()).filter(Boolean);
    if ((item.allergens || []).some(a => allergies.includes(a))) return false;
    if (diet === 'vegetarian' && item.diet !== 'vegetarian') return false;
    if (diet === 'pescatarian' && item.diet === 'meat') return false;
    const text = names.toLowerCase();
    return !dislikes.some(d => text.includes(d));
  }

  /* type (optional): only recipes that can fill that meal type */
  function eligibleRecipes(profile, type) {
    return RECIPES.filter(r => (!type || r.mealTypes.includes(type)) &&
      allowed(r, r.name + ' ' + Object.keys(r.ing).map(k => INGREDIENTS[k].name).join(' '), profile));
  }

  /* Ready meals the user has at home and is allowed to eat, in the order they picked them */
  function readyAtHome(profile) {
    return (profile.pantry || []).filter(id => {
      const x = INGREDIENTS[id];
      return x && x.kind === 'ready_meal' && allowed(x, x.name, profile);
    });
  }

  /* '' when the profile can be planned, else a message that names the problem */
  function checkProfile(profile) {
    const types = mealTypesOf(profile);
    if (!types.length) return 'Pick at least one meal to plan.';
    for (const t of types) {
      if (eligibleRecipes(profile, t).length < 2) {
        const w = MT_LABEL[t].toLowerCase();
        return `These choices leave too few ${w} recipes. Try removing an allergy or a skipped item, or stop planning ${w}.`;
      }
    }
    return '';
  }

  /* Display info for any meal in a plan, recipe or ready meal */
  function mealInfo(m) {
    if (m.readyId) {
      const x = INGREDIENTS[m.readyId] || { name: 'Ready meal', emoji: '🍽️', minutes: 10, serves: 1 };
      return { id: m.readyId, name: x.name, emoji: x.emoji, minutes: x.minutes, kcal: null, health: 2, ready: true, serves: x.serves };
    }
    const r = RECIPES.find(x => x.id === m.recipeId);
    return r ? { ...r, ready: false } : { id: m.recipeId, name: 'Meal', emoji: '🍽️', minutes: 0, kcal: 0, health: 3, ready: false, ing: {} };
  }

  /* Plans saved before meal types existed: every meal was a dinner */
  function normalizePlan(plan) {
    if (!plan || !Array.isArray(plan.meals)) return plan;
    return { ...plan, meals: plan.meals.map(m => m.mealType ? m : { ...m, mealType: 'dinner' }) };
  }
  /* Lists saved before the new taxonomy: put every item in today's category */
  function normalizeList(list) {
    if (!list || !Array.isArray(list.items)) return list;
    const items = list.items.map(i => {
      const ing = INGREDIENTS[i.id];
      return ing && ing.category !== i.category ? { ...i, category: ing.category } : i;
    });
    items.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
    return { ...list, items };
  }

  /* Marginal cost per serving (fractional packs), pantry items are free */
  function recipeCost(recipe, profile, nServ) {
    const store = profile.store || 'carrefour';
    const pantry = profile.pantry || [];
    const n = nServ || servings(profile);
    let c = 0;
    for (const [id, qty] of Object.entries(recipe.ing)) {
      if (pantry.includes(id)) continue;
      const ing = INGREDIENTS[id];
      c += (qty * n / ing.pack) * priceOf(id, store);
    }
    return r3(c);
  }

  /* Grocery list: sums every meal's ingredients, rounds up to whole packs.
     Ready meals are not recipes: they add nothing to the list. */
  function groceryList(plan, profile, previous) {
    const store = profile.store || 'carrefour';
    const pantry = profile.pantry || [];
    const need = {};
    for (const m of plan.meals) {
      if (m.readyId) continue;
      const rec = RECIPES.find(r => r.id === m.recipeId);
      if (!rec) continue;
      for (const [id, qty] of Object.entries(rec.ing)) {
        need[id] = (need[id] || 0) + qty * m.servings;
      }
    }
    const checked = new Set((previous && previous.items || []).filter(i => i.checked).map(i => i.id));
    const items = [];
    let total = 0;
    for (const [id, qty] of Object.entries(need)) {
      const ing = INGREDIENTS[id];
      const inPantry = pantry.includes(id);
      const packs = Math.ceil(qty / ing.pack - 1e-9);
      const unitPrice = priceOf(id, store);
      const cost = inPantry ? 0 : r3(packs * unitPrice);
      total += cost;
      items.push({
        id, name: ing.name, category: ing.category, packs, inPantry,
        packLabel: packLabel(ing, packs), need: Math.round(qty), unit: ing.unit,
        cost, checked: checked.has(id)
      });
    }
    items.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
    return { weekId: plan.weekId, store, items, total: r3(total) };
  }

  function packLabel(ing, packs) {
    const size = ing.unit === 'g' ? (ing.pack >= 1000 ? ing.pack / 1000 + ' kg' : ing.pack + ' g')
      : ing.unit === 'ml' ? (ing.pack >= 1000 ? ing.pack / 1000 + ' L' : ing.pack + ' ml')
      : ing.pack + ' pc';
    return packs + ' × ' + size;
  }

  function summarize(plan, profile) {
    const list = groceryList(plan, profile);
    plan.total = list.total;
    plan.budget = weeklyBudget(profile);
    return plan;
  }

  function shuffle(a) {
    const arr = a.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /* Slots = selected meal types x days, in day order, breakfast, lunch, dinner inside a day */
  function slots(profile) {
    const types = mealTypesOf(profile), out = [];
    for (let d = 0; d < daysOf(profile); d++) for (const t of types) out.push({ day: DAYS[d], mealType: t });
    return out;
  }

  /* One recipe per slot. No repeats in the week where possible (a recipe that fits lunch and dinner
     counts once); breakfast may repeat at most twice; only a pool too small for that repeats more. */
  function pickRecipes(list, pools) {
    const count = {};
    const uses = r => count[r.id] || 0;
    return list.map(s => {
      const pool = shuffle(pools[s.mealType]);
      const cap = s.mealType === 'breakfast' ? 2 : 1;
      const r = pool.find(x => !uses(x)) || pool.filter(x => uses(x) < cap)[0] || pool.slice().sort((a, b) => uses(a) - uses(b))[0];
      count[r.id] = uses(r) + 1;
      return r;
    });
  }

  function readyEntry(slot, id, n) {
    const x = INGREDIENTS[id];
    return { day: slot.day, mealType: slot.mealType, readyId: id, servings: n, packs: Math.ceil(n / x.serves - 1e-9), cost: 0 };
  }
  /* Ready meals at home: each fills at most ONE suitable slot, at most 2 a week, on different days
     where possible, taking the slot that saves the most. They cost 0. */
  const READY_MAX = 2;
  function placeReady(meals, profile) {
    const ready = readyAtHome(profile);
    const days = new Set();
    let placed = 0;
    for (const id of ready) {
      if (placed >= READY_MAX) break;
      const x = INGREDIENTS[id];
      const idx = meals.map((m, i) => i)
        .filter(i => !meals[i].readyId && x.mealTypes.includes(meals[i].mealType))
        .sort((a, b) => (days.has(meals[a].day) - days.has(meals[b].day)) || meals[b].cost - meals[a].cost)[0];
      if (idx === undefined) continue;
      meals[idx] = readyEntry(meals[idx], id, meals[idx].servings);
      days.add(meals[idx].day);
      placed++;
    }
    return meals;
  }

  /* Tries many combinations, keeps the healthiest one that fits the budget.
     If nothing fits, returns the cheapest combination found. */
  function generate(profile) {
    profile = migrateProfile(profile);
    const n = servings(profile);
    const budget = weeklyBudget(profile);
    const pools = {};
    for (const t of MT_ORDER) pools[t] = eligibleRecipes(profile, t);
    const usable = slots(profile).filter(s => pools[s.mealType].length);
    const base = { weekId: weekId(), store: profile.store || 'carrefour', createdAt: Date.now(), meals: [] };
    if (!usable.length) { const empty = summarize(base, profile); empty.fitsBudget = true; return empty; }

    let best = null, cheapest = null;
    for (let t = 0; t < 80; t++) {
      const picks = pickRecipes(usable, pools);
      const meals = placeReady(usable.map((s, i) => ({ day: s.day, mealType: s.mealType, recipeId: picks[i].id, servings: n, cost: recipeCost(picks[i], profile, n) })), profile);
      const plan = summarize({ ...base, meals }, profile);
      const health = meals.reduce((s, m) => s + mealInfo(m).health, 0);
      if (!cheapest || plan.total < cheapest.total) cheapest = plan;
      if (plan.total <= budget && (!best || health > best._h || (health === best._h && plan.total < best.total))) {
        best = plan; best._h = health;
      }
    }
    const out = best || cheapest;
    delete out._h;
    out.fitsBudget = out.total <= budget;
    return out;
  }

  /* mode: cheaper | healthier | faster | new. Stays inside the meal's type. Returns new plan or null.
     Swapping out a ready meal is allowed like any meal; it stays in the user's At home list. */
  function swap(plan, index, mode, profile) {
    const cur = plan.meals[index];
    const type = cur.mealType || 'dinner';
    const info = mealInfo(cur);
    const used = new Set(plan.meals.map(m => m.recipeId).filter(Boolean));
    const n = cur.servings;
    let cands = eligibleRecipes(profile, type).filter(r => !used.has(r.id));
    const curCost = cur.readyId ? 0 : recipeCost(info, profile, n);
    if (mode === 'cheaper') cands = cands.filter(r => recipeCost(r, profile, n) < curCost - 0.05).sort((a, b) => recipeCost(a, profile, n) - recipeCost(b, profile, n));
    if (mode === 'healthier') cands = cands.filter(r => r.health > info.health).sort((a, b) => b.health - a.health);
    if (mode === 'faster') cands = cands.filter(r => r.minutes < info.minutes).sort((a, b) => a.minutes - b.minutes);
    if (mode === 'new') cands = shuffle(cands);
    if (!cands.length) return null;
    const pick = mode === 'new' ? cands[0] : cands[Math.floor(Math.random() * Math.min(2, cands.length))];
    const meals = plan.meals.map((m, i) => i === index ? { day: m.day, mealType: type, recipeId: pick.id, servings: n, cost: recipeCost(pick, profile, n) } : m);
    const next = summarize({ ...plan, meals }, profile);
    next.fitsBudget = next.total <= next.budget;
    return next;
  }

  /* Prices follow the store (and the pantry); ready meals stay at 0 */
  function reprice(plan, profile) {
    const meals = plan.meals.map(m => m.readyId ? { ...m, cost: 0 } : { ...m, cost: recipeCost(mealInfo(m), profile, m.servings) });
    const next = summarize({ ...plan, meals, store: profile.store || plan.store }, profile);
    next.fitsBudget = next.total <= next.budget;
    return next;
  }
  /* A ready meal the user no longer has at home is replaced by a recipe of the same type */
  function dropMissingReady(plan, profile) {
    const have = new Set(readyAtHome(profile));
    let out = plan;
    out.meals.forEach((m, i) => {
      if (m.readyId && !have.has(m.readyId)) out = swap(out, i, 'new', profile) || out;
    });
    return out;
  }

  /* Rough minimum weekly cost for the chosen meals: the cheapest recipes of each type, priced as a real
     grocery list (whole packs). Used for a gentle warning in onboarding, never to block. */
  function roughMinCost(profile) {
    profile = migrateProfile(profile);
    const n = servings(profile);
    const cheap = {};
    for (const t of MT_ORDER) cheap[t] = eligibleRecipes(profile, t).sort((x, y) => recipeCost(x, profile, n) - recipeCost(y, profile, n));
    const used = {};
    const meals = slots(profile).filter(s => cheap[s.mealType].length).map(s => {
      const cap = s.mealType === 'breakfast' ? 2 : 1;
      const list = cheap[s.mealType];
      const r = list.find(x => (used[x.id] || 0) < cap) || list[0];
      used[r.id] = (used[r.id] || 0) + 1;
      return { day: s.day, mealType: s.mealType, recipeId: r.id, servings: n, cost: 0 };
    });
    return groceryList({ meals }, profile).total;
  }

  /* At-home picker search: ids whose name (or category) contains the query, in taxonomy order */
  function searchFoods(q) {
    q = String(q || '').trim().toLowerCase();
    const ids = Object.keys(INGREDIENTS);
    const hit = id => !q || INGREDIENTS[id].name.toLowerCase().includes(q) || INGREDIENTS[id].category.toLowerCase().includes(q);
    return CATEGORIES.flatMap(c => ids.filter(id => INGREDIENTS[id].category === c && hit(id)));
  }

  function level(points) { return Math.floor(points / LEVEL_SIZE) + 1; }
  function levelProgress(points) { return (points % LEVEL_SIZE) / LEVEL_SIZE; }

  return {
    DAYS, DAY_NAMES: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], MEAL_TYPE_ORDER: MT_ORDER, READY_MAX,
    weekId, servings, weeklyBudget, eligibleRecipes, recipeCost, groceryList, generate, swap, level, levelProgress, fmt, r3,
    migrateProfile, mealTypesOf, daysOf, typeLabel, describeMeals, mealsCount, readyAtHome, checkProfile, mealInfo,
    normalizePlan, normalizeList, slots, reprice, dropMissingReady, roughMinCost, searchFoods
  };
})();
