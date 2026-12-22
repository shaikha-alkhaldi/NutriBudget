'use strict';
/* End-to-end test: drives the real pages in Chromium against a real server and a temporary SQLite file.
   Run with: npm run test:e2e   (needs the dev dependency: npm install, npx playwright install chromium) */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { open } = require('../server/db');
const { createServer } = require('../server');
const { seed } = require('../scripts/seed-demo');
const { Planner } = require('../server/planner-vm');

const { launch } = require('./browser');

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nb-e2e-')), 'test.db');
let server, db, port, base;
async function startServer() {
  db = open(dbFile);
  server = createServer(db, { log: () => {} });
  await new Promise(r => server.listen(port || 0, '127.0.0.1', r));
  port = server.address().port; base = 'http://localhost:' + port;
}
async function stopServer() { await new Promise(r => server.close(r)); db.close(); }

const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { failed++; results.push(['FAIL', name]); console.log('FAIL', name, '\n    ', (e && e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}

(async () => {
  db = open(dbFile);
  await seed(db); db.close();
  await startServer();
  const browser = await launch();

  /* every page opened through ctx() records console errors and non-local requests */
  const problems = [];
  let allowHttpErrors = false;
  async function ctx(viewport = { width: 1280, height: 800 }, extra = {}) {
    const c = await browser.newContext({ viewport, ...extra });
    c.on('page', p => {
      p.on('console', m => {
        if (m.type() !== 'error') return;
        if (allowHttpErrors && /Failed to load resource/.test(m.text())) return;
        problems.push('console error on ' + p.url() + ': ' + m.text());
      });
      p.on('pageerror', e => problems.push('page error on ' + p.url() + ': ' + e.message));
      p.on('request', r => {
        const u = new URL(r.url());
        if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
        if (u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') problems.push('external request: ' + r.url());
      });
    });
    return c;
  }
  const take = () => problems.splice(0).join('\n');
  const mustBeClean = () => { const p = take(); assert.equal(p, '', p); };

  async function signIn(page, email, password) {
    await page.goto(base + '/auth.html');
    await page.fill('#email', email); await page.fill('#password', password);
    await page.click('#submit');
  }
  async function finishOnboarding(page) {
    await page.waitForURL('**/onboarding.html');
    await page.waitForSelector('#next');
    for (let i = 0; i < 4; i++) await page.click('#next');
    assert.equal((await page.textContent('#next')).trim(), 'Build my plan');
    await page.click('#next');
    await page.waitForURL('**/app.html');
    await page.waitForSelector('.meal-card');
  }
  const pts = async (page) => parseInt(await page.textContent('#kPoints'), 10);

  /* ---------- 1 and 2: demo login ---------- */
  const demo = await ctx(); const dp = await demo.newPage();
  await step('2. demo login shows plan, list, 420 points, Level 2, seven history weeks', async () => {
    await signIn(dp, 'demo@nutribudget.app', 'demo1234');
    await dp.waitForURL('**/app.html'); await dp.waitForSelector('.meal-card');
    assert.equal(await dp.locator('.meal-card').count(), 5);
    assert.deepEqual(await dp.$$eval('.meal-card .day', d => d.map(x => x.textContent)), ['Dinner', 'Dinner', 'Dinner', 'Dinner', 'Dinner'], 'demo stays dinner-only');
    assert.equal((await dp.textContent('#kPoints')).trim(), '420 pts');
    await dp.click('#tabs [data-view=rewards]');
    assert.match(await dp.textContent('#rLevel'), /Level 2/);
    assert.match(await dp.textContent('#rPoints'), /420 points/);
    assert.equal(await dp.locator('#log .log-item').count(), 12);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM weeks').get().n, 7);
    await dp.click('#tabs [data-view=list]');
    assert.ok(await dp.locator('.list-item').count() > 5);
    assert.equal(await dp.locator('.list-item input:checked').count(), 3);
    assert.equal(await dp.locator('#demoBanner:visible').count(), 0, 'demo banner must be hidden');
    mustBeClean();
  });
  await demo.close();

  /* ---------- 3, 4, 5: sign up, onboarding, sign out, sign in, restart ---------- */
  const email = `qa${Date.now()}@example.com`;
  const user = await ctx(); const up = await user.newPage();
  let checkedLabel, planTitles;
  await step('3. sign up, finish onboarding, land on app with a plan and a list', async () => {
    await up.goto(base + '/auth.html?mode=signup');
    assert.equal(await up.locator('#google:visible').count(), 0, 'google button hidden');
    assert.equal(await up.locator('.divider:visible').count(), 0, 'or divider hidden');
    await up.fill('#name', 'Layla Test'); await up.fill('#email', email); await up.fill('#password', 'secret1');
    await up.click('#submit');
    await finishOnboarding(up);
    assert.ok(await up.locator('.meal-card').count() >= 3);
    await up.click('#tabs [data-view=list]');
    assert.ok(await up.locator('.list-item').count() > 3);
    assert.equal(await pts(up), 20, 'first plan bonus');
    mustBeClean();
  });
  await step('4. sign out and in again, then restart the server: plan, list checks and points persist', async () => {
    await up.click('#tabs [data-view=list]');
    await up.locator('.list-item input').nth(1).check();
    await up.locator('.list-item input').nth(2).check();
    await up.waitForFunction(() => document.querySelectorAll('.list-item input:checked').length === 2);
    planTitles = await up.locator('.meal-card .title').allTextContents();
    await up.click('#avatar'); await up.click('#signOut');
    await up.waitForURL('**/index.html');
    await signIn(up, email, 'secret1');
    await up.waitForURL('**/app.html'); await up.waitForSelector('.meal-card');
    assert.deepEqual(await up.locator('.meal-card .title').allTextContents(), planTitles);
    assert.equal(await pts(up), 20);
    await up.click('#tabs [data-view=list]');
    assert.equal(await up.locator('.list-item input:checked').count(), 2);
    await stopServer(); await startServer();
    await up.reload(); await up.waitForSelector('.meal-card', { state: 'attached' });
    assert.deepEqual(await up.locator('.meal-card .title').allTextContents(), planTitles);
    assert.equal(await pts(up), 20);
    await up.click('#tabs [data-view=list]');
    assert.equal(await up.locator('.list-item input:checked').count(), 2);
    mustBeClean();
  });

  await step('5. wrong password and duplicate email show clear messages', async () => {
    allowHttpErrors = true;
    const c = await ctx(); const p = await c.newPage();
    await signIn(p, email, 'not-the-password');
    await p.waitForFunction(() => document.getElementById('err').textContent.length > 0);
    assert.equal(await p.textContent('#err'), 'Email or password is incorrect.');
    await p.goto(base + '/auth.html?mode=signup');
    await p.fill('#name', 'Dup'); await p.fill('#email', email); await p.fill('#password', 'secret1');
    await p.click('#submit');
    await p.waitForFunction(() => document.getElementById('err').textContent.length > 0);
    assert.match(await p.textContent('#err'), /already exists/);
    await p.goto(base + '/auth.html?mode=signup');
    await p.fill('#name', 'Short'); await p.fill('#email', 'short@example.com'); await p.fill('#password', '123');
    await p.click('#submit');
    await p.waitForFunction(() => document.getElementById('err').textContent.length > 0);
    assert.match(await p.textContent('#err'), /at least 6/);
    await c.close(); allowHttpErrors = false;
    mustBeClean();
  });

  await step('forgot password shows the same message and logs a link, no email sent', async () => {
    const c = await ctx(); const p = await c.newPage();
    await p.goto(base + '/auth.html');
    await p.fill('#email', 'nobody@example.com'); await p.click('#forgot');
    await p.waitForSelector('.toast.show');
    assert.match(await p.textContent('.toast'), /If that email has an account/);
    await c.close(); mustBeClean();
  });

  /* ---------- 6: swaps ---------- */
  await step('6. every swap mode works; when nothing qualifies a toast appears and nothing breaks', async () => {
    await up.click('#tabs [data-view=plan]');
    const modes = { cheaper: /No cheaper/, healthier: /No healthier/, faster: /No faster/, new: /No other/ };
    for (const mode of Object.keys(modes)) {
      let sawToast = false, changed = false;
      for (let i = 0; i < (mode === 'new' ? 3 : 40) && !sawToast; i++) {
        await up.waitForTimeout(150);
        const before = (await up.locator('.meal-card .title').allTextContents()).join('|');
        const idx = i % (await up.locator('.meal-card').count());
        if (!(await up.locator(`#swap-${idx}.open`).count())) await up.locator(`[data-swap="${idx}"]`).click();
        await up.waitForSelector(`#swap-${idx}.open`);
        await up.locator(`#swap-${idx} [data-mode="${mode}"]`).click();
        await up.waitForSelector('.toast.show');
        const t = await up.textContent('.toast');
        await up.waitForTimeout(80);
        if (modes[mode].test(t)) sawToast = true;
        else { assert.match(t, /Meal updated/); if ((await up.locator('.meal-card .title').allTextContents()).join('|') !== before) changed = true; }
        await up.evaluate(() => document.querySelector('.toast').classList.remove('show'));
        assert.equal(await up.locator('.meal-card').count(), planTitles.length);
      }
      assert.ok(changed || sawToast, mode + ' either swapped or said nothing fits');
      assert.ok(sawToast || mode === 'new', mode + ' eventually runs out');
    }
    // plan stays unique and the budget card matches the list total
    const titles = await up.locator('.meal-card .title').allTextContents();
    assert.equal(new Set(titles).size, titles.length, 'no repeated recipe');
    const planned = (await up.textContent('#bPlanned')).trim();
    await up.click('#tabs [data-view=list]');
    assert.equal((await up.textContent('#lTotal')).trim(), planned);
    // saved on the server
    const saved = await up.evaluate(async () => { const wk = Planner.weekId(); return (await DB.plans.get('x', wk)).meals.length; });
    assert.equal(saved, titles.length);
    mustBeClean();
  });

  /* ---------- 7: store change ---------- */
  await step('7. changing store on the list tab updates prices and the budget card', async () => {
    await up.click('#tabs [data-view=list]');
    await up.selectOption('#listStore', 'carrefour');
    await up.waitForTimeout(300);
    const t1 = (await up.textContent('#lTotal')).trim();
    await up.selectOption('#listStore', 'alosra');
    await up.waitForFunction(t => document.getElementById('lTotal').textContent.trim() !== t, t1);
    const t2 = (await up.textContent('#lTotal')).trim();
    assert.notEqual(t1, t2);
    await up.click('#tabs [data-view=plan]');
    assert.equal((await up.textContent('#bPlanned')).trim(), t2);
    assert.equal((await up.textContent('#kStore')).trim(), 'Al Osra');
    await up.reload(); await up.waitForSelector('.meal-card', { state: 'attached' });
    assert.equal((await up.textContent('#kStore')).trim(), 'Al Osra');
    assert.equal((await up.textContent('#bPlanned')).trim(), t2);
    mustBeClean();
  });

  /* ---------- 8: close week ---------- */
  await step('8. close week: points once, second attempt rejected, console tampering has no effect', async () => {
    allowHttpErrors = true; // the rejected attempts below are expected 409s
    const before = await pts(up);
    await up.click('#closeWeek');
    await up.fill('#spent', '10');
    await up.click('#mYes');
    await up.waitForSelector('.toast.show');
    assert.match(await up.textContent('.toast'), /\+75 points/);
    assert.equal(await pts(up), before + 75);
    assert.match(await up.textContent('#closeCard'), /Week closed/);
    // second attempt straight at the API
    const second = await up.evaluate(async () => { try { await DB.rewards.closeWeek('x', Planner.weekId(), 1, 1000); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(second, /already closed/);
    // fake points and a fake budget from the console
    const hack = await up.evaluate(async () => {
      const r1 = await fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: 999999 }) });
      const p = await r1.json();
      const r2 = await fetch('/api/rewards/close-week', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ weekId: Planner.weekId(), actualSpend: 0, budget: 100000, points: 5000 }) });
      return { status1: r1.status, points: p.points, status2: r2.status };
    });
    assert.equal(hack.points, before + 75); assert.equal(hack.status2, 409);
    await up.reload(); await up.waitForSelector('.meal-card', { state: 'attached' });
    assert.equal(await pts(up), before + 75);
    const row = db.prepare('SELECT points FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.email = ?').get(email);
    assert.equal(row.points, before + 75);
    // a fake budget on a fresh week close is ignored: budget stored comes from the profile
    const w = db.prepare('SELECT budget FROM weeks w JOIN users u ON u.id = w.user_id WHERE u.email = ?').get(email);
    assert.equal(w.budget, 45);
    await up.click('#tabs [data-view=rewards]');
    assert.ok(await up.locator('#log .log-item').count() >= 3);
    allowHttpErrors = false; mustBeClean();
  });

  /* ---------- settings ---------- */
  await step('settings: save, rebuild, and refuse choices that leave fewer than 2 recipes for a meal type', async () => {
    await up.click('#tabs [data-view=settings]');
    await up.fill('#sAmount', '80');
    await up.click('#sSave');
    await up.waitForSelector('.toast.show');
    assert.match(await up.textContent('.toast'), /Settings saved/);
    await up.reload(); await up.waitForSelector('.meal-card', { state: 'attached' });
    assert.match(await up.textContent('#bAmount'), /80\.000 BHD/);
    await up.click('#tabs [data-view=settings]');
    await up.fill('#sDislikes', 'chicken, beef, shrimp, salmon, fish, egg, rice, pasta, lentil, tomato, potato, bean, chickpea, pita, onion, noodle, cheese');
    await up.click('#sSave');
    await up.waitForFunction(() => document.getElementById('sErr').textContent.length > 0);
    assert.match(await up.textContent('#sErr'), /too few \w+ recipes/);
    mustBeClean();
  });

  /* ---------- Stakeholder feedback: at-home picker and meal types (desktop) ---------- */
  const TAX = ['Vegetables', 'Fruits', 'Protein', 'Dairy & Eggs', 'Bread & Bakery', 'Pantry', 'Frozen', 'Ready meals'];
  const fEmail = `fb${Date.now()}@example.com`;
  const fc = await ctx(); const fp = await fc.newPage();
  const sProfile = page => page.evaluate(() => DB.profile.get(null));
  const sPlan = page => page.evaluate(() => DB.plans.get(null, Planner.weekId()));
  const sList = page => page.evaluate(() => DB.lists.get(null, Planner.weekId()));
  const heads = (page, sel) => page.$$eval(sel, hs => hs.map(h => h.firstChild.textContent.trim()));
  const pressedIds = (page, sel) => page.$$eval(sel + ' .chip[aria-pressed=true]', cs => cs.map(c => c.dataset.v).sort());
  const PICK = ['milk', 'mango', 'tortillas', 'smoked_salmon', 'frozen_pizza', 'mac_cheese', 'frozen_lasagna', 'rice'];
  async function toastText(page) {
    await page.waitForSelector('.toast.show');
    const t = (await page.textContent('.toast')).trim();
    await page.evaluate(() => document.querySelector('.toast').classList.remove('show'));
    return t;
  }

  await step('F1. onboarding step 2: zero meal types refused with a clear error; live meals line; gentle budget warning', async () => {
    await fp.goto(base + '/auth.html?mode=signup');
    await fp.fill('#name', 'Feedback Family'); await fp.fill('#email', fEmail); await fp.fill('#password', 'secret1');
    await fp.click('#submit'); await fp.waitForURL('**/onboarding.html'); await fp.waitForSelector('#next');
    await fp.fill('#amount', '6');   // a low budget, so the warning shows
    await fp.click('#next');
    assert.equal(await fp.getAttribute('#mealTypes [data-v=dinner]', 'aria-pressed'), 'true', 'dinner by default');
    assert.equal((await fp.textContent('#mtTotal')).trim(), 'Dinner on 5 days = 5 meals');
    await fp.click('#mealTypes [data-v=dinner]');
    assert.equal((await fp.textContent('#mtErr')).trim(), 'Pick at least one meal to plan.');
    await fp.click('#next');
    assert.match(await fp.textContent('#stepLabel'), /Step 2 of 5/, 'cannot continue with zero meal types');
    await fp.click('#mealTypes [data-v=breakfast]'); await fp.click('#mealTypes [data-v=dinner]');
    assert.equal((await fp.textContent('#mtErr')).trim(), '');
    await fp.click('.stepper[data-key=days] [data-d="-1"]');
    assert.equal((await fp.textContent('#mtTotal')).trim(), 'Breakfast and dinner on 4 days = 8 meals');
    assert.match(await fp.textContent('#mtWarn'), /Heads up:.*your budget is 6\.000 BHD/);
    await fp.click('#next');
    assert.match(await fp.textContent('#stepLabel'), /Step 3 of 5/, 'the warning does not block');
    mustBeClean();
  });

  await step('F2. at-home picker: taxonomy headings, stakeholder foods, search across categories, multi-select, Selected (N) and Clear', async () => {
    await fp.click('#next'); await fp.click('#next');
    assert.match(await fp.textContent('#stepLabel'), /Step 5 of 5/);
    assert.deepEqual(await heads(fp, '#pantry .ah-cat h4'), TAX);
    for (const n of ['Milk', 'Plain yogurt', 'Cream cheese', 'Labneh', 'Cheddar', 'Butter', 'Tortillas', 'Sourdough bread', 'Toast bread', 'Arabic bread',
      'Strawberries', 'Mango', 'Bananas', 'Apples', 'Dates', 'Oranges', 'Smoked salmon', 'Frozen chicken strips', 'Chicken nuggets', 'Canned tuna',
      'Frozen pizza', 'Boxed mac and cheese', 'Instant noodles', 'Frozen lasagna']) {
      assert.equal(await fp.locator('#pantry .chip').filter({ hasText: new RegExp('^' + n + '$') }).count(), 1, n);
    }
    // search filters across all categories as you type
    await fp.fill('#pantrySearch', 'mango');
    assert.deepEqual(await fp.$$eval('#pantry .chip', cs => cs.map(c => c.textContent)), ['Mango']);
    assert.deepEqual(await heads(fp, '#pantry .ah-cat h4'), ['Fruits']);
    await fp.fill('#pantrySearch', 'chicken');
    const ch = await heads(fp, '#pantry .ah-cat h4');
    assert.ok(ch.includes('Protein') && ch.includes('Ready meals'), ch.join());
    assert.ok((await fp.$$eval('#pantry .chip', cs => cs.map(c => c.textContent))).every(t => /chicken/i.test(t)));
    await fp.fill('#pantrySearch', 'qqq');
    assert.match(await fp.textContent('#pantry .ah-none'), /No foods match "qqq"/);
    // multi-select across categories, also while a search is active
    await fp.fill('#pantrySearch', 'milk'); await fp.click('#pantry .chip[data-v=milk]');
    await fp.fill('#pantrySearch', '');
    for (const id of PICK.filter(x => x !== 'milk')) await fp.click(`#pantry .chip[data-v=${id}]`);
    assert.equal((await fp.textContent('#pantry .ah-sel b')).trim(), 'Selected (8)');
    assert.deepEqual(await pressedIds(fp, '#pantry'), PICK.slice().sort());
    await fp.click('#pantry .ah-clear');
    assert.equal((await fp.textContent('#pantry .ah-sel b')).trim(), 'Selected (0)');
    assert.deepEqual(await pressedIds(fp, '#pantry'), []);
    for (const id of PICK) await fp.click(`#pantry .chip[data-v=${id}]`);
    await fp.click('#next');
    await fp.waitForURL('**/app.html'); await fp.waitForSelector('.meal-card');
    assert.deepEqual((await sProfile(fp)).pantry.slice().sort(), PICK.slice().sort());
    mustBeClean();
  });

  await step('F3. week view: grouped by day, breakfast before dinner, meal-type labels, ready meals at 0 BHD (max 2), budget card counts meals', async () => {
    const plan = await sPlan(fp);
    assert.equal(plan.meals.length, 8);
    assert.deepEqual(await fp.$$eval('.wk-day-h h4', h => h.map(x => x.textContent)), ['Monday', 'Tuesday', 'Wednesday', 'Thursday']);
    const perDay = await fp.$$eval('.wk-day', ds => ds.map(d => [...d.querySelectorAll('.meal-card .day')].map(x => x.textContent)));
    assert.deepEqual(perDay, [['Breakfast', 'Dinner'], ['Breakfast', 'Dinner'], ['Breakfast', 'Dinner'], ['Breakfast', 'Dinner']]);
    assert.equal((await fp.textContent('#bMeals')).trim(), '8');
    assert.equal((await fp.textContent('#mealCount')).trim(), '8 meals planned');
    assert.equal((await fp.textContent('#kMeals')).trim(), 'Breakfast and dinner on 4 days');
    const ready = plan.meals.filter(m => m.readyId);
    assert.equal(ready.length, 2, 'three ready meals at home, two placed');
    assert.equal(new Set(ready.map(m => m.readyId)).size, 2);
    assert.ok(ready.every(m => m.cost === 0 && m.mealType === 'dinner' && m.packs >= 1));
    const cards = await fp.$$eval('.meal-card', cs => cs.filter(c => c.querySelector('.tag.ready')).map(c => [c.querySelector('.tag.ready').textContent, c.querySelector('.cost').textContent]));
    assert.deepEqual(cards, [['Ready meal · At home', '0.000 BHD'], ['Ready meal · At home', '0.000 BHD']]);
    // the ready meal opens its own sheet
    const ri = plan.meals.findIndex(m => m.readyId);
    await fp.click(`[data-open="${ri}"]`); await fp.waitForSelector('.modal-bg.open');
    assert.match(await fp.textContent('#modalBody'), /Ready meal from your kitchen/);
    await fp.keyboard.press('Escape');
    mustBeClean();
  });

  await step('F4. grocery list: groups follow the taxonomy, AT HOME tags only on at-home items, ready meals never bought, list matches the plan', async () => {
    await fp.click('#tabs [data-view=list]');
    const hs = await fp.$$eval('#groups .group h4', h => h.map(x => x.textContent));
    assert.deepEqual(hs, TAX.filter(c => hs.includes(c)), 'taxonomy order, empty groups hidden');
    assert.ok(!hs.includes('Ready meals'));
    const prof = await sProfile(fp);
    const rows = await fp.$$eval('.list-item', ls => ls.map(l => ({ id: l.querySelector('input').dataset.id, home: !!l.querySelector('.tag'), price: l.querySelector('.p').textContent })));
    for (const r of rows) {
      assert.equal(r.home, prof.pantry.includes(r.id), r.id + ' AT HOME tag');
      if (r.home) assert.equal(r.price, '0.000');
    }
    const kinds = await fp.evaluate(ids => ids.map(id => INGREDIENTS[id].kind), rows.map(r => r.id));
    assert.ok(kinds.every(k => k === 'ingredient'), 'no ready meal is ever bought');
    const expected = await fp.evaluate(() => Planner.groceryList(NBApp.plan, NBApp.profile).items.map(i => i.id).sort());
    assert.deepEqual(rows.map(r => r.id).sort(), expected);
    const lt = (await fp.textContent('#lTotal')).trim();
    await fp.click('#tabs [data-view=plan]');
    assert.equal((await fp.textContent('#bPlanned')).trim(), lt);
    mustBeClean();
  });

  await step('F5. at-home selection and meal types are saved and still there after sign out and sign in', async () => {
    await fp.click('#avatar'); await fp.click('#signOut');
    await fp.waitForURL(/index\.html|\/$/);
    await signIn(fp, fEmail, 'secret1'); await fp.waitForURL('**/app.html'); await fp.waitForSelector('.meal-card');
    await fp.click('#tabs [data-view=settings]');
    assert.deepEqual(await pressedIds(fp, '#sPantry'), PICK.slice().sort());
    assert.equal((await fp.textContent('#sPantry .ah-sel b')).trim(), 'Selected (8)');
    assert.deepEqual((await sProfile(fp)).pantry.slice().sort(), PICK.slice().sort());
    assert.deepEqual(await fp.$$eval('#sMealTypes .option[aria-pressed=true]', o => o.map(x => x.dataset.v)), ['breakfast', 'dinner']);
    assert.equal((await fp.textContent('#view-settings .stepper[data-key=days] output')).trim(), '4');
    assert.equal((await fp.textContent('#sMtTotal')).trim(), 'Breakfast and dinner on 4 days = 8 meals');
    // the settings picker searches too
    await fp.fill('#sPantrySearch', 'strawb');
    assert.deepEqual(await fp.$$eval('#sPantry .chip', cs => cs.map(c => c.textContent)), ['Strawberries']);
    await fp.fill('#sPantrySearch', '');
    assert.equal((await sPlan(fp)).meals.length, 8, 'plan kept');
    mustBeClean();
  });

  async function setMeals(page, types, days) {
    for (const t of ['breakfast', 'lunch', 'dinner']) {
      const on = (await page.getAttribute(`#sMealTypes [data-v=${t}]`, 'aria-pressed')) === 'true';
      if (on !== types.includes(t)) await page.click(`#sMealTypes [data-v=${t}]`);
    }
    for (let k = 0; k < 8; k++) {
      const cur = +(await page.textContent('#view-settings .stepper[data-key=days] output'));
      if (cur === days) break;
      await page.click(`#view-settings .stepper[data-key=days] [data-d="${cur < days ? 1 : -1}"]`);
    }
  }

  await step('F6. settings: zero meal types refused; too few recipes names the meal type', async () => {
    await fp.click('#tabs [data-view=settings]');
    await setMeals(fp, [], 4);
    assert.equal((await fp.textContent('#sErr')).trim(), 'Pick at least one meal to plan.');
    assert.equal((await fp.textContent('#sMtTotal')).trim(), 'No meals selected yet');
    await fp.click('#sSave'); await fp.waitForTimeout(200);
    assert.equal((await fp.textContent('#sErr')).trim(), 'Pick at least one meal to plan.');
    assert.deepEqual((await sProfile(fp)).mealTypes, ['breakfast', 'dinner'], 'nothing saved');
    await fp.reload(); await fp.waitForSelector('.meal-card', { state: 'attached' });
    await fp.click('#tabs [data-view=settings]');
    await setMeals(fp, ['breakfast'], 4);
    await fp.click('#sDiet [data-v=vegetarian]');
    await fp.click('#sAllergies [data-v=gluten]'); await fp.click('#sAllergies [data-v=eggs]');
    await fp.click('#sSave');
    await fp.waitForFunction(() => document.getElementById('sErr').textContent.length > 0);
    assert.match(await fp.textContent('#sErr'), /too few breakfast recipes/);
    assert.deepEqual((await sProfile(fp)).mealTypes, ['breakfast', 'dinner'], 'nothing saved');
    await fp.reload(); await fp.waitForSelector('.meal-card', { state: 'attached' });
    mustBeClean();
  });

  await step('F7. all 7 meal-type combinations rebuild the right number of meals, only of those types; the list matches each plan', async () => {
    const combos = [['breakfast'], ['lunch'], ['dinner'], ['breakfast', 'lunch'], ['breakfast', 'dinner'], ['lunch', 'dinner'], ['breakfast', 'lunch', 'dinner']];
    const LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
    for (const types of combos) {
      await fp.click('#tabs [data-view=settings]');
      await setMeals(fp, types, 3);
      await fp.click('#sSaveRegen');
      assert.match(await toastText(fp), /rebuilt/);
      const plan = await sPlan(fp), list = await sList(fp);
      assert.equal(plan.meals.length, types.length * 3, types.join('+'));
      assert.ok(plan.meals.every(m => types.includes(m.mealType)), 'only selected types');
      assert.equal(await fp.locator('.meal-card').count(), types.length * 3);
      const labels = await fp.$$eval('.wk-day', ds => ds.map(d => [...d.querySelectorAll('.meal-card .day')].map(x => x.textContent)));
      assert.deepEqual(labels, [0, 1, 2].map(() => types.map(t => LABEL[t])), 'each day in breakfast, lunch, dinner order');
      const ready = plan.meals.filter(m => m.readyId);
      assert.ok(ready.length <= 2);
      if (types.length === 1 && types[0] === 'breakfast') assert.equal(ready.length, 0, 'none of these ready meals is a breakfast');
      const exp = await fp.evaluate(() => { const l = Planner.groceryList(NBApp.plan, NBApp.profile); return { ids: l.items.map(i => i.id).sort(), total: l.total }; });
      assert.deepEqual(list.items.map(i => i.id).sort(), exp.ids);
      assert.equal(list.total, exp.total);
      assert.equal((await fp.textContent('#bMeals')).trim(), String(types.length * 3));
    }
    mustBeClean();
  });

  await step('F8. swaps stay in their meal type; a swapped-out ready meal stays in At home', async () => {
    const plan = await sPlan(fp);   // breakfast, lunch and dinner on 3 days
    for (let i = 0; i < plan.meals.length; i++) {
      await fp.click(`[data-swap="${i}"]`); await fp.waitForSelector(`#swap-${i}.open`);
      await fp.click(`#swap-${i} [data-mode="new"]`);
      assert.match(await toastText(fp), /Meal updated|No other/);
    }
    const after = await sPlan(fp);
    for (let i = 0; i < plan.meals.length; i++) {
      assert.equal(after.meals[i].mealType, plan.meals[i].mealType, 'same type at ' + i);
      if (after.meals[i].recipeId) assert.ok(await fp.evaluate(([id, t]) => RECIPES.find(r => r.id === id).mealTypes.includes(t), [after.meals[i].recipeId, after.meals[i].mealType]));
    }
    assert.equal(after.meals.filter(m => m.readyId).length, 0, 'ready meals were swapped out like any meal');
    const prof = await sProfile(fp);
    for (const id of ['frozen_pizza', 'mac_cheese', 'frozen_lasagna']) assert.ok(prof.pantry.includes(id), id + ' still at home');
    await fp.click('#tabs [data-view=settings]');
    assert.deepEqual(await pressedIds(fp, '#sPantry'), PICK.slice().sort());
    await fc.close();
    mustBeClean();
  });

  await step('F9. an old account (dinners field, old plan and list) still loads: dinner plan, new list groups, ticks kept, Settings shows Dinner', async () => {
    const c = await ctx(); const p = await c.newPage();
    const oEmail = `old${Date.now()}@example.com`;
    await p.goto(base + '/auth.html?mode=signup');
    await p.fill('#name', 'Old Account'); await p.fill('#email', oEmail); await p.fill('#password', 'secret1');
    await p.click('#submit'); await finishOnboarding(p);
    const uid = db.prepare('SELECT id FROM users WHERE email = ?').get(oEmail).id;
    const week = Planner.weekId();
    // rewrite the rows exactly as the previous version stored them
    const prof = JSON.parse(db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(uid).data);
    delete prof.mealTypes; delete prof.days; prof.dinners = 3; prof.pantry = ['rice', 'onions', 'tomato_can'];
    db.prepare('UPDATE profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(prof), uid);
    const oldPlan = { weekId: week, store: 'carrefour', createdAt: Date.now(), meals: ['lemon_chicken', 'dal_rice', 'shakshuka'].map((id, i) => ({ day: Planner.DAYS[i], recipeId: id, servings: 2, cost: 1 })) };
    oldPlan.meals = JSON.parse(JSON.stringify(oldPlan.meals));
    const OLD = { Vegetables: 'Produce', Fruits: 'Produce', Protein: 'Meat & Fish', 'Bread & Bakery': 'Bakery' };
    const list = JSON.parse(JSON.stringify(Planner.groceryList(Planner.normalizePlan(oldPlan), { ...prof, mealTypes: ['dinner'], days: 3 })));
    list.items.forEach(i => { i.category = OLD[i.category] || i.category; });
    const tick = list.items.find(i => i.category === 'Produce' && !i.inPantry); tick.checked = true;
    db.prepare('UPDATE plans SET data = ? WHERE user_id = ? AND week_id = ?').run(JSON.stringify(oldPlan), uid, week);
    db.prepare('UPDATE lists SET data = ? WHERE user_id = ? AND week_id = ?').run(JSON.stringify(list), uid, week);
    await p.reload(); await p.waitForSelector('.meal-card', { state: 'attached' });
    assert.deepEqual(await p.$$eval('.meal-card .day', d => d.map(x => x.textContent)), ['Dinner', 'Dinner', 'Dinner']);
    assert.deepEqual(await p.$$eval('.meal-card .title', d => d.map(x => x.textContent)), ['Lemon herb chicken', 'Red lentil dal & rice', 'Shakshuka']);
    await p.click('#tabs [data-view=list]');
    const hs = await p.$$eval('#groups .group h4', h => h.map(x => x.textContent));
    assert.ok(hs.every(h => TAX.includes(h)), hs.join());
    assert.equal(await p.locator('.list-item').count(), list.items.length, 'no item lost');
    assert.equal(await p.locator(`.list-item input[data-id="${tick.id}"]:checked`).count(), 1, 'tick kept');
    await p.click('#tabs [data-view=settings]');
    assert.deepEqual(await p.$$eval('#sMealTypes .option[aria-pressed=true]', o => o.map(x => x.dataset.v)), ['dinner']);
    assert.equal((await p.textContent('#view-settings .stepper[data-key=days] output')).trim(), '3');
    assert.deepEqual(await pressedIds(p, '#sPantry'), ['onions', 'rice', 'tomato_can'], 'old pantry still selected');
    await c.close();
    mustBeClean();
  });

  /* ---------- 9: isolation through the real UI session ---------- */
  await step('9. a second signed-in user cannot read or change the first user\'s data', async () => {
    const c = await ctx(); const p = await c.newPage();
    await p.goto(base + '/auth.html?mode=signup');
    await p.fill('#name', 'Other'); await p.fill('#email', `other${Date.now()}@example.com`); await p.fill('#password', 'secret1');
    await p.click('#submit');
    await finishOnboarding(p);
    const wkId = await p.evaluate(() => Planner.weekId());
    const mine = await p.evaluate(async () => (await DB.plans.history()).length);
    assert.equal(mine, 1);
    const demoRow = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@nutribudget.app');
    const r = await p.evaluate(async (uid) => {
      const out = {};
      out.profile = (await (await fetch('/api/profile?uid=' + uid)).json()).uid;
      out.points = (await DB.rewards.log(uid)).length;
      out.plans = (await DB.plans.history(uid)).length;
      return out;
    }, demoRow.id);
    assert.notEqual(r.profile, demoRow.id); assert.ok(r.points <= 1); assert.equal(r.plans, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM weeks WHERE user_id = ?').get(demoRow.id).n, 7, 'demo data untouched');
    await c.close(); mustBeClean();
  });

  /* ---------- 10: delete account ---------- */
  await step('10. delete account removes the user and every related row', async () => {
    const id = db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;
    await up.click('#tabs [data-view=settings]');
    await up.click('#delAcc'); await up.click('#mYes');
    await up.waitForURL('**/index.html');
    for (const t of ['users', 'profiles', 'plans', 'lists', 'weeks', 'points_log', 'sessions']) {
      const col = t === 'users' ? 'id' : 'user_id';
      assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${col} = ?`).get(id).n, 0, t);
    }
    await signIn(up, email, 'secret1');
    allowHttpErrors = true;
    await up.waitForFunction(() => document.getElementById('err').textContent.length > 0);
    assert.equal(await up.textContent('#err'), 'Email or password is incorrect.');
    allowHttpErrors = false; take();
  });
  await user.close();

  /* ---------- 11: private paths ---------- */
  await step('11. server/, data/, PROJECT-PLAN.md and traversal paths return 404 in the browser', async () => {
    const c = await ctx(); const p = await c.newPage();
    for (const u of ['/server/db.js', '/server.js', '/data/test.db', '/PROJECT-PLAN.md', '/package.json', '/scripts/seed-demo.js', '/tests/e2e.js', '/.git/config', '/avviso.pdf', '/..%2fserver.js', '/%2e%2e/server.js', '/css/..%2f..%2fserver.js']) {
      const r = await p.request.get(base + u);
      assert.equal(r.status(), 404, u);
      assert.match(await r.text(), /not on the menu/, u + ' shows the 404 page');
    }
    const r2 = await p.request.get(base + '/', { maxRedirects: 0 }); assert.equal(r2.status(), 200);
    // a 404 on a nested path still loads its styles
    allowHttpErrors = true; await p.goto(base + "/some/deep/missing/page");
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).fontFamily.includes('Inter')), true);
    await c.close(); allowHttpErrors = false; take();
  });

  /* ---------- 12 and 13: layout, console, network, offline fonts ---------- */
  await step('12/13. all pages at 390, 768 and 1280: no horizontal scroll, no console errors, no external requests', async () => {
    const shots = process.env.NB_SHOTS;
    if (shots) fs.mkdirSync(shots, { recursive: true });
    for (const w of [390, 768, 1280]) {
      // signed out pages
      const c = await ctx({ width: w, height: 900 }); const p = await c.newPage();
      for (const pg of ['/', '/auth.html', '/auth.html?mode=signup', '/about.html', '/nope']) {
        allowHttpErrors = pg === '/nope'; // a missing page naturally logs its own 404
        await p.goto(base + pg); await p.waitForLoadState('networkidle');
        const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(over <= 0, `${pg} @${w} overflows by ${over}px`);
        if (shots) await p.screenshot({ path: path.join(shots, `${w}-${pg.replace(/[^a-z]/gi, '_') || 'home'}.png`), fullPage: true });
      }
      allowHttpErrors = false;
      // signed in pages (demo)
      await signIn(p, 'demo@nutribudget.app', 'demo1234');
      // at 768px and below the phone layout takes over: its dock replaces the desktop tabs
      const phone = w <= 768;
      const tab = v => phone ? `.m-tab[data-m-tab=${v}]` : `#tabs [data-view=${v}]`;
      await p.waitForURL('**/app.html'); await p.waitForSelector(phone ? '.m-meal' : '.meal-card');
      await p.waitForSelector('.page-loader', { state: 'detached' });
      for (const v of ['plan', 'list', 'rewards', 'settings']) {
        await p.click(tab(v)); await p.waitForTimeout(100);
        const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(over <= 0, `app ${v} @${w} overflows by ${over}px`);
        if (shots) await p.screenshot({ path: path.join(shots, `${w}-app-${v}.png`), fullPage: true });
      }
      await p.click(tab('plan'));
      if (phone) await p.locator('.m-meal').first().click({ position: { x: 90, y: 20 } });
      else await p.click('[data-open="0"]');
      await p.waitForSelector('.modal-bg.open');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'recipe modal overflow');
      if (shots) await p.screenshot({ path: path.join(shots, `${w}-modal.png`) });
      await p.keyboard.press('Escape');
      // onboarding for a fresh user
      const c2 = await ctx({ width: w, height: 900 }); const p2 = await c2.newPage();
      await p2.goto(base + '/auth.html?mode=signup');
      await p2.fill('#name', 'Layout'); await p2.fill('#email', `lay${w}${Date.now()}@example.com`); await p2.fill('#password', 'secret1');
      await p2.click('#submit'); await p2.waitForURL('**/onboarding.html'); await p2.waitForSelector('#next');
      for (let s = 1; s <= 5; s++) {
        const over = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(over <= 0, `onboarding step ${s} @${w} overflows by ${over}px`);
        if (shots) await p2.screenshot({ path: path.join(shots, `${w}-onb-${s}.png`), fullPage: true });
        if (s < 5) await p2.click('#next');
      }
      await c.close(); await c2.close();
    }
    mustBeClean();
  });

  await step('13. Inter loads from the local fonts folder (works offline)', async () => {
    const c = await ctx(); const p = await c.newPage();
    const fonts = [];
    p.on('response', r => { if (/\.woff2?$/.test(r.url())) fonts.push(r.url()); });
    take(); await p.goto(base + '/'); await p.waitForLoadState('networkidle');
    await p.evaluate(() => document.fonts.ready);
    assert.ok(fonts.some(f => f.startsWith(base + '/fonts/')), 'font requested locally: ' + fonts.join(','));
    assert.equal(await p.evaluate(() => document.fonts.check('16px Inter')), true);
    // the loader is gone after guard() and the footer link to the technical page works
    await p.click('text=How it works (technical)'); await p.waitForURL('**/about.html');
    assert.equal(await p.locator('svg[role=img]').count(), 1);
    await c.close(); mustBeClean();
  });

  /* ---------- Mobile (MOBILE.md section 11) ---------- */
  const PHONE = { width: 390, height: 844 };
  const TOUCH = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
  const mc = await ctx(PHONE, TOUCH); const mp = await mc.newPage();
  const mEmail = `phone${Date.now()}@example.com`;
  const api = (page, fn, ...a) => page.evaluate(fn, ...a);
  const serverPlan = page => api(page, () => DB.plans.get(null, NBApp.wk));
  const serverList = page => api(page, () => DB.lists.get(null, NBApp.wk));
  const serverProfile = page => api(page, () => DB.profile.get(null));
  async function mToast(page) {
    await page.waitForSelector('.toast.show');
    const t = (await page.textContent('.toast')).trim();
    await page.evaluate(() => document.querySelector('.toast').classList.remove('show'));
    return t;
  }
  const sheetOpen = page => page.evaluate(() => document.getElementById('modal').classList.contains('open'));
  async function waitClosed(page) { await page.waitForFunction(() => !document.getElementById('modal').classList.contains('open')); await page.waitForTimeout(350); }
  async function swipeLeft(page, i, dist) {
    const box = await page.locator('.m-meal').nth(i).boundingBox();
    const y = box.y + 22, x = box.x + 170;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let k = 1; k <= 10; k++) await page.mouse.move(x - k * dist / 10, y);
    await page.mouse.up();
  }

  await step('M1. phone sign up and onboarding: bottom bar, then the app with dock and Week screen', async () => {
    await mp.goto(base + '/auth.html?mode=signup');
    await mp.fill('#name', 'Phone Family'); await mp.fill('#email', mEmail); await mp.fill('#password', 'secret1');
    await mp.click('#submit'); await mp.waitForURL('**/onboarding.html'); await mp.waitForSelector('#next');
    const bar = await mp.evaluate(() => { const a = document.querySelector('.ob-actions'), r = a.getBoundingClientRect(); return { pos: getComputedStyle(a).position, bottom: Math.round(r.bottom), h: innerHeight }; });
    assert.equal(bar.pos, 'fixed'); assert.ok(Math.abs(bar.bottom - bar.h) <= 1, 'bar sits at the bottom');
    for (let i = 0; i < 4; i++) await mp.click('#next');
    await mp.click('#next'); await mp.waitForURL('**/app.html');
    await mp.waitForSelector('.m-meal'); await mp.waitForSelector('.page-loader', { state: 'detached' });
    assert.equal(await mp.isVisible('.app-header'), false, 'desktop header hidden');
    assert.equal(await mp.isVisible('.meal-card'), false, 'desktop meal cards hidden');
    assert.equal(await mp.locator('.m-tab[role=tab]').count(), 4);
    assert.equal(await mp.getAttribute('.m-tab[data-m-tab=plan]', 'aria-selected'), 'true');
    assert.equal(await mp.locator('.m-meal').count(), (await serverPlan(mp)).meals.length);
    assert.match(await mp.textContent('#m-plan .m-title'), /This week/);
    mustBeClean();
  });

  await step('M2. swipe a meal left makes it cheaper and saves; a short swipe changes nothing', async () => {
    const i = await mp.evaluate(() => NBApp.plan.meals.findIndex((m, i) => Planner.swap(NBApp.plan, i, 'cheaper', NBApp.profile)));
    assert.ok(i >= 0, 'some meal has a cheaper option');
    const before = await serverPlan(mp);
    await swipeLeft(mp, i, 130);
    assert.match(await mToast(mp), /Saved about|Meal updated/);
    const after = await serverPlan(mp);
    assert.notEqual(after.meals[i].recipeId, before.meals[i].recipeId);
    assert.ok(after.meals[i].cost < before.meals[i].cost, 'cheaper on the server');
    const same = await serverPlan(mp);
    await swipeLeft(mp, 0, 40); await mp.waitForTimeout(400);
    assert.deepEqual((await serverPlan(mp)).meals.map(m => m.recipeId), same.meals.map(m => m.recipeId));
    assert.equal(await sheetOpen(mp), false, 'a drag is not a tap');
    // a tap opens the recipe
    await mp.locator('.m-meal').nth(1).click({ position: { x: 90, y: 20 } });
    await mp.waitForSelector('.modal-bg.open'); await mp.keyboard.press('Escape'); await waitClosed(mp);
    // iOS Safari order: touch up first, then a click sent to whatever is under the finger by then.
    // The recipe must stay open (it used to open on pointerup and the late click hit the backdrop).
    await mp.evaluate(() => {
      const m = document.querySelectorAll('.m-meal')[0], r = m.getBoundingClientRect();
      const x = r.left + 60, y = r.top + 20, o = { bubbles: true, clientX: x, clientY: y, pointerId: 7, isPrimary: true, pointerType: 'touch' };
      m.dispatchEvent(new PointerEvent('pointerdown', o)); m.dispatchEvent(new PointerEvent('pointerup', o));
      setTimeout(() => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y })), 50);
    });
    await mp.waitForTimeout(500);
    assert.equal(await sheetOpen(mp), true, 'recipe stays open after an iOS-style tap');
    await mp.keyboard.press('Escape'); await waitClosed(mp);
    mustBeClean();
  });

  await step('M3. every Change option works on mobile and saves; "nothing fits" shows a toast', async () => {
    for (const mode of ['cheaper', 'healthier', 'faster', 'new']) {
      const before = await serverPlan(mp);
      await mp.click('[data-m-change="2"]'); await mp.waitForSelector('.modal-bg.open');
      assert.match(await mp.textContent('#modalBody h3'), /Change .*dinner/);
      await mp.click(`[data-m-swap=${mode}]`);
      const t = await mToast(mp); await waitClosed(mp);
      const after = await serverPlan(mp);
      if (/^No /.test(t)) assert.deepEqual(after.meals, before.meals);
      else { assert.match(t, /Saved about|Meal updated/); assert.notEqual(after.meals[2].recipeId, before.meals[2].recipeId); }
      const ids = after.meals.map(m => m.recipeId); assert.equal(new Set(ids).size, ids.length, 'no repeats');
    }
    mustBeClean();
  });

  await step('M4. List: badge count, one-tap ticks save, category chips, store sheet changes prices', async () => {
    await mp.click('.m-tab[data-m-tab=list]'); await mp.waitForSelector('#m-list .m-item');
    assert.ok(await mp.isVisible('.m-sum'), 'summary bar shows on List');
    const left = l => l.items.filter(x => !x.checked).length;
    let list = await serverList(mp);
    assert.equal(+(await mp.textContent('.m-badge')), left(list));
    const id = await mp.getAttribute('.m-item[aria-checked=false]', 'data-m-item');
    await mp.click(`.m-item[data-m-item="${id}"]`); await mp.waitForTimeout(400);
    list = await serverList(mp);
    assert.equal(list.items.find(x => x.id === id).checked, true, 'tick saved');
    assert.equal(+(await mp.textContent('.m-badge')), left(list));
    assert.equal(await mp.getAttribute(`.m-item[data-m-item="${id}"]`, 'aria-checked'), 'true');
    // category chip filters the rows
    const chip = mp.locator('.m-chip').nth(1); const cat = (await chip.textContent()).trim();
    await chip.click();
    const heads = await mp.locator('#m-list .m-group h4').allTextContents();
    assert.deepEqual(heads.map(h => h.trim().toLowerCase()), [cat.toLowerCase()]);
    await mp.click('.m-chip >> nth=0');
    // store: 2 taps from List
    const total0 = list.total;
    await mp.click('[data-m-store]'); await mp.waitForSelector('[data-m-pick-store]');
    await mp.click('[data-m-pick-store=lulu]'); await mToast(mp); await mp.waitForTimeout(300);
    assert.equal((await serverProfile(mp)).store, 'lulu');
    const total1 = (await serverList(mp)).total;
    assert.notEqual(total1, total0, 'prices changed');
    assert.match(await mp.textContent('.m-sum'), new RegExp(Planner.fmt(total1).replace('.', '\\.')));
    mustBeClean();
  });

  await step('M5. sheets: dialog roles, Escape, tap outside and drag down close; focus returns', async () => {
    const plus = mp.locator('.m-plus');
    await plus.click(); await mp.waitForSelector('.modal-bg.open');
    assert.equal(await mp.getAttribute('#modalBody', 'role'), 'dialog');
    assert.equal(await mp.getAttribute('#modalBody', 'aria-modal'), 'true');
    await mp.keyboard.press('Escape'); await waitClosed(mp);
    assert.equal(await mp.evaluate(() => document.activeElement.classList.contains('m-plus')), true, 'focus back on +');
    await plus.click(); await mp.waitForSelector('.modal-bg.open'); await mp.waitForTimeout(400);
    await mp.mouse.click(195, 60); await waitClosed(mp);
    await plus.click(); await mp.waitForSelector('.modal-bg.open'); await mp.waitForTimeout(400);
    const g = await mp.locator('.m-grab').boundingBox();
    await mp.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await mp.mouse.down();
    for (let k = 1; k <= 8; k++) await mp.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + k * 25);
    await mp.mouse.up(); await waitClosed(mp);
    mustBeClean();
  });

  await step('M6. close the week from + (3 taps): points saved once, then "This week is closed"', async () => {
    const p0 = (await serverProfile(mp)).points;
    await mp.click('.m-plus'); await mp.click('[data-m-q=spent]');
    await mp.waitForSelector('#spent'); await mp.fill('#spent', '10'); await mp.click('#mYes');
    assert.match(await mToast(mp), /points|Week closed/i);
    const p1 = (await serverProfile(mp)).points;
    assert.ok(p1 > p0, 'points added');
    await waitClosed(mp);
    await mp.click('.m-plus'); await mp.click('[data-m-q=spent]');
    await mp.waitForFunction(() => /This week is closed/.test(document.getElementById('modalBody').textContent));
    await mp.click('[data-m-close]'); await waitClosed(mp);
    assert.equal((await serverProfile(mp)).points, p1, 'no second award');
    await mp.click('.m-tab[data-m-tab=rewards]');
    await mp.waitForFunction(p => document.querySelector('#m-rewards .big').textContent.includes(p + ' points'), p1);
    mustBeClean();
  });

  await step('M7. Me: budget edit in 3 taps saves; Cancel discards; controls go back to the page', async () => {
    await mp.click('.m-tab[data-m-tab=settings]');
    await mp.click('[data-m-edit=budget]'); await mp.fill('#sAmount', '61'); await mp.click('[data-m-save="0"]');
    await mToast(mp); await waitClosed(mp);
    assert.equal((await serverProfile(mp)).budget.amount, 61);
    assert.match(await mp.textContent('[data-m-edit=budget]'), /61\.000/);
    await mp.click('[data-m-edit=budget]'); await mp.fill('#sAmount', '99'); await mp.click('.modal [data-m-close]'); await waitClosed(mp);
    assert.equal((await serverProfile(mp)).budget.amount, 61, 'cancel saves nothing');
    assert.equal(await mp.evaluate(() => !!document.querySelector('#view-settings #sAmount')), true, 'control restored');
    // other rows open their sheets with the page's own controls
    for (const k of ['household', 'meals', 'diet', 'allergies', 'dislikes', 'pantry']) {
      await mp.click(`[data-m-edit=${k}]`); await mp.waitForSelector('.modal-bg.open');
      assert.ok(await mp.locator('#m-edit > *').count() >= 1, k + ' sheet has controls');
      await mp.keyboard.press('Escape'); await waitClosed(mp);
    }
    mustBeClean();
  });

  await step('M8. Solid bars switch and the dock minimising on scroll', async () => {
    await mp.click('[data-m-solid]');
    assert.equal(await mp.getAttribute('html', 'data-glass'), 'solid');
    assert.equal(await mp.getAttribute('[data-m-solid]', 'aria-checked'), 'true');
    await mp.reload(); await mp.waitForSelector('.m-meal', { state: 'attached' }); await mp.waitForSelector('.page-loader', { state: 'detached' });
    assert.equal(await mp.getAttribute('html', 'data-glass'), 'solid', 'kept after reload');
    await mp.click('.m-tab[data-m-tab=settings]'); await mp.click('[data-m-solid]');
    assert.equal(await mp.getAttribute('html', 'data-glass'), null);
    await mp.click('.m-tab[data-m-tab=list]');
    await mp.mouse.move(195, 400);
    await mp.mouse.wheel(0, 600); await mp.waitForFunction(() => document.querySelector('.m-dock').classList.contains('min'));
    await mp.mouse.wheel(0, -300); await mp.waitForFunction(() => !document.querySelector('.m-dock').classList.contains('min'));
    mustBeClean();
  });

  await step('M9. every page at 360, 375, 390 and 430: no horizontal scroll, inputs at least 16px, tap targets', async () => {
    for (const w of [360, 375, 390, 430]) {
      const c = await ctx({ width: w, height: w === 375 ? 667 : 844 }, TOUCH); const p = await c.newPage();
      const check = async label => {
        const r = await p.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth,
          small: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea')]
            .filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.name)
        }));
        assert.ok(r.over <= 0, `${label} @${w} overflows by ${r.over}px`);
        assert.deepEqual(r.small, [], `${label} @${w} inputs under 16px`);
      };
      for (const pg of ['/', '/auth.html', '/auth.html?mode=signup', '/about.html', '/onboarding.html']) {
        await p.goto(base + pg); await p.waitForLoadState('networkidle'); await check(pg);
      }
      await signIn(p, mEmail, 'secret1'); await p.waitForURL('**/app.html'); await p.waitForSelector('.m-meal');
      for (const v of ['plan', 'list', 'rewards', 'settings']) {
        await p.click(`.m-tab[data-m-tab=${v}]`); await p.waitForTimeout(120); await check('app ' + v);
        const tiny = await p.evaluate(() => [...document.querySelectorAll('.m-screen button, .m-dock button')]
          .filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return [b.className, Math.round(r.width), Math.round(r.height)]; })
          .filter(([c, w, h]) => !/m-mini|m-chip|m-avatar|m-switch/.test(c) && (w < 44 || h < 44)));
        assert.deepEqual(tiny, [], `${v} @${w} has buttons under 44px`);
      }
      await c.close();
    }
    mustBeClean();
  });

  await step('M10. installable: manifest and icons are served, pages link them', async () => {
    const r = await mp.request.get(base + '/manifest.webmanifest');
    assert.equal(r.status(), 200); assert.match(r.headers()['content-type'], /application\/manifest\+json/);
    const m = await r.json();
    assert.equal(m.start_url, '/app.html'); assert.equal(m.display, 'standalone');
    assert.equal(m.background_color, '#f6f5ef'); assert.equal(m.theme_color, '#0b3a23');
    for (const src of [...new Set(m.icons.map(i => i.src)), '/img/apple-touch-icon.png']) {
      const ir = await mp.request.get(base + src);
      assert.equal(ir.status(), 200, src); assert.equal(ir.headers()['content-type'], 'image/png');
    }
    for (const pg of ['/', '/auth.html', '/app.html', '/onboarding.html', '/about.html']) {
      const html = await (await mp.request.get(base + pg)).text();
      assert.match(html, /rel="manifest"/); assert.match(html, /apple-mobile-web-app-capable/); assert.match(html, /apple-touch-icon/);
    }
  });

  await step('M11. desktop untouched: at 1280 and 900 no phone UI shows', async () => {
    for (const w of [1280, 900]) {
      const c = await ctx({ width: w, height: 800 }); const p = await c.newPage();
      await signIn(p, mEmail, 'secret1'); await p.waitForURL('**/app.html'); await p.waitForSelector('.meal-card');
      assert.equal(await p.isVisible('.m-dock'), false); assert.equal(await p.isVisible('.m-sum'), false);
      assert.equal(await p.isVisible('#m-plan'), false); assert.equal(await p.isVisible('.app-header'), true);
      await c.close();
    }
    mustBeClean();
  });

  await step('M12. sign out and delete account from Me on mobile', async () => {
    await mp.click('.m-tab[data-m-tab=settings]'); await mp.click('[data-m-signout]');
    await mp.waitForURL(/auth\.html|index\.html|\/$/);
    await signIn(mp, mEmail, 'secret1'); await mp.waitForURL('**/app.html'); await mp.waitForSelector('.m-meal');
    await mp.waitForSelector('.page-loader', { state: 'detached' });
    const uid = await mp.evaluate(() => NBApp.user.uid);
    await mp.click('.m-tab[data-m-tab=settings]'); await mp.click('[data-m-delete]');
    await mp.waitForSelector('.modal-bg.open');
    const confirm = mp.locator('#modalBody .btn-danger, #modalBody [id=mYes]').first();
    const needsText = await mp.locator('#modalBody input').count();
    if (needsText) await mp.fill('#modalBody input', 'DELETE');
    await confirm.click();
    await mp.waitForURL(/index\.html|auth\.html|\/$/);
    const n = db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(uid).n;
    assert.equal(n, 0, 'user removed');
    await mc.close(); mustBeClean();
  });

  await step('FM1. phone: meal types and at-home picker in onboarding and Me, Week grouped by day with labels, no horizontal scroll at 390', async () => {
    const c = await ctx(PHONE, TOUCH); const p = await c.newPage();
    const over = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await p.goto(base + '/auth.html?mode=signup');
    await p.fill('#name', 'Phone Meals'); await p.fill('#email', `pm${Date.now()}@example.com`); await p.fill('#password', 'secret1');
    await p.click('#submit'); await p.waitForURL('**/onboarding.html'); await p.waitForSelector('#next');
    await p.click('#next');
    await p.click('#mealTypes [data-v=lunch]');
    assert.equal((await p.textContent('#mtTotal')).trim(), 'Lunch and dinner on 5 days = 10 meals');
    assert.ok(await over() <= 0, 'step 2 fits');
    await p.click('#next'); await p.click('#next'); await p.click('#next');
    assert.ok(parseFloat(await p.$eval('#pantrySearch', e => getComputedStyle(e).fontSize)) >= 16, 'search input 16px');
    await p.fill('#pantrySearch', 'pizza'); await p.click('#pantry .chip[data-v=frozen_pizza]'); await p.fill('#pantrySearch', '');
    const tap = await p.$$eval('#pantry .chip', cs => cs.every(c => c.getBoundingClientRect().height >= 44));
    assert.ok(tap, 'chips at least 44px tall');
    assert.ok(await over() <= 0, 'picker fits');
    await p.click('#next'); await p.waitForURL('**/app.html');
    await p.waitForSelector('.m-meal'); await p.waitForSelector('.page-loader', { state: 'detached' });
    assert.deepEqual(await p.$$eval('#m-plan .m-day-h h3', h => h.map(x => x.textContent)), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
    assert.deepEqual((await p.$$eval('#m-plan .m-list', ls => ls.map(l => [...l.querySelectorAll('.d')].map(x => x.textContent))))[0], ['Lunch', 'Dinner']);
    assert.match(await p.textContent('#m-plan .m-hero .meals'), /10 meals · lunch and dinner on 5 days/);
    assert.equal(await p.locator('#m-plan .m-home').count(), 1, 'one ready meal tagged');
    assert.ok(await over() <= 0, 'week fits');
    // Change stays in type
    await p.click('#m-plan [data-m-change="0"]'); await p.waitForSelector('.modal-bg.open');
    assert.match(await p.textContent('#modalBody h3'), /Change Monday's lunch/);
    await p.click('[data-m-swap=new]'); await mToast(p); await waitClosed(p);
    assert.equal((await serverPlan(p)).meals[0].mealType, 'lunch');
    // Me: meals row opens the household and meals sheet
    await p.click('.m-tab[data-m-tab=settings]');
    assert.match(await p.textContent('[data-m-edit=meals]'), /Meals to plan.*10 meals a week/);
    await p.click('[data-m-edit=meals]'); await p.waitForSelector('.modal-bg.open');
    assert.equal(await p.locator('#modalBody #sMealTypes .option').count(), 3);
    const fit = sel => p.evaluate(s => { const m = document.getElementById('modalBody').getBoundingClientRect(); return [...document.querySelectorAll(s)].every(e => { const r = e.getBoundingClientRect(); return r.right <= m.right - 10 && r.width >= m.width - 60; }); }, sel);
    assert.ok(await fit('#modalBody #sMealTypes .option'), 'meal-type tiles fill the sheet width, nothing sticks out');
    await p.click('#modalBody #sMealTypes [data-v=lunch]'); await p.click('#modalBody #sMealTypes [data-v=dinner]');
    assert.equal((await p.textContent('#modalBody #sErr')).trim(), 'Pick at least one meal to plan.');
    await p.click('[data-m-save="0"]'); await p.waitForTimeout(250);
    assert.equal(await sheetOpen(p), true, 'zero types: sheet stays open with the message');
    await p.click('#modalBody #sMealTypes [data-v=breakfast]'); await p.click('#modalBody #sMealTypes [data-v=dinner]');
    assert.equal((await p.textContent('#modalBody #sMtTotal')).trim(), 'Breakfast and dinner on 5 days = 10 meals');
    assert.ok(await over() <= 0, 'sheet fits');
    await p.click('[data-m-save="1"]'); await mToast(p); await waitClosed(p);
    const plan = await serverPlan(p);
    assert.equal(plan.meals.length, 10); assert.ok(plan.meals.every(m => ['breakfast', 'dinner'].includes(m.mealType)));
    // At home sheet: search and multi-select
    await p.click('.m-tab[data-m-tab=settings]');
    await p.click('[data-m-edit=pantry]'); await p.waitForSelector('.modal-bg.open');
    assert.ok(await fit('#modalBody .ah-search, #modalBody .ah-sel'), 'search and Selected fit inside the sheet');
    await p.fill('#sPantrySearch', 'yog');
    assert.deepEqual(await p.$$eval('#modalBody .chip', cs => cs.map(x => x.textContent)), ['Plain yogurt']);
    await p.click('#modalBody .chip[data-v=yogurt]');
    assert.equal((await p.textContent('#modalBody .ah-sel b')).trim(), 'Selected (2)');
    await p.click('[data-m-save="0"]'); await mToast(p); await waitClosed(p);
    assert.deepEqual((await serverProfile(p)).pantry.slice().sort(), ['frozen_pizza', 'yogurt']);
    assert.match(await p.textContent('[data-m-edit=pantry]'), /2 items/);
    await c.close();
    mustBeClean();
  });

  /* ---------- Share with class (phone.html) ---------- */
  const mockNet = (page, body, status = 200) => page.route('**/api/network', r => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }));
  async function pressShow(page) {
    await page.waitForSelector('#show', { state: 'visible' });
    await page.click('#show');
  }

  await step('C1. Share with class: one address gives a QR of at least 60% of the screen height and the address in big text', async () => {
    for (const vp of [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }, { width: 1024, height: 768 }]) {
      const c = await ctx(vp); const p = await c.newPage();
      await mockNet(p, { port: 3000, addresses: [{ ip: '192.168.0.136', name: 'en0', label: 'Wi-Fi' }], connectedDevices: 3 });
      await p.goto(base + '/phone.html'); await pressShow(p);
      await p.waitForSelector('#qr svg');
      assert.equal((await p.textContent('#addr')).trim(), 'http://192.168.0.136:3000');
      assert.match(await p.getAttribute('#qr', 'aria-label'), /http:\/\/192\.168\.0\.136:3000\//);
      const box = await p.locator('#qr').boundingBox();
      assert.ok(box.height >= vp.height * 0.6, `QR ${Math.round(box.height)}px is under 60% of ${vp.height}px`);
      assert.equal(await p.isVisible('#pickWrap'), false, 'no dropdown for one address');
      assert.match(await p.textContent('#devices'), /3 devices connected/);
      assert.match(await p.textContent('#qrView'), /Connect to the same Wi-Fi, then scan with your phone camera/);
      assert.match(await p.textContent('#qrView'), /Create your own account, or try: demo@nutribudget\.app \/ demo1234/);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 0, 'no horizontal scroll');
      await c.close();
    }
    // and for real, against this computer's actual network
    const c = await ctx(); const p = await c.newPage();
    await p.goto(base + '/phone.html'); await pressShow(p);
    await p.waitForSelector('#qrView:not([hidden])');
    if (await p.isVisible('#qr')) assert.match(await p.textContent('#addr'), new RegExp(':' + port + '$'));
    await c.close();
    mustBeClean();
  });

  await step('C2. several addresses: Wi-Fi is the default, the dropdown switches the QR', async () => {
    const c = await ctx(); const p = await c.newPage();
    await mockNet(p, { port: 3001, connectedDevices: 1, addresses: [
      { ip: '10.0.0.5', name: 'en7', label: 'Ethernet' },
      { ip: '192.168.1.20', name: 'en0', label: 'Wi-Fi' },
      { ip: '192.168.2.1', name: 'bridge100', label: 'Hotspot (Internet Sharing)' }] });
    await p.goto(base + '/phone.html'); await pressShow(p); await p.waitForSelector('#qr svg');
    assert.equal((await p.textContent('#addr')).trim(), 'http://192.168.1.20:3001');
    assert.equal(await p.isVisible('#pick'), true);
    assert.equal(await p.locator('#pick option').count(), 3);
    assert.match(await p.textContent('#devices'), /1 device connected/);
    const svg1 = await p.innerHTML('#qr');
    await p.selectOption('#pick', { label: 'Ethernet · 10.0.0.5' });
    assert.equal((await p.textContent('#addr')).trim(), 'http://10.0.0.5:3001');
    assert.notEqual(await p.innerHTML('#qr'), svg1, 'QR redrawn');
    await p.click('#refresh'); await p.waitForTimeout(200);
    assert.equal((await p.textContent('#addr')).trim(), 'http://10.0.0.5:3001', 'refresh keeps the chosen network');
    await c.close(); mustBeClean();
  });

  await step('C3. no address: the "not connected" message; from another device: "Open this page on the presenting computer"', async () => {
    const c = await ctx(); const p = await c.newPage();
    await mockNet(p, { port: 3000, addresses: [], connectedDevices: 0 });
    await p.goto(base + '/phone.html'); await pressShow(p);
    await p.waitForSelector('#msg:not([hidden])');
    assert.equal((await p.textContent('#msgText')).trim(), "This computer is not connected to a network. Connect to Wi-Fi or turn on your phone's hotspot, then press the button again.");
    assert.equal(await p.isVisible('#qr'), false);
    const c2 = await ctx({ width: 390, height: 844 }); const p2 = await c2.newPage();
    await mockNet(p2, { error: 'Open this page on the presenting computer.' }, 403);
    allowHttpErrors = true;   // the 403 is the expected answer for a phone
    await p2.goto(base + '/phone.html');
    await p2.waitForSelector('#remote:not([hidden])');
    assert.match(await p2.textContent('#remote'), /Open this page on the presenting computer/);
    assert.equal(await p2.isVisible('#show'), false, 'no button on a phone');
    allowHttpErrors = false;
    await c.close(); await c2.close(); mustBeClean();
  });

  await step('C4. live counter goes up when a second browser opens the phone URL (real Wi-Fi address)', async () => {
    const lan = require('../server/runtime').networkAddresses()[0];
    if (!lan) { console.log('     (skipped: this computer has no network address; the API test covers the counter)'); return; }
    const s2 = createServer(db, { log: () => {} });
    await new Promise(r => s2.listen(0, r));           // all interfaces, like npm start
    const p2port = s2.address().port;
    try {
      const c = await ctx(); const p = await c.newPage();
      await p.goto(`http://localhost:${p2port}/phone.html`); await pressShow(p); await p.waitForSelector('#qr svg');
      assert.equal((await p.textContent('#addr')).trim(), `http://${lan.ip}:${p2port}`);
      const before = parseInt(await p.textContent('#devices'), 10);
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pp = await phone.newPage();
      const r = await pp.goto(`http://${lan.ip}:${p2port}/`);
      assert.equal(r.status(), 200);
      await p.waitForFunction(n => parseInt(document.getElementById('devices').textContent, 10) === n + 1, before, { timeout: 8000 });
      await phone.close(); await c.close();
    } finally { await new Promise(r => s2.close(r)); }
    mustBeClean();
  });

  await step('C5. Full screen button and the footer link "Share with class"', async () => {
    const c = await ctx(); const p = await c.newPage();
    await p.goto(base + '/');
    await p.click('footer >> text=Share with class'); await p.waitForURL('**/phone.html');
    await mockNet(p, { port: 3000, addresses: [{ ip: '192.168.0.136', name: 'en0', label: 'Wi-Fi' }], connectedDevices: 0 });
    await pressShow(p); await p.waitForSelector('#qr svg');
    await p.click('#full');
    await p.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'stage');
    assert.equal((await p.textContent('#full')).trim(), 'Exit full screen');
    await p.click('#full');
    await p.waitForFunction(() => !document.fullscreenElement);
    assert.equal((await p.textContent('#full')).trim(), 'Full screen');
    await c.close(); mustBeClean();
  });

  await step('C6. online link: default when sharing, "Works on Wi-Fi or mobile data", "off" message, appears by itself within 5 seconds', async () => {
    const c = await ctx({ width: 1280, height: 720 }); const p = await c.newPage();
    const ONLINE = 'https://quiet-river-demo-test.trycloudflare.com';
    let pub = ONLINE;
    await p.route('**/api/network', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ port: 3000, publicUrl: pub, connectedDevices: 2, addresses: [{ ip: '192.168.0.136', name: 'en0', label: 'Wi-Fi' }] }) }));
    await p.goto(base + '/phone.html'); await pressShow(p); await p.waitForSelector('#qr svg');
    assert.equal(await p.getAttribute('[data-mode=online]', 'aria-pressed'), 'true', 'online selected by default');
    assert.equal((await p.textContent('#addr')).trim(), ONLINE);
    assert.equal((await p.textContent('#line1')).trim(), 'Works on Wi-Fi or mobile data');
    assert.match(await p.getAttribute('#qr', 'aria-label'), /quiet-river-demo-test\.trycloudflare\.com\//);
    const fits = await p.evaluate(() => { const a = document.getElementById('addr'); return a.scrollWidth <= a.clientWidth && document.documentElement.scrollHeight <= innerHeight; });
    assert.ok(fits, 'long online link fits on one line and the page fits 1280x720');
    assert.ok((await p.locator('#qr').boundingBox()).height >= 720 * 0.6);
    await p.click('[data-mode=wifi]');
    assert.equal((await p.textContent('#addr')).trim(), 'http://192.168.0.136:3000');
    assert.equal((await p.textContent('#line1')).trim(), 'Connect to the same Wi-Fi, then scan with your phone camera');
    // sharing stops: Online shows the "off" message
    pub = null; await p.click('#refresh'); await p.waitForTimeout(200);
    assert.equal(await p.isVisible('#offHint'), true);
    await p.click('[data-mode=online]');
    assert.equal((await p.textContent('#msgText')).trim(), 'Online sharing is off. Double-click Share Online to turn it on.');
    assert.equal(await p.isVisible('#qr'), false);
    await c.close();
    // a fresh page while sharing is off: Same Wi-Fi first, then the online QR appears by itself
    const c2 = await ctx({ width: 1280, height: 800 }); const p2 = await c2.newPage();
    pub = null;
    await p2.route('**/api/network', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ port: 3000, publicUrl: pub, connectedDevices: 0, addresses: [{ ip: '192.168.0.136', name: 'en0', label: 'Wi-Fi' }] }) }));
    await p2.goto(base + '/phone.html'); await pressShow(p2); await p2.waitForSelector('#qr svg');
    assert.equal(await p2.getAttribute('[data-mode=wifi]', 'aria-pressed'), 'true');
    assert.equal((await p2.textContent('#offHint')).trim(), 'Online sharing is off. Double-click Share Online to turn it on.');
    pub = ONLINE;
    await p2.waitForFunction(u => document.getElementById('addr').textContent === u, ONLINE, { timeout: 8000 });
    assert.equal(await p2.getAttribute('[data-mode=online]', 'aria-pressed'), 'true');
    await c2.close(); mustBeClean();
  });

  await browser.close();
  await stopServer();
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true });
  const pass = results.filter(r => r[0] === 'PASS').length;
  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
