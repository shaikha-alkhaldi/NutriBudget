'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { open } = require('../server/db');
const { createServer } = require('../server');
const { Planner } = require('../server/planner-vm');

let server, base, db;
before(async () => {
  db = open(':memory:');
  server = createServer(db, { log: () => {} });
  await new Promise(r => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise(r => server.close(r)));

/* tiny client with its own cookie jar */
function client() {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const sc = res.headers.getSetCookie().find(x => x.startsWith('nb_session='));
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    let json = null; try { json = await res.json(); } catch (e) {}
    return { status: res.status, json, headers: res.headers };
  };
  return { call, get cookie() { return cookie; } };
}
let n = 0;
async function newUser(name = 'Tester') {
  const c = client();
  const email = `u${++n}_${Date.now()}@example.com`;
  const r = await c.call('POST', '/api/auth/signup', { name, email, password: 'secret1' });
  assert.equal(r.status, 201);
  return { c, email, user: r.json.user };
}
const wk = () => Planner.weekId(new Date());
const prevWk = () => Planner.weekId(new Date(Date.now() - 7 * 86400000));

test('signup sets an HttpOnly session cookie and creates a profile', async () => {
  const { c, user } = await newUser('Sara');
  assert.match(c.cookie, /^nb_session=[0-9a-f]{64}$/);
  const me = await c.call('GET', '/api/auth/me');
  assert.equal(me.json.user.uid, user.uid);
  const p = await c.call('GET', '/api/profile');
  assert.equal(p.status, 200);
  assert.equal(p.json.points, 0);
  assert.equal(p.json.onboarded, false);
  assert.equal(p.json.name, 'Sara');
  assert.equal(p.json.budget.amount, 45);
});

test('cookie flags', async () => {
  const r = await fetch(base + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'X', email: `f${Date.now()}@example.com`, password: 'secret1' }) });
  const all = r.headers.getSetCookie();
  const sc = all.find(x => x.startsWith('nb_session='));
  assert.match(all.find(x => x.startsWith('nb_auth=1')), /^nb_auth=1; SameSite=Lax/);
  assert.doesNotMatch(all.find(x => x.startsWith('nb_auth=1')), /HttpOnly/);
  assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /Path=\//); assert.match(sc, /Max-Age=2592000/);
  assert.doesNotMatch(sc, /Secure/);
});

test('signup validation and duplicate email', async () => {
  const c = client();
  assert.equal((await c.call('POST', '/api/auth/signup', { name: '', email: 'a@b.co', password: 'secret1' })).status, 400);
  assert.equal((await c.call('POST', '/api/auth/signup', { name: 'A', email: 'nope', password: 'secret1' })).status, 400);
  const short = await c.call('POST', '/api/auth/signup', { name: 'A', email: 'a@b.co', password: '123' });
  assert.equal(short.status, 400); assert.match(short.json.error, /at least 6/);
  const { email } = await newUser();
  const dup = await c.call('POST', '/api/auth/signup', { name: 'B', email: email.toUpperCase(), password: 'secret1' });
  assert.equal(dup.status, 409); assert.match(dup.json.error, /already exists/);
});

test('signin: wrong password and unknown email give the same message', async () => {
  const { email } = await newUser();
  const c = client();
  const a = await c.call('POST', '/api/auth/signin', { email, password: 'wrongpass' });
  const b = await c.call('POST', '/api/auth/signin', { email: 'nobody@example.com', password: 'wrongpass' });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.json.error, 'Email or password is incorrect.');
  assert.equal(b.json.error, a.json.error);
  const ok = await c.call('POST', '/api/auth/signin', { email: email.toUpperCase(), password: 'secret1' });
  assert.equal(ok.status, 200);
});

test('signin rate limit after 10 failures', async () => {
  const { email } = await newUser();
  const c = client();
  for (let i = 0; i < 10; i++) assert.equal((await c.call('POST', '/api/auth/signin', { email, password: 'bad' + i })).status, 401);
  const r = await c.call('POST', '/api/auth/signin', { email, password: 'secret1' });
  assert.equal(r.status, 429);
});

