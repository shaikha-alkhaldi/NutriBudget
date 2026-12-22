'use strict';
const { tx, statements } = require('./db');
const { client } = require('./client');
const A = require('./auth');
const { Planner } = require('./planner-vm');

const WEEK_RE = /^\d{4}-W\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STORES = ['carrefour', 'lulu', 'alosra', 'nesto', 'nearest'];
const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'];
const BAD_CREDS = 'Email or password is incorrect.';
const MAX_BODY = 1024 * 1024;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);

function newProfile(user, now) {
  return {
    name: user.name, onboarded: false, createdAt: now,
    budget: { amount: 45, period: 'weekly', currency: 'BHD' },
    household: { adults: 2, kids: 0 },
    mealTypes: ['dinner'], days: 5,
    preferences: { diet: 'anything', allergies: [], dislikes: [] },
    store: 'carrefour',
    pantry: []
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.method === 'GET' || req.method === 'HEAD') return resolve(undefined);
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(undefined);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(bad('Invalid JSON.')); }
    });
    req.on('error', reject);
  });
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);

/* Validate only the fields that are present in a profile patch */
function validateProfilePatch(p) {
  if (p.budget !== undefined) {
    const b = p.budget;
    if (!isObj(b) || typeof b.amount !== 'number' || !isFinite(b.amount) || b.amount < 5 || b.amount > 10000) throw bad('Budget must be between 5 and 10000.');
    if (!['weekly', 'monthly'].includes(b.period)) throw bad('Budget period must be weekly or monthly.');
  }
  if (p.household !== undefined) {
    const h = p.household;
    if (!isObj(h) || !isInt(h.adults) || !isInt(h.kids) || h.adults < 1 || h.adults > 20 || h.kids < 0 || h.kids > 20) throw bad('Household size is not valid.');
  }
  if (p.mealTypes !== undefined) {
    const t = p.mealTypes;
    if (!Array.isArray(t) || !t.length) throw bad('Pick at least one meal to plan.');
    if (t.length > 3 || new Set(t).size !== t.length || !t.every(x => MEAL_TYPES.includes(x))) throw bad('Meal types must be breakfast, lunch or dinner.');
  }
  if (p.days !== undefined && (!isInt(p.days) || p.days < 1 || p.days > 7)) throw bad('Days per week must be between 1 and 7.');
  // older pages may still send `dinners`; it becomes days (see PUT /api/profile)
  if (p.dinners !== undefined && (!isInt(p.dinners) || p.dinners < 1 || p.dinners > 7)) throw bad('Days per week must be between 1 and 7.');
  if (p.store !== undefined && !STORES.includes(p.store)) throw bad('Unknown store.');
  if (p.preferences !== undefined) {
    const q = p.preferences;
    if (!isObj(q) || !['anything', 'pescatarian', 'vegetarian'].includes(q.diet) ||
        !Array.isArray(q.allergies) || !Array.isArray(q.dislikes) ||
        ![...q.allergies, ...q.dislikes].every(s => typeof s === 'string' && s.length <= 60)) throw bad('Food preferences are not valid.');
  }
  if (p.pantry !== undefined && (!Array.isArray(p.pantry) || !p.pantry.every(s => typeof s === 'string' && s.length <= 40))) throw bad('Pantry is not valid.');
  if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80)) throw bad('Please enter your name.');
  if (p.onboarded !== undefined && typeof p.onboarded !== 'boolean') throw bad('Invalid onboarding flag.');
}

