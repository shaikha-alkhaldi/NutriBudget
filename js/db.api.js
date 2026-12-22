/* =========================================================
   NutriBudget — data layer (SERVER ADAPTER)

   Same API as js/db.js (the localStorage demo adapter), but every
   call goes to the local Node server with fetch. The session lives
   in an HttpOnly cookie, so the uid arguments are only kept for
   compatibility: the server always uses the signed-in user.
   ========================================================= */

const DB = (() => {
  /* Full-page loader: shown by guard(), removed once the page has finished its first round of requests */
  let loader = null, inflight = 0, loaderTimer = null;
  function showLoader() {
    if (loader || !document.body) return;
    loader = document.createElement('div');
    loader.className = 'page-loader';
    loader.setAttribute('role', 'status');
    loader.innerHTML = '<i></i><span>Loading your plan...</span>';
    document.body.appendChild(loader);
    setTimeout(hideLoader, 8000); // never trap the user behind it
  }
  function hideLoader() {
    if (!loader) return;
    const l = loader; loader = null;
    l.classList.add('out'); setTimeout(() => l.remove(), 140);
  }
  function settle() { // hide shortly after the last request ends, once the page has had time to render
    clearTimeout(loaderTimer);
    if (loader && inflight === 0) loaderTimer = setTimeout(() => { if (inflight === 0) hideLoader(); }, 60);
  }

  async function api(method, path, body) {
    let res;
    inflight++;
    try {
      res = await fetch('/api' + path, {
        method, credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (e) {
      inflight--; settle();
      throw new Error('Cannot reach the server. Is NutriBudget running?');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    inflight--; settle();
    if (!res.ok) {
      const err = new Error((data && data.error) || 'Something went wrong. Please try again.');
      err.status = res.status;
      throw err;
    }
    return data;
  }
  /* GET that returns null when the row does not exist. ?optional=1 makes the server answer 200 null
     instead of 404, which keeps the browser console free of "Failed to load resource" errors. */
  async function getOrNull(path) {
    try { return await api('GET', path + '?optional=1'); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }

  const auth = {
    async current() {
      // nb_auth is only a hint set by the server; the session cookie itself is HttpOnly
      if (!/(?:^|;\s*)nb_auth=1/.test(document.cookie)) return null;
      try { return (await api('GET', '/auth/me')).user; }
      catch (e) { if (e.status === 401) return null; throw e; }
    },
    async signUp({ name, email, password }) { return (await api('POST', '/auth/signup', { name, email, password })).user; },
    async signIn({ email, password }) { return (await api('POST', '/auth/signin', { email, password })).user; },
    async signInWithGoogle() { throw new Error('Google sign-in is not available in this version.'); },
    async signOut() { await api('POST', '/auth/signout', {}); return true; },
    async resetPassword(email) { await api('POST', '/auth/reset', { email }); return true; },
    async deleteAccount() { await api('DELETE', '/account'); return true; }
  };

  /* The server already migrates; this also covers a profile cached from an older build.
     Old profiles ({dinners}) read as {mealTypes: ['dinner'], days} (pure rule in js/planner.js). */
  const migrate = p => (p && typeof Planner !== 'undefined' ? Planner.migrateProfile(p) : p);

  const profile = {
    async get() {
      try { return migrate(await api('GET', '/profile')); }
      catch (e) { if (e.status === 401) return null; throw e; }
    },
    async save(uid, patch) { return migrate(await api('PUT', '/profile', patch)); }
  };

  const plans = {
    get: (uid, weekId) => getOrNull('/plans/' + encodeURIComponent(weekId)),
    save: (uid, weekId, plan) => api('PUT', '/plans/' + encodeURIComponent(weekId), plan),
    history: () => api('GET', '/plans')
  };
  const lists = {
    get: (uid, weekId) => getOrNull('/lists/' + encodeURIComponent(weekId)),
    save: (uid, weekId, list) => api('PUT', '/lists/' + encodeURIComponent(weekId), list)
  };

  const rewards = {
    log: () => api('GET', '/rewards/log'),
    week: (uid, weekId) => getOrNull('/rewards/weeks/' + encodeURIComponent(weekId)),
    /* The budget argument is ignored on purpose: the server computes it from the stored profile. */
    closeWeek: (uid, weekId, actualSpend) => api('POST', '/rewards/close-week', { weekId, actualSpend }),
    async firstPlanBonus() { return (await api('POST', '/rewards/first-plan', {})).awarded; }
  };

  /* Redirects to auth.html if signed out, to onboarding.html if not onboarded. Returns { user, profile }. */
  async function guard({ requireOnboarded = true } = {}) {
    showLoader();
    const user = await auth.current();
    if (!user) { location.href = 'auth.html'; return new Promise(() => {}); }
    const p = await profile.get(user.uid);
    if (requireOnboarded && (!p || !p.onboarded)) { location.href = 'onboarding.html'; return new Promise(() => {}); }
    return { user, profile: p };
  }

  return { auth, profile, plans, lists, rewards, guard, isDemo: false, features: { google: false } };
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
