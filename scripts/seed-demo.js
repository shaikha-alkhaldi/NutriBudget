'use strict';
/* Creates the demo account with history, and a second ready-to-use account (S).
   Each account is created only if its email is not in the database yet. Used by server.js on first start and by `npm run seed`.
   Points come from the real award rules (server/routes.js closeWeekCore), not hard-coded:
     first plan +20, oldest week over budget 0, then six on-budget weeks with no 10% saving:
     50 + 5 x (50 + 20 streak) = 400  ->  420 points, Level 2. */
const path = require('node:path');
const { open } = require('../server/db');
const { createApi } = require('../server/routes');
const A = require('../server/auth');
const { Planner } = require('../server/planner-vm');

const EMAIL = 'demo@nutribudget.app', PASSWORD = 'demo1234', NAME = 'Demo Family';
const BUDGET = 45;
/* oldest first: slightly over, then six on budget between 90% and 100% of 45.000 */
const SPENDS = [47.250, 44.100, 41.380, 43.920, 42.650, 44.760, 41.940];
const DAY = 86400000;

async function seedDemo(db, api) {
  const st = api.st;
  if (st.userByEmail.get(EMAIL)) return false;
  const { hash, salt } = await A.hashPassword(PASSWORD);
  const now = Date.now();
  const user = api.createUserCore(NAME, EMAIL, hash, salt, now - 60 * DAY);

  const profile = {
    name: NAME, onboarded: true, createdAt: now - 60 * DAY,
    budget: { amount: BUDGET, period: 'weekly', currency: 'BHD' },
    household: { adults: 2, kids: 1 },
    mealTypes: ['dinner'], days: 5,
    preferences: { diet: 'anything', allergies: ['nuts'], dislikes: [] },
    store: 'carrefour',
    pantry: ['rice', 'olive_oil', 'spices', 'onions']
  };
  st.profileUpdate.run(JSON.stringify(profile), now, user.id);

  const makePlan = (weekId, createdAt) => {
    let plan;
    for (let i = 0; i < 20; i++) { plan = Planner.generate(profile); if (plan.fitsBudget) break; }
    plan.weekId = weekId; plan.createdAt = createdAt;
    return plan;
  };
  const weekIdAgo = (k) => Planner.weekId(new Date(now - k * 7 * DAY));
  const save = (weekId, createdAt, checked) => {
    const plan = makePlan(weekId, createdAt);
    const list = Planner.groceryList(plan, profile);
    if (checked) list.items.forEach(i => { i.checked = true; });
    st.planPut.run(user.id, weekId, JSON.stringify(plan), createdAt);
    st.listPut.run(user.id, weekId, JSON.stringify(list), createdAt);
  };

  // history: 7 closed weeks, oldest = 7 weeks ago
  api.firstPlanCore(user.id, now - 7 * 7 * DAY - 2 * DAY);
  for (let i = 0; i < SPENDS.length; i++) {
    const ago = SPENDS.length - i;                  // 7 .. 1
    const weekId = weekIdAgo(ago);
    const end = now - (ago - 1) * 7 * DAY - 1 * DAY; // roughly the end of that week
    save(weekId, end - 6 * DAY, true);
    api.closeWeekCore(user.id, weekId, SPENDS[i], Planner.weeklyBudget(profile), end);
  }
  // current week: open plan and list, with a few items already ticked
  const cur = Planner.weekId(new Date(now));
  save(cur, now, false);
  const row = st.listGet.get(user.id, cur);
  const list = JSON.parse(row.data);
  list.items.filter(i => !i.inPantry).slice(0, 3).forEach(i => { i.checked = true; });
  st.listPut.run(user.id, cur, JSON.stringify(list), now);
  return true;
}

/* Second account: onboarded, plan and list for this week, first-plan bonus only, no history. */
const S_EMAIL = 's@gmail.com', S_PASSWORD = 's@gmail.com', S_NAME = 'S';
async function seedS(db, api) {
  const st = api.st;
  if (st.userByEmail.get(S_EMAIL)) return false;
  const { hash, salt } = await A.hashPassword(S_PASSWORD);
  const now = Date.now();
  const user = api.createUserCore(S_NAME, S_EMAIL, hash, salt, now);
  const profile = {
    name: S_NAME, onboarded: true, createdAt: now,
    budget: { amount: 45, period: 'weekly', currency: 'BHD' },
    household: { adults: 2, kids: 0 },
    mealTypes: ['dinner'], days: 5,
    preferences: { diet: 'anything', allergies: [], dislikes: [] },
    store: 'carrefour',
    pantry: []
  };
  st.profileUpdate.run(JSON.stringify(profile), now, user.id);
  const weekId = Planner.weekId(new Date(now));
  let plan;
  for (let i = 0; i < 20; i++) { plan = Planner.generate(profile); if (plan.fitsBudget) break; }
  plan.weekId = weekId; plan.createdAt = now;
  st.planPut.run(user.id, weekId, JSON.stringify(plan), now);
  st.listPut.run(user.id, weekId, JSON.stringify(Planner.groceryList(plan, profile)), now);
  api.firstPlanCore(user.id, now);   // +20, the only points
  return true;
}

/* Returns true when the demo account was created (false if it already existed). */
async function seed(db, api) {
  api = api || createApi(db, { log: () => {} });
  const made = await seedDemo(db, api);
  await seedS(db, api);
  return made;
}

module.exports = { seed, seedS, EMAIL, PASSWORD, S_EMAIL, S_PASSWORD };

if (require.main === module && !require('../server/runtime').ensureSqlite(__filename)) {
  const db = open(process.env.NB_DB || path.join(__dirname, '..', 'data', 'nutribudget.db'));
  const api = createApi(db, { log: () => {} });
  (async () => {
    const made = await seedDemo(db, api), madeS = await seedS(db, api);
    if (!made) console.log('Demo account already exists. Run `npm run reset` to rebuild it.');
    else {
      const p = db.prepare('SELECT points FROM profiles WHERE user_id = (SELECT id FROM users WHERE email = ?)').get(EMAIL).points;
      console.log(`Demo account created: ${EMAIL} / ${PASSWORD} (${p} points, level ${Planner.level(p)})`);
    }
    console.log(madeS ? `Second account created: ${S_EMAIL} / ${S_PASSWORD}` : `Second account already exists: ${S_EMAIL}`);
  })();
}
