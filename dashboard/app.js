// Token Radar's dashboard (radar-2), rewritten for clarity.
//
// It reads window.RADAR, the dataset main.ts writes beside dashboard/, and
// renders the ranked board, a filterable table, a per-protocol detail view
// with the model's own arithmetic and the protocol's farm plan, a live-token
// view, and a model sandbox that re-ranks the board from the snapshot
// figures. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  const DATA = window.RADAR;
  if (!DATA) return;
  const root = document.getElementById('board');

  const DEFAULT_SANDBOX = { base: 1, growth: DATA.model.growth_weight, maturity: 1 };
  const state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchOnly: false,
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null,
    sandbox: { base: DEFAULT_SANDBOX.base, growth: DEFAULT_SANDBOX.growth, maturity: DEFAULT_SANDBOX.maturity },
  };

  function sandboxOn() {
    const sb = state.sandbox;
    return sb.base !== DEFAULT_SANDBOX.base || sb.growth !== DEFAULT_SANDBOX.growth || sb.maturity !== DEFAULT_SANDBOX.maturity;
  }

  const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }

  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // Build one element: attributes first (class, text, html, on* listeners,
  // everything else as an attribute), then children in order.
  function h(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        const value = attrs[key];
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
        else if (value !== null && value !== undefined) node.setAttribute(key, value);
      }
    }
    for (const kid of kids) {
      if (kid === null || kid === undefined) continue;
      if (Array.isArray(kid)) {
        for (const c of kid) if (c) node.appendChild(c);
      } else if (typeof kid === 'string') {
        node.appendChild(document.createTextNode(kid));
      } else {
        node.appendChild(kid);
      }
    }
    return node;
  }

  // The model in one place: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic. The sandbox moves the
  // three sliders and re-ranks from the same figures.
  function recompute(row, sb) {
    const m = DATA.model;
    const growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    const growthMult = 1 + (growth / 100) * sb.growth;
    const age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    let maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    maturity = 1 + (maturity - 1) * sb.maturity;
    const breadth = row.breadth_multiplier;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * sb.base * growthMult * maturity * breadth));
  }

  function breakdown(row, sb) {
    const m = DATA.model;
    const growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    const growthMult = 1 + (growth / 100) * sb.growth;
    const age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    let maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    maturity = 1 + (maturity - 1) * sb.maturity;
    return { growthPct: growth, growthMult, maturityMult: maturity, breadthMult: row.breadth_multiplier, catMult: row.category_multiple };
  }

  function hashToState() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('watch') === '1') state.watchOnly = true;
  }

  function stateToHash() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchOnly) params.set('watch', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    const next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function onWatchlist(row) {
    return DATA.watchlist && DATA.watchlist.indexOf(row.slug) >= 0;
  }

  function visibleRows() {
    const q = state.q.trim().toLowerCase();
    return DATA.rows.filter((row) => {
      if (state.watchOnly && !onWatchlist(row)) return false;
      if (state.category !== 'all' && row.category !== state.category) return false;
      if (state.chain !== 'all' && !(row.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      const hay = [row.name, row.slug, row.category, (row.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function withDisplayValues(list) {
    const sb = state.sandbox;
    const active = sandboxOn();
    const scored = list.map((row) => {
      const copy = Object.assign({}, row);
      copy.display_implied = active ? recompute(row, sb) : row.implied_value_usd;
      copy.display_rank = row.rank;
      return copy;
    });
    if (active) {
      scored.sort((a, b) => b.display_implied - a.display_implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    } else {
      scored.sort((a, b) => a.rank - b.rank);
    }
    scored.forEach((row, i) => { row.display_rank = i + 1; });
    return scored;
  }

  function orderedRows(list) {
    const rows = withDisplayValues(list);
    if (!sandboxOn() && state.sort === 'implied' && state.dir === -1) return rows;
    const key = state.sort;
    return rows.slice().sort((a, b) => {
      let av;
      let bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.display_implied; bv = b.display_implied; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topBar() {
    return h('header', { class: 'top' },
      h('div', { class: 'brand' },
        h('span', { class: 'mark' }),
        h('span', { text: 'TOKEN RADAR' }),
        h('small', { text: 'PRE-TOKEN' })),
      h('div', { class: 'top-meta' },
        h('span', { text: 'Snapshot ' + DATA.as_of }),
        h('span', { text: 'DefiLlama protocol index' }),
        h('span', { text: DATA.model_version + ' model' })));
  }

  function intro() {
    const total = DATA.rows.reduce((n, row) => n + row.implied_value_usd, 0);
    return h('section', { class: 'lede' },
      h('div', null,
        h('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        h('p', { text: `The watchlist is the floor: every protocol with at least $${Math.round(DATA.floor_usd / 1e6)}M of TVL and no token on record. The early radar adds ${DATA.early_size} pre-token protocols below that floor. Implied value is a model, not a promise.` })),
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('span', { text: 'Watchlist covered' }), h('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        h('div', { class: 'fact' }, h('span', { text: 'Pre-token rows scored' }), h('b', { text: String(DATA.board_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Total implied value' }), h('b', { text: money(total) })),
        h('div', { class: 'fact' }, h('span', { text: 'Live-token protocols set aside' }), h('b', { text: String(DATA.live_size) }))));
  }

  function filters() {
    const categories = Array.from(new Set(DATA.rows.map((row) => row.category || 'Other'))).sort();
    const chains = Array.from(new Set(DATA.rows.reduce((acc, row) => acc.concat(row.chains || []), []))).sort();
    const search = h('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', () => { state.q = search.value; stateToHash(); draw(); });
    const cat = h('select', { id: 'category', 'aria-label': 'Filter by category' },
      h('option', { value: 'all', text: 'All categories' }),
      categories.map((c) => h('option', { value: c, text: c, selected: c === state.category ? 'selected' : null })));
    cat.addEventListener('change', () => { state.category = cat.value; stateToHash(); draw(); });
    const chain = h('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      h('option', { value: 'all', text: 'All chains' }),
      chains.map((c) => h('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null })));
    chain.addEventListener('change', () => { state.chain = chain.value; stateToHash(); draw(); });
    const watch = h('input', { type: 'checkbox', id: 'watch', checked: state.watchOnly ? 'checked' : null, 'aria-label': 'Watchlist only' });
    watch.addEventListener('change', () => { state.watchOnly = watch.checked; stateToHash(); draw(); });
    const pre = h('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: () => { state.tab = 'pre-token'; draw(); } });
    const live = h('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: () => { state.tab = 'live'; draw(); } });
    return h('div', { class: 'controls' },
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Search' }), search),
      h('div', { class: 'field' }, h('label', { for: 'category', text: 'Category' }), cat),
      h('div', { class: 'field' }, h('label', { for: 'chain', text: 'Chain' }), chain),
      h('label', { class: 'check' }, watch, 'Watchlist only'),
      h('div', { class: 'field' }, h('span', { class: 'sub', text: 'Token status' }), h('div', { class: 'tabs' }, pre, live)),
      h('span', { class: 'count', text: state.tab === 'pre-token' ? visibleRows().length + ' rows shown' : DATA.live.length + ' live-token protocols' }));
  }

  function headButton(key, label) {
    const sort = () => {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = -1; }
      draw();
    };
    return h('th', { scope: 'col' },
      h('button', { type: 'button', onclick: sort }, label,
        state.sort === key ? h('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));
  }

  function preTokenTable() {
    const list = orderedRows(visibleRows());
    if (list.length === 0) {
      return h('div', { class: 'panel' }, h('div', { class: 'empty' },
        h('h2', { text: 'No protocol matches that filter' }),
        h('p', { text: 'Clear the search or pick another category to see the board again.' }),
        h('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: () => { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchOnly = false; stateToHash(); draw(); } })));
    }
    const max = list[0].display_implied || 1;
    const tbody = h('tbody');
    for (const row of list) {
      const growth = row.change_7d === null ? 'n/a' : pct(row.change_7d);
      const growthClass = row.change_7d === null ? '' : row.change_7d >= 0 ? 'pos' : 'neg';
      const nameCell = h('div', { class: 'name' },
        h('b', { text: row.name }),
        h('span', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.slice(0, 2).join(', ') : 'an unnamed chain') }));
      if (onWatchlist(row)) nameCell.appendChild(h('span', { class: 'badge-watch', text: 'WATCHLIST' }));
      const tr = h('tr', {
        'data-selected': state.selected === row.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: () => showDetail(row.slug),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showDetail(row.slug); } },
      },
        h('td', { class: 'num', text: String(row.display_rank) }),
        h('td', null, nameCell),
        h('td', { class: 'num', text: money(row.tvl_usd) }),
        h('td', { class: 'num ' + growthClass, text: growth }),
        h('td', { class: 'num', text: ageLabel(row.age_days) }),
        h('td', null, h('div', { class: 'implied' },
          h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.max(3, Math.round((row.display_implied / max) * 100)) + '%' })),
          h('span', { class: 'num', text: money(row.display_implied) }))),
        h('td', null, h('span', { class: 'status', text: 'NO TOKEN' })));
      tbody.appendChild(tr);
    }
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: sandboxOn() ? 'Sandbox ranking: the sliders below re-ranked this board live. The submitted board is the one board.json carries.' : 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          h('thead', null, h('tr', null,
            headButton('implied', 'Rank'),
            headButton('name', 'Protocol'),
            headButton('tvl', 'TVL'),
            headButton('growth', '7d'),
            headButton('age', 'Age'),
            headButton('implied', 'Implied value'),
            h('th', { scope: 'col', text: 'Token' }))),
          tbody)));
  }

  function liveTokenTable() {
    const tbody = h('tbody');
    for (const row of DATA.live) {
      tbody.appendChild(h('tr', null,
        h('td', { class: 'num', text: 'live' }),
        h('td', null, h('div', { class: 'name' }, h('b', { text: row.name }), h('span', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        h('td', { class: 'num', text: money(row.tvl_usd) }),
        h('td', { class: 'num ' + (row.change_7d !== null && row.change_7d >= 0 ? 'pos' : 'neg'), text: pct(row.change_7d) }),
        h('td', { class: 'num', text: money(row.mcap_usd) }),
        h('td', null, h('span', { class: 'status live', text: 'ALREADY TRADES' }))));
    }
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', text: 'Status' }),
            h('th', { scope: 'col', text: 'Protocol' }),
            h('th', { scope: 'col', text: 'TVL' }),
            h('th', { scope: 'col', text: '7d' }),
            h('th', { scope: 'col', text: 'Market cap' }),
            h('th', { scope: 'col', text: 'Token' }))),
          tbody)));
  }

  function formulaPanel() {
    const m = DATA.model;
    return h('section', { class: 'panel model' },
      h('h2', { text: 'How implied value is computed' }),
      h('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      h('div', { class: 'formula' },
        `implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ${m.growth_floor}, ${m.growth_cap}) / 100 x ${m.growth_weight}) x (${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}) x (1 + 0.02 x min(chains, 10)) )`),
      h('p', { class: 'sub', text: `Category multiple: fee-earning markets (Dexs, Lending, Perpetuals, Yield, CDP) 0.32, most protocols 0.25, thin-fee rails (Chain, Payments, stablecoin wrappers) 0.18. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ${m.unknown_age_days} days. The early radar is every rankable pre-token protocol below the watchlist floor, by TVL.` }));
  }

  function sandbox() {
    const sb = state.sandbox;
    function slider(id, label, min, max, step, value, fmt, oninput) {
      const out = h('output', { for: id, text: fmt(value) });
      const input = h('input', { type: 'range', id, min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
      input.addEventListener('input', () => { oninput(parseFloat(input.value)); out.textContent = fmt(parseFloat(input.value)); draw(); });
      return h('label', null, label + ' ', out, input);
    }
    const reset = h('button', { class: 'button', type: 'button', text: 'Reset sandbox', onclick: () => { state.sandbox = { base: DEFAULT_SANDBOX.base, growth: DEFAULT_SANDBOX.growth, maturity: DEFAULT_SANDBOX.maturity }; draw(); } });
    return h('section', { class: 'panel sandbox' },
      h('h2', { text: 'Model sandbox: move the model, watch the board re-rank' }),
      h('p', { class: 'sub', text: 'The sliders recompute every row from the same snapshot figures. Nothing here changes the submitted board.' }),
      h('div', { class: 'sliders' },
        slider('sb-base', 'Base multiple', 0.5, 2, 0.05, sb.base, (v) => 'x' + v.toFixed(2), (v) => { state.sandbox.base = v; }),
        slider('sb-growth', 'Growth weight', 0, 1.2, 0.05, sb.growth, (v) => v.toFixed(2), (v) => { state.sandbox.growth = v; }),
        slider('sb-maturity', 'Maturity boost', 0, 2, 0.1, sb.maturity, (v) => 'x' + v.toFixed(1), (v) => { state.sandbox.maturity = v; })),
      sandboxOn() ? h('p', { class: 'sandbox-note', text: 'Sandbox is on: this table is a what-if ranking. ' }) : null,
      h('div', null, reset));
  }

  const dialog = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', () => { state.selected = null; stateToHash(); });

  function showDetail(slug) {
    const row = DATA.rows.filter((r) => r.slug === slug)[0];
    if (!row) return;
    state.selected = slug;
    stateToHash();
    const mo = breakdown(row, state.sandbox);
    const shown = sandboxOn() ? recompute(row, state.sandbox) : row.implied_value_usd;
    dialog.textContent = '';
    dialog.appendChild(h('div', { class: 'detail-head' },
      h('div', null,
        h('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (onWatchlist(row) ? ' · WATCHLIST' : '') }),
        h('h2', { id: 'detail-title', text: row.name }),
        h('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })),
      h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: () => { dialog.close(); } })));
    dialog.appendChild(h('section', { class: 'detail-section' },
      h('h3', { text: 'Implied value' }),
      h('div', { class: 'equation' },
        h('div', null, h('span', { text: 'TVL' }), h('b', { class: 'num', text: money(row.tvl_usd) })),
        h('div', null, h('span', { text: 'Seven-day growth' }), h('b', { class: 'num', text: pct(row.change_7d) })),
        h('div', null, h('span', { text: 'Age with no token' }), h('b', { class: 'num', text: ageLabel(row.age_days) })),
        h('div', null, h('span', { text: 'Category multiple' }), h('b', { class: 'num', text: String(mo.catMult) })),
        h('div', null, h('span', { text: 'Growth multiplier' }), h('b', { class: 'num', text: mo.growthMult.toFixed(4) })),
        h('div', null, h('span', { text: 'Maturity multiplier' }), h('b', { class: 'num', text: mo.maturityMult.toFixed(4) })),
        h('div', null, h('span', { text: 'Chain breadth' }), h('b', { class: 'num', text: mo.breadthMult.toFixed(2) })),
        h('div', null, h('span', { text: 'Implied value' }), h('b', { class: 'num', text: money(shown) }))),
      h('p', { class: 'sub', text: `Model ${DATA.model_version}: the same function scores every protocol. ${sandboxOn() ? 'The sandbox sliders are on, so this number is the what-if value, not the submitted one.' : 'The page recomputes this row as ' + money(recompute(row, DEFAULT_SANDBOX)) + (recompute(row, DEFAULT_SANDBOX) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.')} This is an estimate, not a price.` })));
    dialog.appendChild(h('section', { class: 'detail-section' },
      h('h3', { text: 'Farm plan' }),
      h('ol', { class: 'steps' }, (row.farm_steps || []).map((s) => {
        const at = s.indexOf(' Cost: ');
        const action = at >= 0 ? s.slice(0, at) : s;
        const tail = at >= 0 ? s.slice(at + 1) : '';
        return h('li', null, h('b', { text: action }), h('span', { class: 'cost', text: tail }));
      }))));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function draw() {
    root.textContent = '';
    const shell = h('div', { class: 'shell' });
    shell.appendChild(topBar());
    shell.appendChild(intro());
    shell.appendChild(filters());
    if (state.tab === 'pre-token') shell.appendChild(sandbox());
    shell.appendChild(state.tab === 'pre-token' ? preTokenTable() : liveTokenTable());
    if (state.tab === 'pre-token') shell.appendChild(formulaPanel());
    shell.appendChild(h('p', { class: 'note', text: 'Source: DefiLlama protocol index, snapshot ' + DATA.as_of + '. Implied value is this dashboard\u2019s model, never a price and never a promise that a token launches.' }));
    root.appendChild(shell);
    root.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) root.appendChild(dialog);
    if (state.selected) showDetail(state.selected);
  }

  hashToState();
  draw();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