test('signout invalidates the session', async () => {
  const { c } = await newUser();
  const old = c.cookie;
  assert.equal((await c.call('POST', '/api/auth/signout')).status, 200);
  assert.equal((await c.call('GET', '/api/auth/me')).status, 401);
  const r = await fetch(base + '/api/auth/me', { headers: { Cookie: old } });
  assert.equal(r.status, 401);
});

test('protected routes need a session', async () => {
  const c = client();
  for (const [m, p] of [['GET', '/api/profile'], ['GET', '/api/plans'], ['GET', '/api/lists/2026-W01'], ['GET', '/api/rewards/log'], ['POST', '/api/rewards/first-plan'], ['DELETE', '/api/account']]) {
    assert.equal((await c.call(m, p, m === 'GET' ? undefined : {})).status, 401, m + ' ' + p);
  }
});

test('reset always answers the same and sends nothing', async () => {
  const { email } = await newUser();
  const c = client();
  const a = await c.call('POST', '/api/auth/reset', { email });
  const b = await c.call('POST', '/api/auth/reset', { email: 'ghost@example.com' });
  assert.deepEqual(a.json, { ok: true }); assert.deepEqual(b.json, { ok: true });
});

test('profile save: merges, strips points/uid/email, validates', async () => {
  const { c, email, user } = await newUser();
  let r = await c.call('PUT', '/api/profile', { store: 'lulu', points: 99999, uid: 'hacker', email: 'x@y.com', createdAt: 1, onboarded: true, budget: { amount: 60, period: 'monthly', currency: 'BHD' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.store, 'lulu'); assert.equal(r.json.points, 0);
  assert.equal(r.json.uid, user.uid); assert.equal(r.json.email, email);
  assert.equal(r.json.budget.period, 'monthly');
  for (const bad of [{ store: 'tesco' }, { mealTypes: [] }, { mealTypes: ['brunch'] }, { mealTypes: ['dinner', 'dinner'] }, { mealTypes: 'dinner' }, { days: 0 }, { days: 8 }, { days: 4.5 }, { dinners: 0 }, { dinners: 8 }, { budget: { amount: 1, period: 'weekly' } }, { budget: { amount: 'lots', period: 'weekly' } }, { preferences: { diet: 'carnivore', allergies: [], dislikes: [] } }]) {
    assert.equal((await c.call('PUT', '/api/profile', bad)).status, 400, JSON.stringify(bad));
  }
  const again = await c.call('GET', '/api/profile');
  assert.equal(again.json.points, 0); assert.equal(again.json.store, 'lulu');
});

test('meal types: new profiles are dinner-only for 5 days; mealTypes and days save and validate', async () => {
  const { c } = await newUser();
  let p = (await c.call('GET', '/api/profile')).json;
  assert.deepEqual(p.mealTypes, ['dinner']); assert.equal(p.days, 5); assert.equal(p.dinners, undefined);
  for (const [types, days] of [[['breakfast'], 1], [['lunch', 'dinner'], 7], [['breakfast', 'lunch', 'dinner'], 3]]) {
    const r = await c.call('PUT', '/api/profile', { mealTypes: types, days });
    assert.equal(r.status, 200); assert.deepEqual(r.json.mealTypes, types); assert.equal(r.json.days, days);
  }
  const zero = await c.call('PUT', '/api/profile', { mealTypes: [] });
  assert.equal(zero.status, 400); assert.match(zero.json.error, /at least one meal/);
  p = (await c.call('GET', '/api/profile')).json;
  assert.deepEqual(p.mealTypes, ['breakfast', 'lunch', 'dinner']); assert.equal(p.days, 3);
});

test('meal types: a profile saved with the old `dinners` field migrates on read and on write', async () => {
  const { c, user } = await newUser();
  // write an old-format profile straight into the database, as an older version stored it
  const row = db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(user.uid);
  const old = JSON.parse(row.data); delete old.mealTypes; delete old.days; old.dinners = 6; old.pantry = ['rice', 'onions', 'tomato_can'];
  db.prepare('UPDATE profiles SET data = ? WHERE user_id = ?').run(JSON.stringify(old), user.uid);
  let p = (await c.call('GET', '/api/profile')).json;
  assert.deepEqual(p.mealTypes, ['dinner']); assert.equal(p.days, 6); assert.equal(p.dinners, undefined);
  assert.deepEqual(p.pantry, ['rice', 'onions', 'tomato_can'], 'old pantry ids still load');
  // any save stores the new shape
  await c.call('PUT', '/api/profile', { store: 'nesto' });
  const stored = JSON.parse(db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(user.uid).data);
  assert.deepEqual(stored.mealTypes, ['dinner']); assert.equal(stored.days, 6); assert.equal('dinners' in stored, false);
  // an older page that still sends `dinners` sets the days
  p = (await c.call('PUT', '/api/profile', { dinners: 4 })).json;
  assert.equal(p.days, 4); assert.equal(p.dinners, undefined); assert.deepEqual(p.mealTypes, ['dinner']);
});

test('plans and lists: save, get, history, 404, bad week', async () => {
  const { c } = await newUser();
  assert.equal((await c.call('GET', '/api/plans/2026-W10')).status, 404);
  assert.equal((await c.call('GET', '/api/lists/2026-W10')).status, 404);
  assert.equal((await c.call('GET', '/api/plans/not-a-week')).status, 400);
  // ?optional=1 answers 200 null instead of 404 (used by the browser adapter)
  for (const p of ['/api/plans/2026-W10', '/api/lists/2026-W10', '/api/rewards/weeks/2026-W10']) {
    const o = await c.call('GET', p + '?optional=1'); assert.equal(o.status, 200); assert.equal(o.json, null);
  }
  assert.equal((await c.call('PUT', '/api/plans/2026-W10', { nope: 1 })).status, 400);
  await c.call('PUT', '/api/plans/2026-W10', { weekId: '2026-W10', meals: [{ day: 'Mon', recipeId: 'x', servings: 2, cost: 1 }], total: 5 });
  await c.call('PUT', '/api/plans/2026-W11', { weekId: '2026-W11', meals: [], total: 6 });
  await c.call('PUT', '/api/plans/2026-W10', { weekId: '2026-W10', meals: [], total: 7 }); // overwrite
  assert.equal((await c.call('GET', '/api/plans/2026-W10')).json.total, 7);
  const hist = await c.call('GET', '/api/plans');
  assert.deepEqual(hist.json.map(p => p.weekId), ['2026-W11', '2026-W10']);
  const items = [{ id: 'rice', name: 'Rice', checked: true }];
  await c.call('PUT', '/api/lists/2026-W10', { weekId: '2026-W10', items, total: 1 });
  assert.deepEqual((await c.call('GET', '/api/lists/2026-W10')).json.items, items);
});

test('first plan bonus is awarded once', async () => {
  const { c } = await newUser();
  assert.equal((await c.call('POST', '/api/rewards/first-plan', {})).json.awarded, 20);
  assert.equal((await c.call('POST', '/api/rewards/first-plan', {})).json.awarded, 0);
  assert.equal((await c.call('GET', '/api/profile')).json.points, 20);
  const log = (await c.call('GET', '/api/rewards/log')).json;
  assert.equal(log.length, 1); assert.equal(log[0].amount, 20);
});

test('close week: server computes budget, awards once, rejects second close', async () => {
  const { c } = await newUser();
  await c.call('PUT', '/api/profile', { onboarded: true, budget: { amount: 50, period: 'weekly', currency: 'BHD' } });
  // fake client budget is ignored
  const r = await c.call('POST', '/api/rewards/close-week', { weekId: wk(), actualSpend: 40, budget: 1, points: 9999 });
  assert.equal(r.status, 200);
  assert.equal(r.json.onBudget, true);
  assert.deepEqual(r.json.awards.map(a => a.amount), [50, 25]);
  assert.equal(r.json.awarded, 75); assert.equal(r.json.points, 75);
  const again = await c.call('POST', '/api/rewards/close-week', { weekId: wk(), actualSpend: 1 });
  assert.equal(again.status, 409); assert.match(again.json.error, /already closed/);
  assert.equal((await c.call('GET', '/api/profile')).json.points, 75);
  const w = (await c.call('GET', '/api/rewards/weeks/' + wk())).json;
  assert.equal(w.budget, 50); assert.equal(w.actualSpend, 40); assert.equal(w.onBudget, true);
});

test('close week: monthly budget is converted, over budget earns nothing, streak bonus', async () => {
  const { c } = await newUser();
  await c.call('PUT', '/api/profile', { onboarded: true, budget: { amount: 200, period: 'monthly', currency: 'BHD' } });
  const weekly = Planner.weeklyBudget({ budget: { amount: 200, period: 'monthly' } }); // 46.154
  const prev = await c.call('POST', '/api/rewards/close-week', { weekId: prevWk(), actualSpend: weekly - 1 });
  assert.equal(prev.json.awarded, 50); // on budget, but not 10% under
  const cur = await c.call('POST', '/api/rewards/close-week', { weekId: wk(), actualSpend: weekly * 0.8 });
  assert.deepEqual(cur.json.awards.map(a => a.amount), [50, 25, 20]);
  assert.equal(cur.json.points, 145);
  const o = await newUser();
  await o.c.call('PUT', '/api/profile', { budget: { amount: 50, period: 'weekly', currency: 'BHD' } });
  const over = await o.c.call('POST', '/api/rewards/close-week', { weekId: wk(), actualSpend: 50.5 });
  assert.equal(over.json.onBudget, false); assert.equal(over.json.awarded, 0); assert.equal(over.json.points, 0);
});

test('close week: validation', async () => {
  const { c } = await newUser();
  for (const body of [{ weekId: wk(), actualSpend: -1 }, { weekId: wk(), actualSpend: 10001 }, { weekId: wk(), actualSpend: '10' }, { weekId: wk() }, { weekId: 'bad', actualSpend: 5 }, { weekId: '2020-W01', actualSpend: 5 }]) {
    assert.equal((await c.call('POST', '/api/rewards/close-week', body)).status, 400, JSON.stringify(body));
  }
});

test('user A cannot see or change user B', async () => {
  const a = await newUser('A'), b = await newUser('B');
  await a.c.call('PUT', '/api/plans/2026-W20', { weekId: '2026-W20', meals: [], total: 1 });
  await a.c.call('PUT', '/api/lists/2026-W20', { weekId: '2026-W20', items: [], total: 1 });
  await a.c.call('POST', '/api/rewards/first-plan', {});
  // B has its own empty view, a client-supplied uid is ignored
  assert.equal((await b.c.call('GET', '/api/plans/2026-W20')).status, 404);
  assert.equal((await b.c.call('GET', '/api/lists/2026-W20')).status, 404);
  assert.deepEqual((await b.c.call('GET', '/api/plans')).json, []);
  assert.deepEqual((await b.c.call('GET', '/api/rewards/log')).json, []);
  assert.equal((await b.c.call('GET', '/api/profile?uid=' + a.user.uid)).json.uid, b.user.uid);
  await b.c.call('PUT', '/api/profile', { uid: a.user.uid, store: 'nesto' });
  assert.equal((await a.c.call('GET', '/api/profile')).json.store, 'carrefour');
  await b.c.call('PUT', '/api/plans/2026-W20', { weekId: '2026-W20', meals: [], total: 99 });
  assert.equal((await a.c.call('GET', '/api/plans/2026-W20')).json.total, 1);
  // B deleting its account does not touch A
  await b.c.call('DELETE', '/api/account');
  assert.equal((await a.c.call('GET', '/api/plans/2026-W20')).status, 200);
});

test('delete account removes the user and every related row', async () => {
  const { c, user } = await newUser();
  await c.call('PUT', '/api/profile', { onboarded: true });
  await c.call('PUT', '/api/plans/2026-W30', { weekId: '2026-W30', meals: [], total: 1 });
  await c.call('PUT', '/api/lists/2026-W30', { weekId: '2026-W30', items: [], total: 1 });
  await c.call('POST', '/api/rewards/first-plan', {});
  await c.call('POST', '/api/rewards/close-week', { weekId: wk(), actualSpend: 10 });
  const count = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE user_id = ?`).get(user.uid).n;
  for (const t of ['profiles', 'plans', 'lists', 'weeks', 'points_log', 'sessions']) assert.ok(count(t) > 0, t);
  const r = await c.call('DELETE', '/api/account');
  assert.equal(r.status, 200);
  for (const t of ['profiles', 'plans', 'lists', 'weeks', 'points_log', 'sessions']) assert.equal(count(t), 0, t);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(user.uid).n, 0);
  assert.equal((await c.call('GET', '/api/auth/me')).status, 401);
});

test('passwords are stored as scrypt hashes, never plain text', async () => {
  const { email } = await newUser();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  assert.match(u.password_hash, /^[0-9a-f]{128}$/); assert.match(u.salt, /^[0-9a-f]{32}$/);
  assert.notEqual(u.password_hash, 'secret1');
});

test('request body limit and bad json', async () => {
  const c = client();
  const big = 'x'.repeat(1024 * 1024 + 10);
  let status;
  try { status = (await c.call('POST', '/api/auth/signin', { email: 'a@b.co', password: big })).status; } catch (e) { status = 'closed'; }
  assert.ok(status === 413 || status === 'closed', String(status));
  const r = await fetch(base + '/api/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(r.status, 400);
});

test('cross-site origin is blocked on writes', async () => {
  const c = client();
  const r = await c.call('POST', '/api/auth/signin', { email: 'a@b.co', password: 'x' }, { Origin: 'http://evil.example' });
  assert.equal(r.status, 403);
});

test('SQL injection strings are just data', async () => {
  const c = client();
  const r = await c.call('POST', '/api/auth/signin', { email: "' OR 1=1 --", password: "' OR '1'='1" });
  assert.equal(r.status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n > 0, true);
});

test('static: pages served, private paths and traversal blocked', async () => {
  const get = async (p) => new Promise((resolve, reject) => {
    // raw http so the client does not normalise ../ for us
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: p, method: 'GET' }, res => {
      let d = ''; res.on('data', x => d += x); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: d }));
    });
    req.on('error', reject); req.end();
  });
  for (const p of ['/', '/index.html', '/auth.html', '/onboarding.html', '/app.html']) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.type, /text\/html/);
  }
  assert.match((await get('/css/styles.css')).type, /text\/css/);
  assert.match((await get('/js/planner.js')).type, /javascript/);
  for (const p of ['/server/db.js', '/server.js', '/data/nutribudget.db', '/PROJECT-PLAN.md', '/package.json', '/scripts/seed-demo.js', '/tests/api.test.js', '/.gitignore', '/.git/config', '/avviso.pdf',
    '/../server.js', '/..%2fserver.js', '/%2e%2e/server.js', '/css/../server.js', '/css/%2e%2e/server/db.js', '/js/..%5cserver.js', '/css', '/nope', '/css/%00.css', '/%']) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    assert.doesNotMatch(r.body, /require\(|CREATE TABLE|NutriBudget MVP: build plan/, p);
  }
});

test('demo seed: 420 points, level 2, seven closed weeks, current plan and list, login works', async (t) => {
  const { seed, EMAIL, PASSWORD } = require('../scripts/seed-demo');
  const { createApi } = require('../server/routes');
  const d2 = open(':memory:');
  const api = createApi(d2, { log: () => {} });
  assert.equal(await seed(d2, api), true);
  assert.equal(await seed(d2, api), false); // idempotent
  const s2 = createServer(d2, { log: () => {} });
  await new Promise(r => s2.listen(0, r));
  t.after(() => new Promise(r => s2.close(r)));
  const b2 = 'http://127.0.0.1:' + s2.address().port;
  const r = await fetch(b2 + '/api/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.getSetCookie().find(x => x.startsWith('nb_session=')).split(';')[0];
  const get = async (p) => (await fetch(b2 + p, { headers: { Cookie: cookie } })).json();
  const profile = await get('/api/profile');
  assert.equal(profile.points, 420); assert.equal(Planner.level(profile.points), 2);
  assert.equal(profile.onboarded, true); assert.deepEqual(profile.preferences.allergies, ['nuts']);
  const log = await get('/api/rewards/log');
  assert.equal(log.reduce((s, e) => s + e.amount, 0), 420);
  assert.equal(d2.prepare('SELECT COUNT(*) n FROM weeks').get().n, 7);
  assert.equal(d2.prepare('SELECT COUNT(*) n FROM weeks WHERE on_budget = 0').get().n, 1);
  assert.equal((await get('/api/plans/' + wk())).meals.length, 5);
  assert.ok((await get('/api/lists/' + wk())).items.length > 0);
  assert.equal((await get('/api/rewards/weeks/' + wk())).error, 'Week not closed.');
  // still dinner-only, 5 days, after meal types were added
  assert.deepEqual(profile.mealTypes, ['dinner']); assert.equal(profile.days, 5); assert.equal(profile.dinners, undefined);
  assert.ok((await get('/api/plans/' + wk())).meals.every(m => m.mealType === 'dinner' && m.recipeId));
});

test('health endpoint identifies NutriBudget (used for port fallback and the reset guard)', async () => {
  const r = await fetch(base + '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, app: 'NutriBudget' });
});

test('second seeded account s@gmail.com: onboarded, plan and list, 20 points, no closed weeks, not duplicated', async (t) => {
  const { seed, seedS, S_EMAIL, S_PASSWORD } = require('../scripts/seed-demo');
  const { createApi } = require('../server/routes');
  const d3 = open(':memory:');
  const api = createApi(d3, { log: () => {} });
  await seed(d3, api);
  await seed(d3, api);
  assert.equal(await seedS(d3, api), false);
  assert.equal(d3.prepare('SELECT COUNT(*) n FROM users WHERE email = ?').get(S_EMAIL).n, 1);
  assert.equal(d3.prepare('SELECT COUNT(*) n FROM users').get().n, 2);
  const s3 = createServer(d3, { log: () => {} });
  await new Promise(r => s3.listen(0, r));
  t.after(() => new Promise(r => s3.close(r)));
  const b3 = 'http://127.0.0.1:' + s3.address().port;
  const r = await fetch(b3 + '/api/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: S_EMAIL, password: S_PASSWORD }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).user.name, 'S');
  const cookie = r.headers.getSetCookie().find(x => x.startsWith('nb_session=')).split(';')[0];
  const get = async (p) => (await fetch(b3 + p, { headers: { Cookie: cookie } })).json();
  const profile = await get('/api/profile');
  assert.equal(profile.onboarded, true); assert.equal(profile.points, 20);
  assert.deepEqual(profile.budget, { amount: 45, period: 'weekly', currency: 'BHD' });
  assert.deepEqual(profile.household, { adults: 2, kids: 0 }); assert.deepEqual(profile.mealTypes, ['dinner']); assert.equal(profile.days, 5);
  assert.equal(profile.preferences.diet, 'anything'); assert.deepEqual(profile.preferences.allergies, []);
  assert.equal(profile.store, 'carrefour'); assert.deepEqual(profile.pantry, []);
  assert.equal((await get('/api/plans/' + wk())).meals.length, 5);
  assert.ok((await get('/api/lists/' + wk())).items.length > 0);
  const log = await get('/api/rewards/log');
  assert.equal(log.length, 1); assert.equal(log[0].amount, 20);
  const uid = d3.prepare('SELECT id FROM users WHERE email = ?').get(S_EMAIL).id;
  assert.equal(d3.prepare('SELECT COUNT(*) n FROM weeks WHERE user_id = ?').get(uid).n, 0);
});

test('phone.html is served; /api/network gives addresses and the real port to this computer only', async () => {
  const d4 = open(':memory:');
  const s4 = createServer(d4, { log: () => {} });
  await new Promise(r => s4.listen(0, '127.0.0.1', r));
  const b4 = 'http://127.0.0.1:' + s4.address().port;
  const page = await fetch(b4 + '/phone.html');
  assert.equal(page.status, 200); assert.match(await page.text(), /js\/vendor\/qrcode\.js/);
  assert.equal((await fetch(b4 + '/js/vendor/qrcode.js')).status, 200);
  const net = await (await fetch(b4 + '/api/network')).json();
  assert.equal(net.port, s4.address().port); assert.ok(Array.isArray(net.addresses));
  assert.equal(typeof net.connectedDevices, 'number');
  net.addresses.forEach(a => { assert.match(a.ip, /^\d+\.\d+\.\d+\.\d+$/); assert.ok(a.name && a.label); });
  await new Promise(r => s4.close(r));
});

test('/api/network: 403 for other devices; device counter counts unique non-local IPs that load pages', async () => {
  // test-only hooks: pretend requests come from the IP in a header, and fix the computer's addresses
  const d5 = open(':memory:');
  const s5 = createServer(d5, {
    log: () => {},
    clientIp: req => req.headers['x-test-ip'] || '127.0.0.1',
    networkAddresses: () => [{ ip: '192.168.0.10', name: 'en0', label: 'Wi-Fi' }]
  });
  await new Promise(r => s5.listen(0, '127.0.0.1', r));
  const b5 = 'http://127.0.0.1:' + s5.address().port;
  const net = async (ip) => fetch(b5 + '/api/network', { headers: ip ? { 'x-test-ip': ip } : {} });
  const phone = await net('192.168.0.77');
  assert.equal(phone.status, 403); assert.match((await phone.json()).error, /presenting computer/);
  assert.equal((await net('192.168.0.10')).status, 200, 'this computer through its own Wi-Fi address is allowed');
  assert.equal((await (await net()).json()).connectedDevices, 0);
  await fetch(b5 + '/', { headers: { 'x-test-ip': '192.168.0.77' } });
  await fetch(b5 + '/app.html', { headers: { 'x-test-ip': '192.168.0.77' } });   // same phone twice
  await fetch(b5 + '/auth.html', { headers: { 'x-test-ip': '192.168.0.78' } });
  await fetch(b5 + '/css/styles.css', { headers: { 'x-test-ip': '192.168.0.79' } }); // not a page
  await fetch(b5 + '/');                                                           // this computer
  const body = await (await net()).json();
  assert.equal(body.connectedDevices, 2);
  assert.deepEqual(body.addresses, [{ ip: '192.168.0.10', name: 'en0', label: 'Wi-Fi' }]);
  await new Promise(r => s5.close(r));
});

test('network labels: Wi-Fi first, hotspot and Ethernet labelled, virtual adapters skipped, VPN only as a last resort', () => {
  const { networkAddresses } = require('../server/runtime');
  const v4 = ip => [{ address: ip, family: 'IPv4', internal: false }];
  const win = networkAddresses({ 'Ethernet 2': v4('10.1.1.4'), 'Local Area Connection* 10': v4('192.168.137.1'), 'Wi-Fi': v4('192.168.1.20'), 'vEthernet (WSL)': v4('172.28.1.1'), lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }, 'win32');
  assert.deepEqual(win.map(a => a.label), ['Wi-Fi', 'Hotspot (this PC)', 'Ethernet']);
  const mac = networkAddresses({ utun4: v4('10.8.0.2'), en0: v4('172.20.10.3') }, 'linux');
  assert.deepEqual(mac, [{ ip: '172.20.10.3', name: 'en0', label: 'Wi-Fi (iPhone hotspot)' }]);
  assert.deepEqual(networkAddresses({ utun4: v4('10.8.0.2') }, 'linux'), [{ ip: '10.8.0.2', name: 'utun4', label: 'VPN' }]);
  assert.deepEqual(networkAddresses({ en0: [{ address: 'fe80::1', family: 'IPv6', internal: false }] }, 'linux'), []);
});

test('who sent a request: tunnel headers are trusted from loopback only', () => {
  const { client } = require('../server/client');
  const req = (ip, headers = {}, encrypted = false) => ({ socket: { remoteAddress: ip, encrypted }, headers });
  // this computer
  assert.deepEqual(client(req('127.0.0.1')), { ip: '127.0.0.1', viaTunnel: false, local: true, secure: false });
  assert.equal(client(req('::1')).local, true);
  // a visitor through the Cloudflare tunnel: cloudflared connects from loopback and adds headers
  const t = client(req('127.0.0.1', { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-proto': 'https', 'cf-ray': 'x' }));
  assert.deepEqual(t, { ip: '203.0.113.9', viaTunnel: true, local: false, secure: true });
  assert.equal(client(req('::ffff:127.0.0.1', { 'x-forwarded-for': '198.51.100.4, 10.0.0.1' })).ip, '198.51.100.4');
  // a phone on the Wi-Fi cannot fake any of it
  const lan = client(req('::ffff:192.168.0.50', { 'cf-connecting-ip': '127.0.0.1', 'x-forwarded-proto': 'https' }));
  assert.deepEqual(lan, { ip: '192.168.0.50', viaTunnel: false, local: false, secure: false });
});

test('through the tunnel: /api/network is 403, devices are counted by real IP, the public link is read from data/share.json', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const shareFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nb-share-')), 'share.json');
  const d6 = open(':memory:');
  const s6 = createServer(d6, { log: () => {}, shareFile, networkAddresses: () => [] });
  await new Promise(r => s6.listen(0, '127.0.0.1', r));
  const port = s6.address().port, b6 = 'http://127.0.0.1:' + port;
  const viaTunnel = ip => ({ 'cf-connecting-ip': ip, 'x-forwarded-proto': 'https' });
  const r = await fetch(b6 + '/api/network', { headers: viaTunnel('203.0.113.9') });
  assert.equal(r.status, 403, 'a public visitor arrives from 127.0.0.1 but is not this computer');
  await fetch(b6 + '/', { headers: viaTunnel('203.0.113.9') });
  await fetch(b6 + '/auth.html', { headers: viaTunnel('203.0.113.10') });
  const net = async () => (await fetch(b6 + '/api/network')).json();
  let n = await net();
  assert.equal(n.connectedDevices, 2); assert.equal(n.publicUrl, null);
  fs.writeFileSync(shareFile, JSON.stringify({ url: 'https://abc-def.trycloudflare.com', port, pid: process.pid }));
  assert.equal((await net()).publicUrl, 'https://abc-def.trycloudflare.com');
  fs.writeFileSync(shareFile, JSON.stringify({ url: 'https://abc-def.trycloudflare.com', port: port + 1, pid: process.pid }));
  assert.equal((await net()).publicUrl, null, 'a link for another port is ignored');
  fs.writeFileSync(shareFile, JSON.stringify({ url: 'https://abc-def.trycloudflare.com', port, pid: 999999 }));
  assert.equal((await net()).publicUrl, null, 'a link left by a stopped Share window is ignored');
  fs.writeFileSync(shareFile, JSON.stringify({ url: 'https://evil.example.com', port, pid: process.pid }));
  assert.equal((await net()).publicUrl, null, 'only trycloudflare.com links');
  // the session cookie is Secure behind the tunnel, not on plain local http
  const signin = async (headers) => fetch(b6 + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ name: 'T', email: `t${Math.random()}@x.io`, password: 'secret1' }) });
  assert.match((await signin(viaTunnel('203.0.113.20'))).headers.getSetCookie().join(';'), /Secure/);
  assert.doesNotMatch((await signin({})).headers.getSetCookie().join(';'), /Secure/);
  await new Promise(r2 => s6.close(r2));
});

test('sign up is rate limited per visitor IP (60 per hour); this computer is not limited', async () => {
  const A = require('../server/auth');
  const d7 = open(':memory:');
  const s7 = createServer(d7, { log: () => {} });
  await new Promise(r => s7.listen(0, '127.0.0.1', r));
  const b7 = 'http://127.0.0.1:' + s7.address().port;
  const ip = '198.51.100.' + Math.floor(Math.random() * 200);
  for (let i = 0; i < A.SIGNUP_MAX; i++) A.recordSignup(ip);
  const r = await fetch(b7 + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ name: 'X', email: 'x1@x.io', password: 'secret1' }) });
  assert.equal(r.status, 429); assert.match((await r.json()).error, /Too many new accounts/);
  const other = await fetch(b7 + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.250' }, body: JSON.stringify({ name: 'X', email: 'x2@x.io', password: 'secret1' }) });
  assert.equal(other.status, 201, 'another visitor is fine');
  for (let i = 0; i < A.SIGNUP_MAX + 2; i++) A.recordSignup('127.0.0.1');
  const local = await fetch(b7 + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'X', email: 'x3@x.io', password: 'secret1' }) });
  assert.equal(local.status, 201, 'the presenting computer is never limited');
  await new Promise(r2 => s7.close(r2));
});
