/* =========================================================
   NutriBudget: phone layout behaviour (768px wide and below)

   Adds the floating dock, bottom sheets and the four phone screens
   on app.html. Every action goes through the page's existing logic
   (window.NBApp, exposed by app.html) and the existing DB adapter,
   so the data layer, API and planner are unchanged.
   Above 768px nothing here is visible and nothing is rendered.
   ========================================================= */

(function () {
  const MQ = window.matchMedia('(max-width: 768px)');
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Solid bars preference (applies on every page that loads this file) ---------- */
  const isSolid = () => { try { return localStorage.getItem('nb_glass') === 'solid'; } catch (e) { return false; } };
  function setSolid(on) {
    try { on ? localStorage.setItem('nb_glass', 'solid') : localStorage.removeItem('nb_glass'); } catch (e) { /* private mode */ }
    if (on) document.documentElement.setAttribute('data-glass', 'solid');
    else document.documentElement.removeAttribute('data-glass');
  }
  setSolid(isSolid());

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const fmt3 = n => (Math.round(n * 1000) / 1000).toFixed(3);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  const ICONS = {
    plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
    rewards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'
  };
  const TABS = [['plan', 'Week'], ['list', 'List'], ['rewards', 'Rewards'], ['settings', 'Me']];

  let A = null;            // window.NBApp once app.html is ready
  let current = 'plan';    // active view

  if (window.NBApp) init(); else document.addEventListener('nb:ready', init, { once: true });

  function init() {
    A = window.NBApp;
    buildShell();
    current = (TABS.find(t => document.getElementById('view-' + t[0]).classList.contains('active')) || TABS[0])[0];
    document.addEventListener('nb:render', render);
    document.addEventListener('nb:view', e => onView(e.detail));
    MQ.addEventListener('change', () => { render(); onView(current); });
    render();
    onView(current);
  }

  /* =========================================================
     Shell: one container per view, the dock and the list summary bar
     ========================================================= */
  function buildShell() {
    for (const [v] of TABS) {
      const s = document.createElement('div');
      s.className = 'm-screen';
      s.id = 'm-' + v;
      document.getElementById('view-' + v).prepend(s);
    }

    const dock = document.createElement('nav');
    dock.className = 'm-dock';
    dock.setAttribute('aria-label', 'Main');
    dock.innerHTML = `<div class="m-tabs glass" role="tablist">
        <i class="m-lens" aria-hidden="true"></i>
        ${TABS.map(([v, label]) => `<button class="m-tab" role="tab" type="button" aria-selected="false" aria-controls="view-${v}" data-m-tab="${v}">${ICONS[v]}<span>${label}</span>${v === 'list' ? '<em class="m-badge" hidden></em>' : ''}</button>`).join('')}
      </div>
      <button class="m-plus glass" type="button" aria-label="Quick actions" aria-haspopup="dialog"><i>${ICONS.plus}</i></button>`;
    document.body.appendChild(dock);

    const sum = document.createElement('div');
    sum.className = 'm-sum glass';
    sum.setAttribute('aria-live', 'polite');
    document.body.appendChild(sum);

    dock.addEventListener('click', e => {
      const t = e.target.closest('[data-m-tab]');
      if (t) { A.go(t.dataset.mTab); return; }
      if (e.target.closest('.m-plus')) openQuick();
    });
    new ResizeObserver(moveLens).observe($('.m-tabs'));

    // Bar shrinks when scrolling down and comes back when scrolling up
    let last = window.scrollY;
    addEventListener('scroll', () => {
      if (!MQ.matches) return;
      const y = window.scrollY;
      if (y > last + 2 && y > 40) dock.classList.add('min');
      else if (y < last - 2) dock.classList.remove('min');
      last = y;
    }, { passive: true });

    // Avatar buttons in the screen headers go to Me
    document.addEventListener('click', e => {
      if (e.target.closest('[data-m-me]')) A.go('settings');
    });

    setupSheets();
  }

  function onView(v) {
    current = v;
    $$('.m-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mTab === v)));
    $('.m-dock').classList.remove('min');
    $('.app-main').classList.toggle('on-list', v === 'list');
    $('.m-sum').classList.toggle('on', v === 'list');
    moveLens();
  }

  function moveLens() {
    const b = $(`.m-tab[data-m-tab="${current}"]`), lens = $('.m-lens');
    if (!b || !lens || !b.offsetWidth) return;
    lens.style.width = b.offsetWidth + 'px';
    lens.style.transform = `translateX(${b.offsetLeft}px)`;
  }

  /* =========================================================
     Rendering (phone only)
     ========================================================= */
  let cat = 'All';         // grocery category filter
  let logCache = null;     // rewards history

  function render() {
    if (!MQ.matches || !A) return;
    renderWeek();
    renderList();
    renderRewards();
    renderMe();
    renderBadge();
    moveLens();
  }

  function renderBadge() {
    const items = A.list.items || [];
    const left = items.filter(i => !i.checked).length;
    const badge = $('.m-badge');
    badge.textContent = left;
    badge.hidden = left === 0;
    const tab = $('.m-tab[data-m-tab="list"]');
    tab.setAttribute('aria-label', left ? `List, ${left} items not picked up` : 'List');
  }

  function header(eyebrow, title, extra) {
    return `<div class="m-top"><div>${eyebrow ? `<div class="m-eyebrow">${eyebrow}</div>` : ''}<h1 class="m-title">${title}</h1></div>${extra || ''}</div>`;
  }
  const avatarBtn = () => `<button class="m-avatar" type="button" data-m-me aria-label="Me">${esc((A.user.name || A.user.email)[0].toUpperCase())}</button>`;
  const recipe = id => RECIPES.find(r => r.id === id);
  const storeName = id => (STORES.find(s => s.id === id) || {}).name || id;

  /* "7 to 13 Dec · Week 50" */
  function weekEyebrow() {
    const d = new Date(), day = d.getDay() || 7;
    const mon = new Date(d); mon.setDate(d.getDate() - day + 1);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    const m = x => x.toLocaleDateString('en-GB', { month: 'short' });
    const range = m(mon) === m(sun) ? `${mon.getDate()} to ${sun.getDate()} ${m(sun)}` : `${mon.getDate()} ${m(mon)} to ${sun.getDate()} ${m(sun)}`;
    return range + ' · Week ' + parseInt(A.wk.split('-W')[1], 10);
  }

  /* ---------- Week ---------- */
  function renderWeek() {
    const { plan, profile, list } = A;
    const budget = Planner.weeklyBudget(profile), total = list.total, h = profile.household;
    const people = h.adults + h.kids;
    const over = total > budget;
    const ORDER = Planner.MEAL_TYPE_ORDER;
    const singleType = new Set(plan.meals.map(m => m.mealType)).size === 1;
    const card = i => {
      const m = plan.meals[i], r = Planner.mealInfo(m), t = m.mealType || 'dinner', tl = Planner.typeLabel(t);
      const dayName = Planner.DAY_NAMES[Planner.DAYS.indexOf(m.day)] || m.day;
      return `<div class="m-swipe"><div class="act" aria-hidden="true">Make it<br>cheaper</div>
        <div class="m-meal" data-i="${i}" role="button" tabindex="0" aria-label="${esc(dayName + ' ' + tl.toLowerCase() + ': ' + r.name + ', ' + Planner.fmt(m.cost) + (r.ready ? ', ready meal at home' : '') + '. Open recipe')}">
          <div class="m-thumb ${t === 'lunch' || (singleType && i % 2) ? 'g' : ''}" aria-hidden="true">${r.emoji}</div>
          <div><div class="d mt-${t}">${tl}</div><div class="n">${esc(r.name)}</div><div class="m">${r.ready ? '<em class="m-home">Ready meal · At home</em>' : r.minutes + ' min'}</div></div>
          <div class="r"><span class="c">${fmt3(m.cost)}</span><button class="m-mini" type="button" data-m-change="${i}" aria-haspopup="dialog" aria-label="Change ${esc(dayName)}'s ${tl.toLowerCase()}">Change</button></div>
        </div></div>`;
    };
    const days = Planner.DAYS.filter(d => plan.meals.some(m => m.day === d));
    const meals = days.map(d => {
      const idx = plan.meals.map((m, i) => i).filter(i => plan.meals[i].day === d)
        .sort((a, b) => ORDER.indexOf(plan.meals[a].mealType) - ORDER.indexOf(plan.meals[b].mealType));
      return `<div class="m-day-h"><h3>${Planner.DAY_NAMES[Planner.DAYS.indexOf(d)]}</h3><span>${plural(idx.length, 'meal')}</span></div>
        <div class="m-list">${idx.map(card).join('')}</div>`;
    }).join('');
    const mealsLine = Planner.describeMeals(Planner.mealTypesOf(profile), Planner.daysOf(profile)).split(' = ')[0];
    $('#m-plan').innerHTML = header(weekEyebrow(), 'This week', avatarBtn()) + `
      <div class="m-hero">
        <div class="row"><div><div class="lbl">Weekly budget</div><div class="amt">${Planner.fmt(budget)}</div></div><span class="ppl">${people} ${people === 1 ? 'person' : 'people'}</span></div>
        <div class="m-bar ${over ? 'over' : ''}" role="progressbar" aria-label="Planned so far" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(100, budget ? total / budget * 100 : 0))}"><span style="transform:scaleX(${Math.min(1, budget ? total / budget : 0)})"></span></div>
        <div class="sub"><span>Planned <b>${fmt3(total)}</b></span>${over
          ? `<span class="warn">${fmt3(total - budget)} over budget</span>`
          : `<span><b>${fmt3(budget - total)}</b> left</span>`}</div>
        <div class="meals"><b>${plural(plan.meals.length, 'meal')}</b> · ${esc(mealsLine.charAt(0).toLowerCase() + mealsLine.slice(1))}</div>
      </div>
      ${plan.meals.length
        ? `${meals}<p class="m-hint">Swipe a meal left to make it cheaper</p>`
        : `<div class="m-empty"><h3>No meals match your settings</h3><p>Loosen your allergies or skipped items in Me.</p></div>`}`;
    bindSwipes();
  }

  function bindSwipes() {
    $$('#m-plan .m-meal').forEach(el => {
      const wrap = el.parentNode, i = +el.dataset.i;
      let x0 = null, y0 = 0, dx = 0, horizontal = false, dragged = false;
      el.addEventListener('pointerdown', e => {
        dragged = false;
        if (e.target.closest('button') || e.button > 0) return;
        x0 = e.clientX; y0 = e.clientY; dx = 0; horizontal = false;
      });
      el.addEventListener('pointermove', e => {
        if (x0 === null) return;
        const mx = e.clientX - x0, my = e.clientY - y0;
        if (!horizontal) {
          if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { x0 = null; return; }   // vertical scroll wins
          if (Math.abs(mx) > 6) { horizontal = true; el.classList.add('drag'); wrap.classList.add('dragging'); try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
        }
        if (horizontal) { dx = Math.min(0, Math.max(-130, mx)); el.style.transform = `translateX(${dx}px)`; }
      });
      const end = () => {
        if (x0 === null) return;
        x0 = null;
        el.classList.remove('drag'); wrap.classList.remove('dragging'); el.style.transform = '';
        dragged = horizontal;
        if (horizontal && dx < -90) applySwap(i, 'cheaper');
      };
      // Open the recipe on the real click, not on pointerup: iOS Safari sends its click after the
      // sheet is already open, where it would land on the backdrop and close the sheet at once.
      el.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        if (dragged) { dragged = false; return; }
        openRecipe(i);
      });
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', () => { x0 = null; el.classList.remove('drag'); wrap.classList.remove('dragging'); el.style.transform = ''; });
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRecipe(i); } });
    });
  }

  /* the page's own recipe dialog */
  function openRecipe(i) { const t = document.querySelector(`#meals [data-open="${i}"]`); if (t) t.click(); }

  const NO_OPTION = { cheaper: 'cheaper', healthier: 'healthier', faster: 'faster', new: 'other' };
  async function applySwap(i, mode, next) {
    next = next || Planner.swap(A.plan, i, mode, A.profile);
    if (!next) { toast('No ' + NO_OPTION[mode] + ' option fits your settings.'); return; }
    const saved = A.plan.meals[i].cost - next.meals[i].cost;
    await A.savePlan(next);
    toast(mode === 'cheaper' && saved > 0 ? `Saved about ${fmt3(saved)} BHD. Your list is updated too.` : 'Meal updated. Your list is updated too.');
  }

  /* Change sheet: shows what each option would pick */
  function openChange(i) {
    const m = A.plan.meals[i], r = Planner.mealInfo(m);
    const what = (Planner.DAY_NAMES[Planner.DAYS.indexOf(m.day)] || m.day) + "'s " + Planner.typeLabel(m.mealType).toLowerCase();
    const modes = [['cheaper', '💰', 'Make it cheaper'], ['healthier', '🥦', 'Make it healthier'], ['faster', '⏱️', 'Make it faster'], ['new', '🔄', 'Something new']];
    const picks = {};
    const rows = modes.map(([mode, ic, label]) => {
      const next = Planner.swap(A.plan, i, mode, A.profile);
      picks[mode] = next;
      const nr = next && Planner.mealInfo(next.meals[i]);
      let small = 'Nothing fits your settings', delta = '';
      if (nr) {
        small = esc(nr.name);
        if (mode === 'cheaper') delta = `<span class="delta">−${fmt3(m.cost - next.meals[i].cost)}</span>`;
        if (mode === 'healthier') small += ' · Healthier pick';
        if (mode === 'faster') small += ` · ${nr.minutes} min`;
      }
      return `<button class="m-opt" type="button" data-m-swap="${mode}"><span class="ic" aria-hidden="true">${ic}</span><span><b>${label}</b><small>${small}</small></span>${delta}</button>`;
    }).join('');
    openSheet(sheetHead(`Change ${what}`, `${esc(r.name)} · ${Planner.fmt(m.cost)}`) + `<div class="m-sb">${rows}</div>`);
    sheet().onclick = async e => {
      const b = e.target.closest('[data-m-swap]');
      if (!b) return;
      sheet().onclick = null;
      closeSheet();
      await applySwap(i, b.dataset.mSwap, picks[b.dataset.mSwap]);
    };
  }

  document.addEventListener('click', e => {
    const c = e.target.closest('[data-m-change]');
    if (c) { e.stopPropagation(); openChange(+c.dataset.mChange); }
  });

  /* ---------- List ---------- */
  function renderList() {
    const { list, profile } = A;
    const cats = CATEGORIES.filter(c => list.items.some(i => i.category === c));
    if (cat !== 'All' && !cats.includes(cat)) cat = 'All';
    const show = cats.filter(c => cat === 'All' || cat === c);
    const done = list.items.filter(i => i.checked).length;
    $('#m-list').innerHTML = header(list.items.length + ' items', 'Grocery list',
      `<button class="m-store glass" type="button" data-m-store aria-haspopup="dialog" aria-label="Store: ${esc(storeName(profile.store))}. Change store">${esc(storeName(profile.store))} ${ICONS.chevron}</button>`) +
      (list.items.length ? `
      <div class="m-chips" role="group" aria-label="Filter by category">${['All', ...cats].map(c => `<button class="m-chip" type="button" aria-pressed="${c === cat}" data-m-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      ${show.map(c => `<div class="m-group"><h4>${esc(c)}</h4><div class="m-card">${list.items.filter(i => i.category === c).map(it => `
        <button class="m-item" type="button" role="checkbox" aria-checked="${!!it.checked}" data-m-item="${esc(it.id)}">
          <i class="m-box" aria-hidden="true"></i>
          <span class="n">${esc(it.name)}${it.inPantry ? '<em class="m-home">At home</em>' : ''}<span class="q">${esc(it.packLabel)}</span></span>
          <span class="p">${it.inPantry ? '0.000' : it.cost.toFixed(3)}</span>
        </button>`).join('')}</div></div>`).join('')}`
      : `<div class="m-empty"><h3>Your list is empty</h3><p>Build a plan to get a grocery list.</p></div>`);
    $('.m-sum').innerHTML = `<span>Total<b>${Planner.fmt(list.total)}</b></span><span style="text-align:right">Picked up<b>${done} of ${list.items.length}</b></span>`;
  }

  document.addEventListener('click', e => {
    const it = e.target.closest('[data-m-item]');
    if (it) {
      // tick through the page's own checkbox so it saves exactly like desktop
      const box = document.querySelector(`#groups input[data-id="${CSS.escape(it.dataset.mItem)}"]`);
      if (box) { it.setAttribute('aria-checked', String(!box.checked)); box.click(); }
      return;
    }
    const c = e.target.closest('[data-m-cat]');
    if (c) { cat = c.dataset.mCat; renderList(); return; }
    if (e.target.closest('[data-m-store]')) openStore();
  });

  function openStore() {
    const cur = A.profile.store;
    openSheet(sheetHead('Where are you shopping?') + `<div class="m-sb">${STORES.map(s => `
      <button class="m-opt" type="button" data-m-pick-store="${s.id}" style="min-height:54px" ${s.id === cur ? 'aria-current="true"' : ''}><span><b>${esc(s.name)}</b></span>${s.id === cur ? '<span class="delta">Current</span>' : ''}</button>`).join('')}</div>`);
    sheet().onclick = e => {
      const b = e.target.closest('[data-m-pick-store]');
      if (!b) return;
      sheet().onclick = null;
      closeSheet();
      if (b.dataset.mPickStore === A.profile.store) return;
      const sel = document.getElementById('listStore');   // the page's own store switch
      sel.value = b.dataset.mPickStore;
      sel.dispatchEvent(new Event('change'));
    };
  }

  /* ---------- Rewards ---------- */
  function renderRewards() {
    const pts = A.profile.points || 0, lvl = Planner.level(pts);
    const unlocked = COUPONS.filter(c => lvl >= c.level).length;
    $('#m-rewards').innerHTML = header('Small wins add up', 'Rewards', avatarBtn()) + `
      <div class="m-pts">
        <div class="row" style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><div class="m-eyebrow">Your savings streak</div><div class="big">${pts} points</div></div><span class="lv">Level ${lvl}</span></div>
        <div class="m-bar" role="progressbar" aria-label="Progress to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Planner.levelProgress(pts) * 100)}"><span style="transform:scaleX(${Planner.levelProgress(pts)})"></span></div>
        <div class="next">${LEVEL_SIZE - pts % LEVEL_SIZE} points to Level ${lvl + 1}.</div>
      </div>
      <div class="m-sh"><h3>Coupons</h3><span>${unlocked} unlocked</span></div>
      <div class="m-coupons">${COUPONS.map(c => lvl >= c.level
        ? `<div class="m-coupon"><span style="color:var(--g700)">Unlocked · Level ${c.level}</span><b>${esc(c.title)}</b><span class="note">${esc(c.note)}</span></div>`
        : `<div class="m-coupon lock"><span>Level ${c.level}</span><b>${esc(c.title)}</b><span class="note">${(c.level - 1) * LEVEL_SIZE - pts} points to go</span></div>`).join('')}</div>
      <div class="m-sh"><h3>History</h3><span>Latest first</span></div>
      <div class="m-card m-log" id="m-log">${logHtml()}</div>`;
    DB.rewards.log(A.user.uid).then(log => {
      logCache = log;
      const el = document.getElementById('m-log');
      if (el) el.innerHTML = logHtml();
    }).catch(() => {});
  }
  function logHtml() {
    if (!logCache) return '<div class="row"><span class="m-eyebrow">Loading...</span></div>';
    if (!logCache.length) return '<div class="row"><span>No points yet. Close your first week to start earning.</span></div>';
    return logCache.map(l => `<div class="row"><span>${esc(l.reason)}<small>${l.weekId ? 'Week ' + parseInt(l.weekId.split('-W')[1], 10) + ', ' + l.weekId.slice(0, 4) : new Date(l.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</small></span><b>+${l.amount}</b></div>`).join('');
  }

  /* ---------- Me ---------- */
  const DIETS = { anything: 'Anything', pescatarian: 'Pescatarian', vegetarian: 'Vegetarian' };
  function renderMe() {
    const u = A.user, p = A.profile, h = p.household, pr = p.preferences;
    const allergies = pr.allergies.map(a => (ALLERGENS.find(x => x.id === a) || { label: a }).label).join(', ') || 'None';
    const rows = [
      ['budget', 'Budget', `${fmt3(p.budget.amount)} ${p.budget.period}`],
      ['household', 'Household', `${plural(h.adults, 'adult')}, ${h.kids === 1 ? '1 kid' : h.kids + ' kids'}`],
      ['meals', 'Meals to plan', plural(Planner.mealsCount(p), 'meal') + ' a week'],
      ['diet', 'How I eat', DIETS[pr.diet]],
      ['allergies', 'Allergies', allergies],
      ['dislikes', 'Skip these', (pr.dislikes || []).join(', ') || 'None'],
      ['store', 'Store', storeName(p.store)],
      ['pantry', 'At home', plural(p.pantry.length, 'item')]
    ];
    $('#m-settings').innerHTML = header('', 'Me') + `
      <div class="m-me"><span class="m-avatar" aria-hidden="true">${esc((u.name || u.email)[0].toUpperCase())}</span><div><b>${esc(u.name)}</b><span>${esc(u.email)}</span></div></div>
      <div class="m-sh"><h3>My plan</h3></div>
      <div class="m-card">${rows.map(([k, label, val]) => `<button class="m-set" type="button" data-m-edit="${k}" aria-haspopup="dialog">${label}<span><em>${esc(val)}</em></span></button>`).join('')}</div>
      <div class="m-sh"><h3>App</h3></div>
      <div class="m-card">
        <div class="m-set">Solid bars<button class="m-switch" type="button" role="switch" aria-checked="${isSolid()}" aria-label="Solid bars" data-m-solid></button></div>
        <button class="m-set" type="button" data-m-signout>Sign out<span></span></button>
        <button class="m-set danger" type="button" data-m-delete aria-haspopup="dialog">Delete account<span></span></button>
      </div>`;
  }

  document.addEventListener('click', e => {
    const sw = e.target.closest('[data-m-solid]');
    if (sw) { const on = sw.getAttribute('aria-checked') !== 'true'; setSolid(on); sw.setAttribute('aria-checked', String(on)); return; }
    if (e.target.closest('[data-m-signout]')) { document.getElementById('signOut2').click(); return; }
    if (e.target.closest('[data-m-delete]')) { document.getElementById('delAcc').click(); return; }
    const ed = e.target.closest('[data-m-edit]');
    if (ed) openEdit(ed.dataset.mEdit);
  });

  /* Each Me row opens a sheet holding the page's own settings controls */
  const EDITS = {
    budget: { title: 'Budget', ids: ['sPeriod', 'sAmount'], rebuild: true },
    household: { title: 'Household and meals', steppers: ['adults', 'kids'], nodes: ['sMeals'], rebuild: true },
    meals: { title: 'Household and meals', steppers: ['adults', 'kids'], nodes: ['sMeals'], rebuild: true },
    diet: { title: 'How I eat', ids: ['sDiet'], rebuild: true },
    allergies: { title: 'Allergies', ids: ['sAllergies'], rebuild: true },
    dislikes: { title: 'Skip these', sub: 'Meals with these words are left out', ids: ['sDislikes'], rebuild: true },
    pantry: { title: 'At home', sub: 'These stay off your list and cost nothing', ids: ['sPantry'], rebuild: true }
  };
  function openEdit(kind) {
    if (kind === 'store') { openStore(); return; }
    const cfg = EDITS[kind];
    A.renderSettings();   // start from the saved profile
    const nodes = (cfg.ids || []).map(id => document.getElementById(id).closest('.field'))
      .concat((cfg.steppers || []).map(k => document.querySelector(`#view-settings .stepper[data-key="${k}"]`).closest('.field-row')))
      .concat((cfg.nodes || []).map(id => document.getElementById(id)));
    let saved = false;
    openSheet(sheetHead(cfg.title, cfg.sub) + `<div class="m-sb" id="m-edit"></div>
      <div class="m-actions">
        <button class="m-btn" type="button" data-m-save="0">Save</button>
        ${cfg.rebuild ? '<button class="m-btn ghost" type="button" data-m-save="1">Save and rebuild this week</button>' : ''}
        <button class="m-btn ghost" type="button" data-m-close>Cancel</button>
      </div>`, () => { if (!saved) A.renderSettings(); });
    const box = document.getElementById('m-edit');
    moveIn(nodes.concat(document.getElementById('sErr')), box);
    // the labels say "Amount (BHD)" etc. already; budget label is enough
    sheet().onclick = async e => {
      const b = e.target.closest('[data-m-save]');
      if (!b) return;
      b.disabled = true;
      await A.saveSettings(b.dataset.mSave === '1');
      b.disabled = false;
      if (document.getElementById('sErr').textContent) return;   // keep the sheet open to show the message
      saved = true;
      closeSheet();
    };
  }

  /* ---------- + Quick actions ---------- */
  function openQuick() {
    openSheet(sheetHead('Quick actions') + `<div class="m-sb">
      <button class="m-opt" type="button" data-m-q="new"><span class="ic" aria-hidden="true">✨</span><span><b>New plan for this week</b><small>Replace all ${plural(A.plan.meals.length, 'meal')}</small></span></button>
      <button class="m-opt" type="button" data-m-q="spent"><span class="ic" aria-hidden="true">🧾</span><span><b>Log what I spent</b><small>Close the week and earn points</small></span></button>
      <button class="m-opt" type="button" data-m-q="store"><span class="ic" aria-hidden="true">🛒</span><span><b>Change store</b><small>${esc(storeName(A.profile.store))}</small></span></button>
      <button class="m-opt" type="button" data-m-q="pantry"><span class="ic" aria-hidden="true">🏠</span><span><b>I already have...</b><small>Leave items off the list</small></span></button>
    </div>`);
    sheet().onclick = async e => {
      const b = e.target.closest('[data-m-q]');
      if (!b) return;
      sheet().onclick = null;
      const q = b.dataset.mQ;
      if (q === 'new') { document.getElementById('regen').click(); return; }   // the page's confirm, shown as a sheet
      if (q === 'store') { openStore(); return; }
      if (q === 'pantry') { openEdit('pantry'); return; }
      if (q === 'spent') {
        const w = await DB.rewards.week(A.user.uid, A.wk);
        if (!w) { A.openClose(); return; }
        openSheet(sheetHead('This week is closed') + `<div class="m-sb">
          <p class="m-result">You spent <b>${Planner.fmt(w.actualSpend)}</b> of ${Planner.fmt(w.budget)}.</p>
          <p class="m-result">${w.onBudget ? 'Nice work, you stayed on budget.' : 'A little over this time. Next week is a fresh start.'}</p>
          <div class="m-actions"><button class="m-btn" type="button" data-m-close>OK</button></div></div>`);
      }
    };
  }

  /* =========================================================
     Bottom sheets: the existing #modal, restyled by mobile.css.
     Grab handle, drag down to close, focus moves in and back.
     ========================================================= */
  let opener = null, moved = [], onDismiss = null, lastTapped = null;
  // iOS Safari does not focus buttons on tap, so remember the last control touched as the opener
  document.addEventListener('pointerdown', e => { lastTapped = e.target.closest('button, [role=button], a, [tabindex]'); }, true);
  const modalBg = () => document.getElementById('modal');
  const sheet = () => document.getElementById('modalBody');

  function setupSheets() {
    const bg = modalBg(), body = sheet();
    body.setAttribute('role', 'dialog');
    body.setAttribute('aria-modal', 'true');
    body.setAttribute('tabindex', '-1');
    // Every time the page opens or closes the modal (its own dialogs or ours)
    new MutationObserver(() => {
      const open = bg.classList.contains('open');
      if (open && !bg._wasOpen) onOpen();
      if (!open && bg._wasOpen) onClose();
      bg._wasOpen = open;
    }).observe(bg, { attributes: true, attributeFilter: ['class'] });
    // The page replaces the sheet content on every open: keep the handle in place
    new MutationObserver(() => { if (bg.classList.contains('open')) addGrab(); }).observe(body, { childList: true });
    body.addEventListener('click', e => { if (e.target.closest('[data-m-close]')) closeSheet(); });
  }

  function onOpen() {
    if (!MQ.matches) return;
    const a = document.activeElement;
    opener = a && a !== document.body && !sheet().contains(a) ? a : lastTapped && !sheet().contains(lastTapped) ? lastTapped : null;
    addGrab();
    const h = $('h3', sheet());
    if (h) { h.id = h.id || 'm-sheet-title'; sheet().setAttribute('aria-labelledby', h.id); }
    setTimeout(() => { if (modalBg().classList.contains('open') && !sheet().contains(document.activeElement)) sheet().focus({ preventScroll: true }); }, 30);
  }
  function onClose() {
    restoreMoved();
    sheet().onclick = null;
    const fn = onDismiss; onDismiss = null;
    if (fn) fn();
    sheet().style.transform = '';
    if (MQ.matches && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
  }

  function addGrab() {
    const body = sheet();
    if (body.firstElementChild && body.firstElementChild.classList.contains('m-grab')) return;
    const g = document.createElement('button');
    g.type = 'button';
    g.className = 'm-grab';
    g.setAttribute('aria-label', 'Close');
    g.innerHTML = '<i></i>';
    body.prepend(g);
    let y0 = null, dy = 0;
    g.addEventListener('click', () => { if (dy < 4) closeSheet(); });
    g.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; body.classList.add('drag'); g.setPointerCapture(e.pointerId); });
    g.addEventListener('pointermove', e => {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      body.style.transform = `translateY(${dy}px)`;
    });
    const end = () => {
      if (y0 === null) return;
      y0 = null; body.classList.remove('drag');
      if (dy > 90) closeSheet(); else body.style.transform = '';
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
  }

  function openSheet(html, dismiss) {
    restoreMoved();
    onDismiss = null;
    sheet().onclick = null;
    const bg = modalBg();
    sheet().innerHTML = html;
    if (bg.classList.contains('open')) { addGrab(); setTimeout(() => sheet().focus({ preventScroll: true }), 30); }
    else bg.classList.add('open');
    onDismiss = dismiss || null;
  }
  function closeSheet() { modalBg().classList.remove('open'); }

  /* Move existing settings controls into the sheet, and back when it closes */
  function moveIn(nodes, target) {
    for (const n of nodes) {
      const mark = document.createComment('m-placeholder');
      n.parentNode.insertBefore(mark, n);
      moved.push([n, mark]);
      target.appendChild(n);
    }
  }
  function restoreMoved() {
    for (const [n, mark] of moved) mark.replaceWith(n);
    moved = [];
  }

  function sheetHead(title, sub) {
    return `<div class="m-shd"><h3>${title}${sub ? `<p>${sub}</p>` : ''}</h3><button class="m-x" type="button" data-m-close aria-label="Close">${ICONS.x}</button></div>`;
  }

  /* exposed for the next step and for tests */
  window.NBMobile = { openSheet, closeSheet, render };
})();