function createApi(db, opts = {}) {
  const st = statements(db);
  const log = opts.log || ((...a) => console.log(...a));
  st.deleteExpiredSessions.run(Date.now());

  const userOut = (u) => ({ uid: u.id, name: u.name, email: u.email });

  /* Profiles saved before meal types existed ({dinners: n}) read as {mealTypes: ['dinner'], days: n}.
     Same pure function the browser uses (js/planner.js), so the rule lives in one place. */
  function profileOut(user, row) {
    const data = Planner.migrateProfile(JSON.parse(row.data));
    return { ...data, uid: user.id, email: user.email, points: row.points };
  }

  /* ---- shared award logic (also used by the demo seed) ---- */
  function closeWeekCore(userId, weekId, spend, budget, now) {
    return tx(db, () => {
      if (st.weekGet.get(userId, weekId)) throw new HttpError(409, 'This week is already closed.');
      const onBudget = spend <= budget;
      const awards = [];
      if (onBudget) awards.push({ amount: 50, reason: 'Week on budget' });
      if (spend <= budget * 0.9) awards.push({ amount: 25, reason: 'Saved 10% or more' });
      const prev = st.weekPrev.get(userId, weekId);
      if (onBudget && prev && prev.on_budget) awards.push({ amount: 20, reason: 'Streak bonus' });
      st.weekInsert.run(userId, weekId, spend, budget, onBudget ? 1 : 0, now);
      let total = 0;
      for (const a of awards) { st.pointsInsert.run(userId, a.amount, a.reason, weekId, now); total += a.amount; }
      if (total) st.profileAddPoints.run(total, userId);
      const points = st.profileGet.get(userId).points;
      return { onBudget, awarded: total, awards, points };
    });
  }
  function firstPlanCore(userId, now) {
    return tx(db, () => {
      if (st.pointsHasReason.get(userId, 'First plan created')) return 0;
      st.pointsInsert.run(userId, 20, 'First plan created', null, now);
      st.profileAddPoints.run(20, userId);
      return 20;
    });
  }
  function createUserCore(name, email, hash, salt, now) {
    const id = A.newId();
    tx(db, () => {
      st.insertUser.run(id, name, email, hash, salt, now);
      st.profileInsert.run(id, JSON.stringify(newProfile({ name }, now)), now);
    });
    return { id, name, email };
  }

  /* ---- sessions ---- */
  function startSession(res, userId, secure) {
    const token = A.newToken();
    st.insertSession.run(token, userId, Date.now() + A.SESSION_MS);
    res.setHeader('Set-Cookie', A.sessionCookie(token, secure));
  }
  function sessionUser(req) {
    const token = A.parseCookies(req.headers.cookie)[A.COOKIE];
    if (!token) return null;
    const s = st.sessionByToken.get(token);
    if (!s) return null;
    if (s.expires_at < Date.now()) { st.deleteSession.run(token); return null; }
    return { id: s.id, name: s.name, email: s.email, token };
  }

  /* ---- route table ---- */
  const routes = [];
  const add = (method, pattern, fn, needAuth = true) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, fn, needAuth });
  };
  const weekParam = (v) => { if (!WEEK_RE.test(v)) throw bad('Invalid week.'); return v; };

  add('GET', '/api/health', async () => ({ ok: true, app: 'NutriBudget' }), false);

  add('POST', '/api/auth/signup', async (c) => {
    const b = c.body || {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (!name) throw bad('Please enter your name.');
    if (name.length > 80) throw bad('Name is too long.');
    if (!EMAIL_RE.test(email) || email.length > 200) throw bad('Please enter a valid email.');
    if (password.length < 6) throw bad('Password must be at least 6 characters.');
    if (password.length > 200) throw bad('Password is too long.');
    if (!c.who.local) {   // the app may be public while sharing online: limit sign ups per visitor IP
      if (A.signupLimited(c.who.ip)) throw new HttpError(429, 'Too many new accounts from this network. Please try again in an hour.');
      A.recordSignup(c.who.ip);
    }
    if (st.userByEmail.get(email)) throw new HttpError(409, 'An account with this email already exists.');
    const { hash, salt } = await A.hashPassword(password);
    let user;
    try { user = createUserCore(name, email, hash, salt, Date.now()); }
    catch (e) { if (/UNIQUE/i.test(e.message)) throw new HttpError(409, 'An account with this email already exists.'); throw e; }
    startSession(c.res, user.id, c.secure);
    return [201, { user: userOut(user) }];
  }, false);

  add('POST', '/api/auth/signin', async (c) => {
    const b = c.body || {};
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (A.isLimited(email)) throw new HttpError(429, 'Too many attempts. Please try again in a few minutes.');
    const u = email ? st.userByEmail.get(email) : null;
    const ok = u ? await A.verifyPassword(password, u.password_hash, u.salt) : (await A.hashPassword(password || 'x'), false);
    if (!ok) { A.recordFail(email); throw new HttpError(401, BAD_CREDS); }
    A.clearFails(email);
    startSession(c.res, u.id, c.secure);
    return { user: userOut(u) };
  }, false);

  add('POST', '/api/auth/signout', async (c) => {
    const u = sessionUser(c.req);
    if (u) st.deleteSession.run(u.token);
    c.res.setHeader('Set-Cookie', A.clearCookie(c.secure));
    return { ok: true };
  }, false);

  add('GET', '/api/auth/me', async (c) => ({ user: userOut(c.user) }));

  add('POST', '/api/auth/reset', async (c) => {
    const email = typeof (c.body || {}).email === 'string' ? c.body.email.trim().toLowerCase() : '';
    if (!EMAIL_RE.test(email)) throw bad('Enter your email first.');
    if (st.userByEmail.get(email)) log(`[reset] Local mode: no email is sent. Reset link for ${email}: http://localhost:${opts.port || 3000}/auth.html?reset=${A.newToken().slice(0, 24)}`);
    return { ok: true };
  }, false);

  add('DELETE', '/api/account', async (c) => {
    st.deleteUser.run(c.user.id); // cascades to every related row
    c.res.setHeader('Set-Cookie', A.clearCookie(c.secure));
    return { ok: true };
  });

  add('GET', '/api/profile', async (c) => profileOut(c.user, st.profileGet.get(c.user.id)));
  add('PUT', '/api/profile', async (c) => {
    if (!isObj(c.body)) throw bad('Invalid profile.');
    const patch = { ...c.body };
    for (const k of ['points', 'uid', 'email', 'createdAt', 'updatedAt']) delete patch[k];
    validateProfilePatch(patch);
    if (patch.dinners !== undefined) { if (patch.days === undefined) patch.days = patch.dinners; delete patch.dinners; }
    const row = st.profileGet.get(c.user.id);
    const merged = Planner.migrateProfile({ ...Planner.migrateProfile(JSON.parse(row.data)), ...patch });
    st.profileUpdate.run(JSON.stringify(merged), Date.now(), c.user.id);
    return profileOut(c.user, { data: JSON.stringify(merged), points: row.points });
  });

  add('GET', '/api/plans', async (c) => st.planAll.all(c.user.id).map(r => JSON.parse(r.data)));
  add('GET', '/api/plans/:weekId', async (c) => {
    const r = st.planGet.get(c.user.id, weekParam(c.params.weekId));
    if (!r && c.optional) return null;
    if (!r) throw new HttpError(404, 'Plan not found.');
    return JSON.parse(r.data);
  });
  add('PUT', '/api/plans/:weekId', async (c) => {
    const w = weekParam(c.params.weekId);
    if (!isObj(c.body) || !Array.isArray(c.body.meals)) throw bad('Invalid plan.');
    st.planPut.run(c.user.id, w, JSON.stringify(c.body), Date.now());
    return c.body;
  });
  add('GET', '/api/lists/:weekId', async (c) => {
    const r = st.listGet.get(c.user.id, weekParam(c.params.weekId));
    if (!r && c.optional) return null;
    if (!r) throw new HttpError(404, 'List not found.');
    return JSON.parse(r.data);
  });
  add('PUT', '/api/lists/:weekId', async (c) => {
    const w = weekParam(c.params.weekId);
    if (!isObj(c.body) || !Array.isArray(c.body.items)) throw bad('Invalid list.');
    st.listPut.run(c.user.id, w, JSON.stringify(c.body), Date.now());
    return c.body;
  });

  add('GET', '/api/rewards/log', async (c) => st.pointsAll.all(c.user.id).map(r => {
    const o = { amount: r.amount, reason: r.reason, at: r.at };
    if (r.week_id) o.weekId = r.week_id;
    return o;
  }));
  add('GET', '/api/rewards/weeks/:weekId', async (c) => {
    const r = st.weekGet.get(c.user.id, weekParam(c.params.weekId));
    if (!r && c.optional) return null;
    if (!r) throw new HttpError(404, 'Week not closed.');
    return { actualSpend: r.actual_spend, budget: r.budget, onBudget: !!r.on_budget, closedAt: r.closed_at };
  });
  add('POST', '/api/rewards/close-week', async (c) => {
    const b = c.body || {};
    const weekId = weekParam(b.weekId);
    const spend = b.actualSpend;
    if (typeof spend !== 'number' || !isFinite(spend) || spend < 0 || spend > 10000) throw bad('Enter an amount between 0 and 10000.');
    const now = new Date();
    const allowed = [Planner.weekId(now), Planner.weekId(new Date(now.getTime() - 7 * 86400000))];
    if (!allowed.includes(weekId)) throw bad('Only this week or last week can be closed.');
    const row = st.profileGet.get(c.user.id);
    const budget = Planner.weeklyBudget(JSON.parse(row.data)); // never trust the client's budget
    return closeWeekCore(c.user.id, weekId, Math.round(spend * 1000) / 1000, budget, Date.now());
  });
  add('POST', '/api/rewards/first-plan', async (c) => ({ awarded: firstPlanCore(c.user.id, Date.now()) }));

  /* ---- dispatcher ---- */
  async function handle(req, res, url) {
    const who = req.nb || client(req);   // X-Forwarded-Proto and CF-Connecting-IP are trusted from loopback only
    const secure = who.secure;
    const send = (status, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    };
    try {
      const route = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!route) {
        const other = routes.some(r => r.re.test(url.pathname));
        return send(other ? 405 : 404, { error: other ? 'Method not allowed.' : 'Not found.' });
      }
      if (req.method !== 'GET') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'Cross-site request blocked.');
      }
      const m = route.re.exec(url.pathname);
      const params = {};
      route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      const body = await readBody(req);
      const user = sessionUser(req);
      if (route.needAuth && !user) throw new HttpError(401, 'Please sign in.');
      const out = await route.fn({ req, res, body, params, user, secure, who, optional: url.searchParams.get('optional') === '1' });
      if (Array.isArray(out) && typeof out[0] === 'number') send(out[0], out[1]); else send(200, out);
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.message });
      log('[error]', e);
      send(500, { error: 'Something went wrong on the server.' });
    }
  }

  return { handle, closeWeekCore, firstPlanCore, createUserCore, st };
}

module.exports = { createApi, HttpError };
