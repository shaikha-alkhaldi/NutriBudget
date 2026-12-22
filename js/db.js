/* =========================================================
   NutriBudget — data layer (DEMO ADAPTER, localStorage)

   This is the ONLY file that knows where data is stored.
   Every page talks to window.DB through the async API below.

   Replace this file with js/db.firebase.js that
   exposes the exact same API, backed by Firebase Auth + Firestore.
   See PROJECT-PLAN.md, Phase 2. Do not change the method names or the
   shapes of the objects they return.

   WARNING: demo only. Passwords are kept in this browser's
   localStorage in plain text. Never ship this adapter.
   ========================================================= */

const DB = (() => {
  const KEY = 'nutribudget_demo_v1';
  const wait = (v) => new Promise(res => setTimeout(() => res(v), 120));

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function write(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage full or blocked */ }
  }
  function state() {
    const s = read();
    s.users = s.users || {};        // email -> { uid, name, email, password, provider }
    s.profiles = s.profiles || {};  // uid -> profile
    s.plans = s.plans || {};        // uid -> { weekId: plan }
    s.lists = s.lists || {};        // uid -> { weekId: list }
    s.points = s.points || {};      // uid -> [ { amount, reason, at } ]
    s.weeks = s.weeks || {};        // uid -> { weekId: { actualSpend, onBudget, closedAt } }
    return s;
  }
  const uid = () => 'u_' + Math.random().toString(36).slice(2, 10);
  const fail = (code, message) => { const e = new Error(message); e.code = code; throw e; };

  /* ---------------- Auth ---------------- */
  const auth = {
    /* returns { uid, name, email } or null */
    async current() {
      const s = state();
      if (!s.session) return wait(null);
      const u = Object.values(s.users).find(x => x.uid === s.session);
      return wait(u ? { uid: u.uid, name: u.name, email: u.email } : null);
    },
    async signUp({ name, email, password }) {
      const s = state();
      email = (email || '').trim().toLowerCase();
      if (!name || !name.trim()) fail('auth/missing-name', 'Please enter your name.');
      if (!/^\S+@\S+\.\S+$/.test(email)) fail('auth/invalid-email', 'Please enter a valid email.');
      if (!password || password.length < 6) fail('auth/weak-password', 'Password must be at least 6 characters.');
      if (s.users[email]) fail('auth/email-already-in-use', 'An account with this email already exists.');
      const u = { uid: uid(), name: name.trim(), email, password, provider: 'password' };
      s.users[email] = u; s.session = u.uid;
      s.profiles[u.uid] = newProfile(u);
      write(s);
      return wait({ uid: u.uid, name: u.name, email: u.email });
    },
    async signIn({ email, password }) {
      const s = state();
      email = (email || '').trim().toLowerCase();
      const u = s.users[email];
      if (!u || u.password !== password) fail('auth/invalid-credential', 'Email or password is incorrect.');
      s.session = u.uid; write(s);
      return wait({ uid: u.uid, name: u.name, email: u.email });
    },
    /* Demo: creates/uses a fake Google user. Firebase: signInWithPopup(GoogleAuthProvider) */
    async signInWithGoogle() {
      const s = state();
      const email = 'demo.google@nutribudget.app';
      let u = s.users[email];
      if (!u) {
        u = { uid: uid(), name: 'Demo User', email, password: null, provider: 'google' };
        s.users[email] = u; s.profiles[u.uid] = newProfile(u);
      }
      s.session = u.uid; write(s);
      return wait({ uid: u.uid, name: u.name, email: u.email });
    },
    async signOut() { const s = state(); delete s.session; write(s); return wait(true); },
    async resetPassword(email) {
      email = (email || '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) fail('auth/invalid-email', 'Enter your email first.');
      return wait(true); // Firebase: sendPasswordResetEmail
    },
    async deleteAccount(id) {
      const s = state();
      const email = Object.keys(s.users).find(k => s.users[k].uid === id);
      if (email) delete s.users[email];
      delete s.profiles[id]; delete s.plans[id]; delete s.lists[id]; delete s.points[id]; delete s.weeks[id];
      delete s.session; write(s);
      return wait(true);
    }
  };

  function newProfile(u) {
    return {
      uid: u.uid, name: u.name, email: u.email, onboarded: false, createdAt: Date.now(),
      budget: { amount: 45, period: 'weekly', currency: 'BHD' },
      household: { adults: 2, kids: 0 },
      mealTypes: ['dinner'], days: 5,
      preferences: { diet: 'anything', allergies: [], dislikes: [] },
      store: 'carrefour',
      pantry: [],
      points: 0
    };
  }

  /* Old profiles ({dinners}) read as {mealTypes: ['dinner'], days} (pure rule in js/planner.js) */
  const migrate = p => (typeof Planner !== 'undefined' ? Planner.migrateProfile(p) : p);

  /* ---------------- Profile ---------------- */
  const profile = {
    async get(id) { const p = state().profiles[id]; return wait(p ? migrate(p) : null); },
    async save(id, patch) {
      const s = state();
      s.profiles[id] = migrate({ ...migrate(s.profiles[id] || {}), ...patch, updatedAt: Date.now() });
      write(s);
      return wait(s.profiles[id]);
    }
  };

  /* ---------------- Plans & lists ---------------- */
  const plans = {
    async get(id, weekId) { const s = state(); return wait((s.plans[id] || {})[weekId] || null); },
    async save(id, weekId, plan) {
      const s = state(); s.plans[id] = s.plans[id] || {}; s.plans[id][weekId] = plan; write(s); return wait(plan);
    },
    async history(id) {
      const s = state(); const p = s.plans[id] || {};
      return wait(Object.keys(p).sort().reverse().map(k => p[k]));
    }
  };
  const lists = {
    async get(id, weekId) { const s = state(); return wait((s.lists[id] || {})[weekId] || null); },
    async save(id, weekId, list) {
      const s = state(); s.lists[id] = s.lists[id] || {}; s.lists[id][weekId] = list; write(s); return wait(list);
    }
  };

  /* ---------------- Rewards ----------------
     In Firebase, awarding points must happen in a Cloud Function
     (users cannot write their own points). See PROJECT-PLAN.md. */
  const rewards = {
    async log(id) { const s = state(); return wait((s.points[id] || []).slice().reverse()); },
    async week(id, weekId) { const s = state(); return wait((s.weeks[id] || {})[weekId] || null); },
    /* Close a week: records actual spend and awards points once per week */
    async closeWeek(id, weekId, actualSpend, budget) {
      const s = state();
      s.weeks[id] = s.weeks[id] || {};
      if (s.weeks[id][weekId]) fail('rewards/already-closed', 'This week is already closed.');
      const onBudget = actualSpend <= budget;
      const awards = [];
      if (onBudget) awards.push({ amount: 50, reason: 'Week on budget' });
      if (actualSpend <= budget * 0.9) awards.push({ amount: 25, reason: 'Saved 10% or more' });
      // streak bonus: previous week also on budget
      const prevKeys = Object.keys(s.weeks[id]).sort();
      const prev = prevKeys.length ? s.weeks[id][prevKeys[prevKeys.length - 1]] : null;
      if (onBudget && prev && prev.onBudget) awards.push({ amount: 20, reason: 'Streak bonus' });
      s.weeks[id][weekId] = { actualSpend, budget, onBudget, closedAt: Date.now() };
      s.points[id] = s.points[id] || [];
      let total = 0;
      for (const a of awards) { s.points[id].push({ ...a, weekId, at: Date.now() }); total += a.amount; }
      s.profiles[id].points = (s.profiles[id].points || 0) + total;
      write(s);
      return wait({ onBudget, awarded: total, awards, points: s.profiles[id].points });
    },
    /* One-time bonus for the first plan */
    async firstPlanBonus(id) {
      const s = state();
      s.points[id] = s.points[id] || [];
      if (s.points[id].some(p => p.reason === 'First plan created')) return wait(0);
      s.points[id].push({ amount: 20, reason: 'First plan created', at: Date.now() });
      s.profiles[id].points = (s.profiles[id].points || 0) + 20;
      write(s);
      return wait(20);
    }
  };

  /* ---------------- Page guard ----------------
     Redirects to auth.html if signed out, to onboarding.html if not onboarded.
     Returns { user, profile }. */
  async function guard({ requireOnboarded = true } = {}) {
    const user = await auth.current();
    if (!user) { location.href = 'auth.html'; return new Promise(() => {}); }
    const p = await profile.get(user.uid);
    if (requireOnboarded && (!p || !p.onboarded)) { location.href = 'onboarding.html'; return new Promise(() => {}); }
    return { user, profile: p };
  }

  return { auth, profile, plans, lists, rewards, guard, isDemo: true };
})();

/* Small shared UI helpers used by all pages */
function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
