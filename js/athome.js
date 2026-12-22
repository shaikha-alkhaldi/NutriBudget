/* =========================================================
   NutriBudget: "What's already at home" picker
   Shared by onboarding (step 5) and Settings / Me. Search across all
   categories, items as chips under the taxonomy headings (CATEGORIES),
   multi-select, a "Selected (N)" summary with Clear. No free-text items.
   Depends on data.js, planner.js (Planner.searchFoods) and esc() from the DB adapter.
   ========================================================= */
const AtHome = (() => {
  const SEARCH = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><path d="M14 14l4 4"/></svg>';

  /* el: container. selected: array of ingredient ids. onChange(ids) after every change.
     Returns { get() } with the current selection (ids in the order they were picked). */
  function mount(el, selected, onChange, opts = {}) {
    let sel = (selected || []).slice();
    let q = '';
    const inputId = opts.inputId || 'ahQ-' + Math.random().toString(36).slice(2, 7);
    el.classList.add('ah');
    el.innerHTML = `<div class="ah-search">${SEARCH}<input class="input" type="search" id="${inputId}" placeholder="Search, e.g. milk, mango, pizza" aria-label="Search foods" autocomplete="off" enterkeyhint="search"></div>
      <div class="ah-sel" aria-live="polite"></div>
      <div class="ah-list"></div>`;
    const input = el.querySelector('input'), summary = el.querySelector('.ah-sel'), list = el.querySelector('.ah-list');

    function renderSummary() {
      const names = sel.filter(id => INGREDIENTS[id]).map(id => INGREDIENTS[id].name);
      summary.innerHTML = `<div><b>Selected (${names.length})</b><span>${names.length
        ? esc(names.slice(0, 4).join(', ')) + (names.length > 4 ? ` +${names.length - 4} more` : '')
        : 'Nothing yet. Tap what you have.'}</span></div>
        <button type="button" class="btn btn-text ah-clear" ${names.length ? '' : 'disabled'}>Clear</button>`;
    }
    function renderList() {
      const ids = Planner.searchFoods(q);
      if (!ids.length) { list.innerHTML = `<p class="ah-none">No foods match "${esc(q.trim())}". We list common foods only for now.</p>`; return; }
      list.innerHTML = CATEGORIES.map(cat => {
        const items = ids.filter(id => INGREDIENTS[id].category === cat);
        if (!items.length) return '';
        const on = sel.filter(id => INGREDIENTS[id] && INGREDIENTS[id].category === cat).length;
        return `<div class="ah-cat" data-cat="${esc(cat)}"><h4>${esc(cat)}${on ? `<small>${on} selected</small>` : ''}</h4>
          ${cat === 'Ready meals' ? `<p class="note">We can plan up to ${Planner.READY_MAX} of these a week, at no cost.</p>` : ''}
          <div class="chips">${items.map(id => {
            const isOn = sel.includes(id);
            return `<button type="button" class="chip ${isOn ? 'on' : ''}" aria-pressed="${isOn}" data-v="${id}">${esc(INGREDIENTS[id].name)}</button>`;
          }).join('')}</div></div>`;
      }).join('');
    }
    function changed() { renderSummary(); renderList(); if (onChange) onChange(sel.slice()); }

    input.addEventListener('input', () => { q = input.value; renderList(); });
    summary.addEventListener('click', e => { if (e.target.closest('.ah-clear')) { sel = []; changed(); } });
    list.addEventListener('click', e => {
      const c = e.target.closest('.chip[data-v]');
      if (!c) return;
      const id = c.dataset.v;
      sel = sel.includes(id) ? sel.filter(x => x !== id) : sel.concat(id);
      changed();
    });
    renderSummary(); renderList();
    return { get: () => sel.slice() };
  }

  return { mount };
})();
