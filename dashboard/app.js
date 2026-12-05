// Meridian Token Launch Radar — Interactive Offline Dashboard Controller
// Renders window.RADAR using the exact shared valuation & farm engine in dashboard/model.js.
(function () {
  'use strict';

  var DATA = window.RADAR, MODEL = window.TOKEN_RADAR_MODEL, rootEl = document.getElementById('app');
  if (!DATA || !MODEL || !rootEl) return;

  var state = {
    tab: 'radar', tier: 'all', category: 'all', chain: 'all', momentum: 'all', q: '',
    sort: 'implied_value_usd', dir: -1, selected: null,
    labScale: 1.0, labGrowthW: DATA.params.growthWeight
  };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) { return (n === null || n === undefined || !isFinite(n)) ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function fmtAge(d) { return (d === null || d === undefined) ? 'n/a' : (d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.round(d) + 'd'); }
  function fmtGas(n) { return n >= 1 ? '$' + Math.round(n) : '$' + Number(n).toFixed(2); }
  function dClass(n) { return n === null ? 'flat' : (n > 0.05 ? 'pos' : (n < -0.05 ? 'neg' : 'flat')); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        var v = attrs[k];
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else if (v !== null && v !== undefined) node.setAttribute(k, v);
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      var ch = arguments[i];
      if (ch === null || ch === undefined) continue;
      if (Array.isArray(ch)) ch.forEach(function (c) { if (c) node.appendChild(c); });
      else node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  function kpiBox(lbl, val, sub, cls) {
    return el('div', { class: 'kpi-card' },
      el('div', { class: 'kpi-label', text: lbl }),
      el('div', { class: 'kpi-val' + (cls ? ' ' + cls : ''), text: val }),
      el('div', { class: 'kpi-sub', text: sub })
    );
  }
  function miniBox(cls, kCls, vCls, k, v) {
    return el('div', { class: cls }, el('div', { class: kCls, text: k }), el('div', { class: vCls, text: v }));
  }

  var rowBySlug = {}, catCounts = {}, chainCounts = {}, maxImplied = 1;
  DATA.rows.forEach(function (r) {
    rowBySlug[r.slug] = r;
    if (r.implied_value_usd > maxImplied) maxImplied = r.implied_value_usd;
    var c = r.category || 'Uncategorized';
    catCounts[c] = (catCounts[c] || 0) + 1;
    (r.chains || []).forEach(function (ch) { chainCounts[ch] = (chainCounts[ch] || 0) + 1; });
  });
  var sortedCats = Object.keys(catCounts).sort(function (a, b) { return catCounts[b] - catCounts[a]; });
  var sortedChains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a]; });

  function readHash() {
    state.tab = 'radar'; state.tier = 'all'; state.category = 'all'; state.chain = 'all';
    state.momentum = 'all'; state.q = ''; state.sort = 'implied_value_usd'; state.dir = -1; state.selected = null;
    var raw = (window.location.hash || '').replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('tier')) state.tier = p.get('tier');
    if (p.get('cat')) state.category = p.get('cat');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('mom')) state.momentum = p.get('mom');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir')) state.dir = Number(p.get('dir')) || -1;
    if (p.get('p') && rowBySlug[p.get('p')]) state.selected = p.get('p');
  }

  function writeHash() {
    var p = new URLSearchParams();
    if (state.tab !== 'radar') p.set('tab', state.tab);
    if (state.tier !== 'all') p.set('tier', state.tier);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.momentum !== 'all') p.set('mom', state.momentum);
    if (state.q) p.set('q', state.q);
    if (state.sort !== 'implied_value_usd') p.set('sort', state.sort);
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    try { history.replaceState(null, '', next ? '#' + next : '#'); } catch (_) {}
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var out = DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && !r.in_watchlist) return false;
      if (state.tier === 'early' && r.in_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (state.momentum === 'pos' && !(r.change_7d !== null && r.change_7d > 0)) return false;
      if (state.momentum === 'strong' && !(r.change_7d !== null && r.change_7d >= 5)) return false;
      if (state.momentum === 'neg' && !(r.change_7d !== null && r.change_7d <= -5)) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var k = state.sort, d = state.dir;
    out.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (va === null || va === undefined) va = d < 0 ? -1e18 : 1e18;
      if (vb === null || vb === undefined) vb = d < 0 ? -1e18 : 1e18;
      return typeof va === 'string' ? va.localeCompare(vb) * d : (va !== vb ? (va - vb) * d : a.rank - b.rank);
    });
    return out;
  }

  function buildSectorSvg() {
    var skip = { 'Bridge': 1, 'Canonical Bridge': 1, 'Cross Chain Bridge': 1, 'CEX': 1, 'Liquid Staking': 1 };
    var cats = Object.values(DATA.calibration.byCategory).filter(function (c) { return c.n >= 3 && !skip[c.category]; })
      .sort(function (a, b) { return b.shrunk_multiple - a.shrunk_multiple; }).slice(0, 5);
    var maxM = Math.max.apply(null, [0.45].concat(cats.map(function (c) { return c.shrunk_multiple; })));
    var svg = cats.map(function (c, j) {
      var y = j * 13, w = Math.max(8, Math.round((c.shrunk_multiple / maxM) * 145));
      var lbl = c.category.length > 15 ? c.category.slice(0, 14) + '.' : c.category;
      return '<text x="0" y="' + (y + 9) + '" fill="#525d6c" font-size="9.5" font-family="sans-serif">' + lbl + ' (n=' + c.n + ')</text>' +
        '<rect x="118" y="' + (y + 2) + '" width="145" height="7" rx="3" fill="#eae4d8"/>' +
        '<rect x="118" y="' + (y + 2) + '" width="' + w + '" height="7" rx="3" fill="' + (j === 0 ? '#b5651d' : '#234b7a') + '"/>' +
        '<text x="270" y="' + (y + 9) + '" fill="#141b24" font-size="9.5" font-weight="700" font-family="monospace">' + c.shrunk_multiple.toFixed(2) + 'x</text>';
    }).join('');
    return '<svg class="sector-chart" viewBox="0 0 315 66" role="img" aria-label="Calibrated sector multiples">' + svg + '</svg>';
  }

  function renderMasthead() {
    var a = DATA.audit;
    function tabBtn(id, label) {
      return el('button', {
        class: 'nav-tab' + (state.tab === id ? ' active' : ''), text: label,
        onclick: function () { state.tab = id; if (id !== 'radar') state.selected = null; writeHash(); render(); }
      });
    }
    return el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        el('span', { class: 'brand-mark', text: 'M' }),
        el('div', null,
          el('h1', { text: 'Meridian Token Launch Radar' }),
          el('div', { class: 'brand-sub', text: 'Pre-Token DeFi Valuation & Farming Desk · Empirical Comps (' + DATA.model_version + ')' })
        )
      ),
      el('div', { class: 'mast-right' },
        el('span', { class: 'meta-pill', text: 'Snapshot ' + DATA.as_of + ' · ' + a.total_snapshot + ' protocols' }),
        el('span', { class: 'meta-pill ok', text: 'Watchlist ' + a.watchlist_count + '/' + a.watchlist_count + ' covered' }),
        el('nav', { class: 'nav-tabs', 'aria-label': 'Views' },
          tabBtn('radar', 'Pre-Token Radar (' + a.ranked_pre_token + ')'),
          tabBtn('live', 'Live Token Comps (' + DATA.live.length + ')'),
          tabBtn('method', 'Methodology & Audit')
        )
      )
    );
  }

  function renderKpis(visible) {
    var a = DATA.audit, vImp = 0, vTvl = 0, vWl = 0;
    visible.forEach(function (r) { vImp += r.implied_value_usd; vTvl += r.tvl_usd; if (r.in_watchlist) vWl++; });
    var filt = visible.length !== DATA.rows.length;
    return el('section', { class: 'kpi-strip' },
      kpiBox(filt ? 'Matching Pre-Token Rows' : 'Pre-Token Radar Universe', visible.length + (filt ? ' / ' + a.ranked_pre_token : ' protocols'), vWl + ' Watchlist (>=$50M) · ' + (visible.length - vWl) + ' Early Discovery'),
      kpiBox(filt ? 'Filtered Implied FDV' : 'Aggregate Implied FDV', fmtUsd(vImp), 'Across ' + fmtUsd(vTvl) + ' TVL (' + (vTvl > 0 ? (vImp / vTvl).toFixed(2) : '0.00') + 'x weighted)'),
      kpiBox('Snapshot Empirical Prior', DATA.calibration.global_median.toFixed(3) + 'x MCap/TVL', 'From ' + DATA.calibration.comp_count + ' live comps · ' + a.excluded_derivatives + ' derivatives excluded'),
      el('div', { class: 'kpi-card chart-card' },
        el('div', { class: 'kpi-label', text: 'Calibrated Sector Multiples (Log-Bayes Comps)' }),
        el('div', { html: buildSectorSvg() })
      )
    );
  }

  function renderToolbar(visible) {
    var hasF = state.tier !== 'all' || state.category !== 'all' || state.chain !== 'all' || state.momentum !== 'all' || state.q.trim() !== '';
    function segBtn(id, lbl) {
      return el('button', { class: 'seg-btn' + (state.tier === id ? ' active' : ''), text: lbl, onclick: function () { state.tier = id; writeHash(); render(); } });
    }
    var catSel = el('select', { class: 'sel-input', 'aria-label': 'Category', onchange: function (e) { state.category = e.target.value; writeHash(); render(); } },
      el('option', { value: 'all', text: 'All Categories (' + sortedCats.length + ')' }),
      sortedCats.map(function (c) { return el('option', { value: c, text: c + ' (' + catCounts[c] + ')', selected: state.category === c ? 'selected' : null }); })
    );
    var chSel = el('select', { class: 'sel-input', 'aria-label': 'Chain', onchange: function (e) { state.chain = e.target.value; writeHash(); render(); } },
      el('option', { value: 'all', text: 'All Chains (' + sortedChains.length + ')' }),
      sortedChains.map(function (ch) { return el('option', { value: ch, text: ch + ' (' + chainCounts[ch] + ')', selected: state.chain === ch ? 'selected' : null }); })
    );
    var momSel = el('select', { class: 'sel-input', 'aria-label': '7d Momentum', onchange: function (e) { state.momentum = e.target.value; writeHash(); render(); } },
      [['all', 'Any 7d Momentum'], ['pos', 'Growing (>0% 7d)'], ['strong', 'Surging (>=+5% 7d)'], ['neg', 'Pullback (<=-5% 7d)']].map(function (x) {
        return el('option', { value: x[0], text: x[1], selected: state.momentum === x[0] ? 'selected' : null });
      })
    );

    var desc = [];
    if (state.tier !== 'all') desc.push('Tier=' + (state.tier === 'watchlist' ? 'Watchlist >=$50M' : 'Early Radar'));
    if (state.category !== 'all') desc.push('Category=' + state.category);
    if (state.chain !== 'all') desc.push('Chain=' + state.chain);
    if (state.momentum !== 'all') desc.push('Momentum=' + state.momentum);
    if (state.q.trim()) desc.push('Query="' + state.q.trim() + '"');

    return el('section', { class: 'toolbar' },
      el('div', { class: 'toolbar-row' },
        el('input', { class: 'search-input', type: 'search', value: state.q, placeholder: 'Search protocol, slug, category, or chain...', oninput: function (e) { state.q = e.target.value; writeHash(); render(); } }),
        el('div', { class: 'seg-group' },
          segBtn('all', 'All (' + DATA.audit.ranked_pre_token + ')'),
          segBtn('watchlist', 'Watchlist (' + DATA.audit.watchlist_count + ')'),
          segBtn('early', 'Early (' + DATA.audit.early_count + ')')
        ),
        catSel, chSel, momSel,
        hasF ? el('button', { class: 'btn-reset', text: 'Reset', onclick: function () { state.tier = state.category = state.chain = state.momentum = 'all'; state.q = ''; writeHash(); render(); } }) : null
      ),
      el('div', { class: 'pill-bar' },
        el('span', { class: 'pill-label', text: 'Sectors:' }),
        el('button', { class: 'cat-pill' + (state.category === 'all' ? ' active' : ''), text: 'All', onclick: function () { state.category = 'all'; writeHash(); render(); } }),
        sortedCats.slice(0, 8).map(function (c) {
          return el('button', { class: 'cat-pill' + (state.category === c ? ' active' : ''), text: c + ' · ' + catCounts[c], onclick: function () { state.category = state.category === c ? 'all' : c; writeHash(); render(); } });
        })
      ),
      hasF ? el('div', { class: 'filter-banner' },
        el('span', null, 'Active Filters: ', el('strong', { text: desc.join('  ·  ') })),
        el('span', null, 'Showing ', el('strong', { text: visible.length + ' of ' + DATA.rows.length }), ' pre-token protocols')
      ) : null
    );
  }

  function thSort(lbl, key, isNum) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' ▼' : ' ▲') : '';
    return el('th', {
      class: 'sortable' + (isNum ? ' num' : ''), text: lbl + arrow,
      onclick: function () { state.dir = state.sort === key ? -state.dir : (key === 'name' || key === 'rank' ? 1 : -1); state.sort = key; writeHash(); render(); }
    });
  }

  function renderBoardTable(visible) {
    var compact = !!state.selected;
    var rowsEl = visible.length ? visible.map(function (row) {
      var barPct = Math.max(4, Math.min(100, Math.round(Math.sqrt(row.implied_value_usd / maxImplied) * 100)));
      var chTxt = (row.chains || []).slice(0, 3).join(', ') + ((row.chains || []).length > 3 ? ' +' + (row.chains.length - 3) : '');
      var fs = row.farm_summary;
      return el('tr', {
        class: state.selected === row.slug ? 'selected' : '',
        onclick: function () { state.selected = state.selected === row.slug ? null : row.slug; state.labScale = 1.0; state.labGrowthW = DATA.params.growthWeight; writeHash(); render(); }
      },
        el('td', { class: 'num rank-num', text: String(row.rank) }),
        el('td', null, el('div', { class: 'proto-cell' },
          el('div', { class: 'proto-top' }, el('span', { class: 'proto-name', text: row.name }), el('span', { class: 'badge ' + (row.in_watchlist ? 'badge-wl' : 'badge-early'), text: row.in_watchlist ? 'Watchlist' : 'Early' })),
          el('div', { class: 'proto-chains', text: chTxt })
        )),
        el('td', null, el('span', { class: 'badge badge-cat', text: row.category || 'Other' })),
        el('td', { class: 'num', text: fmtUsd(row.tvl_usd) }),
        el('td', { class: 'num' }, el('span', { class: 'delta ' + dClass(row.change_7d), text: fmtPct(row.change_7d) })),
        !compact ? el('td', { class: 'num', text: fmtAge(row.age_days) }) : null,
        el('td', { class: 'num' }, el('div', { class: 'val-stack' }, el('span', { class: 'val-main', text: fmtUsd(row.implied_value_usd) }), el('div', { class: 'val-bar-bg' }, el('div', { class: 'val-bar-fill', style: 'width:' + barPct + '%' })))),
        el('td', { class: 'num', text: row.effective_multiple.toFixed(2) + 'x' }),
        el('td', { class: 'num fw7 mono-grn', text: row.est_farm_yield_pct.toFixed(1) + '%' }),
        !compact ? el('td', { class: 'farm-mini', text: '$' + fs.min_capital_usd + ' · ' + fmtGas(fs.est_gas_usd) + ' · ' + fs.hold_days + 'd' }) : null
      );
    }) : [el('tr', null, el('td', { colspan: compact ? '8' : '10', class: 'empty-cell', text: 'No protocols match current filters.' }))];

    return el('div', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('div', { class: 'panel-title', text: 'Pre-Token Protocol Rankings (Click any row for Valuation & Farm Playbook)' }),
        el('div', { class: 'panel-meta', text: 'Sorted by ' + state.sort.replace(/_/g, ' ') + (state.dir < 0 ? ' desc' : ' asc') })
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'radar-table' },
          el('thead', null, el('tr', null,
            thSort('#', 'rank', true), thSort('Protocol', 'name', false), el('th', { text: 'Sector' }),
            thSort('TVL', 'tvl_usd', true), thSort('7d TVL', 'change_7d', true),
            !compact ? thSort('Tenure', 'age_days', true) : null,
            thSort('Implied FDV', 'implied_value_usd', true), thSort('Mult', 'effective_multiple', true),
            thSort('Est. Yield', 'est_farm_yield_pct', true),
            !compact ? el('th', { text: 'Farm Budget (Cap · Gas · Hold)' }) : null
          )),
          el('tbody', null, rowsEl)
        )
      )
    );
  }

  function renderDetail(slug) {
    var row = rowBySlug[slug];
    if (!row) return null;
    var baseRecomp = MODEL.scoreProtocol(row, DATA.calibration, DATA.as_of, DATA.params);
    var sim = MODEL.scoreProtocol(row, DATA.calibration, DATA.as_of, { multipleScale: state.labScale, growthWeight: state.labGrowthW });
    var farmPlan = MODEL.buildFarmPlan(row, baseRecomp);
    var catInfo = DATA.calibration.byCategory[row.category || 'Uncategorized'] || DATA.calibration.fallback;
    var f = row.factors, fs = farmPlan.summary;
    var comps = catInfo.comps && catInfo.comps.length ? catInfo.comps : DATA.live.slice(0, 3);
    var compsTitle = (catInfo.comps && catInfo.comps.length)
      ? 'Snapshot Live Comps · ' + (row.category || 'Other') + ' (n=' + catInfo.n + ', med ' + catInfo.raw_median.toFixed(2) + 'x)'
      : 'Market Prior Comps (0 live comps in sector; shrunk to ' + DATA.calibration.global_median.toFixed(2) + 'x)';

    function fRow(lbl, val, txt, maxB, isBase) {
      var cls = isBase ? '' : (val > 1.02 ? 'pos' : (val < 0.96 ? 'neg' : ''));
      return el('div', { class: 'factor-row' },
        el('span', { class: 'factor-lbl', text: lbl }),
        el('div', { class: 'factor-track' }, el('div', { class: 'factor-fill ' + cls, style: 'width:' + Math.max(8, Math.min(100, Math.round((val / maxB) * 100))) + '%' })),
        el('span', { class: 'factor-num', text: txt })
      );
    }

    var simPct = ((sim.implied_value_usd - row.implied_value_usd) / row.implied_value_usd) * 100;
    return el('aside', { class: 'panel detail-pane', 'aria-label': 'Protocol detail' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('h2', { class: 'detail-title', text: '#' + row.rank + ' ' + row.name }),
          el('div', { class: 'detail-meta' },
            el('span', { class: 'badge ' + (row.in_watchlist ? 'badge-wl' : 'badge-early'), text: row.in_watchlist ? 'Watchlist >=$50M' : 'Early Radar' }),
            el('span', { text: (row.category || 'Other') + ' · Listed ' + (row.listed_at || 'n/a') + ' (' + fmtAge(row.age_days) + ')' }),
            el('span', { text: '· ' + (row.chains || []).slice(0, 5).join(', ') + ((row.chains || []).length > 5 ? ' +' + (row.chains.length - 5) : '') })
          )
        ),
        el('button', { class: 'btn-close', text: 'Close', onclick: function () { state.selected = null; writeHash(); render(); } })
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'sec-title' }, el('span', { text: 'Implied Valuation & Factor Bridge' }), el('span', { class: 'mono-ink', text: 'IQR: ' + fmtUsd(row.low_value_usd) + ' - ' + fmtUsd(row.high_value_usd) })),
        el('div', { class: 'val-hero' },
          miniBox('vh-box', 'vh-k', 'vh-v accent', 'Implied FDV', fmtUsd(row.implied_value_usd)),
          miniBox('vh-box', 'vh-k', 'vh-v', 'TVL', fmtUsd(row.tvl_usd)),
          miniBox('vh-box', 'vh-k', 'vh-v', 'Eff. Mult', row.effective_multiple.toFixed(2) + 'x'),
          miniBox('vh-box', 'vh-k', 'vh-v green', 'Est. Yield', row.est_farm_yield_pct.toFixed(1) + '%')
        ),
        el('div', { class: 'factor-grid' },
          fRow('Category Peer Base', f.cat_multiple, f.cat_multiple.toFixed(3) + 'x', 0.65, true),
          fRow('7d Growth (' + fmtPct(row.change_7d) + ')', f.growth_mult, f.growth_mult.toFixed(3) + 'x', 1.45),
          fRow('Tenure (' + fmtAge(row.age_days) + ')', f.maturity_mult, f.maturity_mult.toFixed(3) + 'x', 1.25),
          fRow('Chains (' + (row.chains || []).length + ')', f.breadth_mult, f.breadth_mult.toFixed(3) + 'x', 1.25)
        ),
        el('div', { class: 'parity-note' },
          el('span', { text: baseRecomp.implied_value_usd === row.implied_value_usd ? 'Verified parity: model.js == board.json' : 'Model diff' }),
          el('span', { text: '$' + Math.round(baseRecomp.implied_value_usd).toLocaleString('en-US') })
        )
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'sec-title' }, el('span', { text: 'Actionable Farming Playbook' }), el('span', { class: 'mono-grn', text: 'Optimal: ' + fs.optimal_chain })),
        el('div', { class: 'budget-strip' },
          miniBox('b-chip', 'bk', 'bv', 'Min Capital', '$' + fs.min_capital_usd),
          miniBox('b-chip', 'bk', 'bv', 'Est. Gas', fmtGas(fs.est_gas_usd)),
          miniBox('b-chip', 'bk', 'bv', 'Active Time', fs.setup_minutes + 'm + ' + fs.weekly_minutes + 'm/wk'),
          miniBox('b-chip', 'bk', 'bv', 'Hold Window', fs.hold_days + ' days')
        ),
        el('ol', { class: 'step-list' }, farmPlan.steps_detail.map(function (st, idx) {
          return el('li', { class: 'step-item' },
            el('div', { class: 'step-top' }, el('span', { class: 'step-num', text: String(idx + 1) }), el('span', { class: 'step-title', text: st.title })),
            el('p', { class: 'step-action', text: st.action }),
            el('div', { class: 'step-tags' }, el('span', { class: 'tag-cost', text: 'Cost: ' + st.cost }), el('span', { class: 'tag-time', text: 'Time: ' + st.time }))
          );
        }))
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'sec-title', text: compsTitle }),
        el('table', { class: 'mini-table' },
          el('thead', null, el('tr', null, el('th', { text: 'Live Peer' }), el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'MCap' }), el('th', { class: 'num', text: 'MCap/TVL' }))),
          el('tbody', null, comps.map(function (cp) {
            return el('tr', null,
              el('td', { class: 'fw6', text: cp.name + (cp.symbol ? ' (' + cp.symbol + ')' : '') }),
              el('td', { class: 'num', text: fmtUsd(cp.tvl_usd) }),
              el('td', { class: 'num', text: fmtUsd(cp.mcap_usd) }),
              el('td', { class: 'num fw7', text: cp.ratio !== null ? cp.ratio.toFixed(2) + 'x' : 'n/a' })
            );
          }))
        )
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'sec-title' }, el('span', { text: 'Live Model Sensitivity (scoreProtocol)' }), el('span', { class: 'mono-acc', text: '7.5% TGE pool ref' })),
        el('div', { class: 'lab-grid' },
          el('div', { class: 'lab-ctrl' },
            el('label', null, el('span', { text: 'Multiple Scale' }), el('span', { text: state.labScale.toFixed(2) + 'x' })),
            el('input', { type: 'range', min: '0.50', max: '1.80', step: '0.05', value: String(state.labScale), oninput: function (e) { state.labScale = Number(e.target.value); render(); } })
          ),
          el('div', { class: 'lab-ctrl' },
            el('label', null, el('span', { text: '7d Growth Weight' }), el('span', { text: state.labGrowthW.toFixed(2) })),
            el('input', { type: 'range', min: '0.00', max: '0.90', step: '0.05', value: String(state.labGrowthW), oninput: function (e) { state.labGrowthW = Number(e.target.value); render(); } })
          ),
          el('div', { class: 'lab-out' },
            el('span', { text: 'Simulated FDV: ' + fmtUsd(sim.implied_value_usd) + ' (' + fmtPct(simPct) + ')' }),
            el('button', { class: 'btn-reset btn-xs', text: 'Reset', onclick: function () { state.labScale = 1.0; state.labGrowthW = DATA.params.growthWeight; render(); } })
          )
        )
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'caveat-box', text: 'Provenance: DefiLlama records no token as of ' + DATA.as_of + ' (not proof none exists). Implied FDV is a snapshot-derived estimate, not a TGE timing prediction.' })
      )
    );
  }

  function renderLiveTab() {
    return el('div', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('div', { class: 'panel-title', text: 'Already-Trading Protocols (Kept Off Pre-Token Board · Used as Valuation Comps)' }),
        el('div', { class: 'panel-meta', text: 'Top 40 of ' + DATA.audit.live_tokens + ' live tokens (' + DATA.calibration.comp_count + ' with MCap > 0)' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'radar-table' },
          el('thead', null, el('tr', null, el('th', { class: 'num', text: '#' }), el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market Cap' }), el('th', { class: 'num', text: 'MCap/TVL' }), el('th', { class: 'num', text: '7d TVL' }), el('th', { text: 'Chains' }))),
          el('tbody', null, DATA.live.map(function (p, i) {
            return el('tr', null,
              el('td', { class: 'num rank-num', text: String(i + 1) }),
              el('td', null, el('span', { class: 'proto-name', text: p.name + ' ' }), p.symbol ? el('span', { class: 'badge badge-live', text: p.symbol }) : null),
              el('td', null, el('span', { class: 'badge badge-cat', text: p.category || 'Other' })),
              el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }),
              el('td', { class: 'num fw7', text: fmtUsd(p.mcap_usd) }),
              el('td', { class: 'num fw7 mono-blu', text: p.ratio !== null ? p.ratio.toFixed(2) + 'x' : 'n/a' }),
              el('td', { class: 'num' }, el('span', { class: 'delta ' + dClass(p.change_7d), text: fmtPct(p.change_7d) })),
              el('td', { class: 'proto-chains', text: (p.chains || []).slice(0, 3).join(', ') })
            );
          }))
        )
      )
    );
  }

  function renderMethodTab() {
    var a = DATA.audit;
    return el('div', null,
      el('div', { class: 'audit-grid' },
        kpiBox('1. Total Snapshot', String(a.total_snapshot), 'DefiLlama protocols >= $5M TVL'),
        kpiBox('2. Live Tokens', String(a.live_tokens), 'Separated & used for peer comps'),
        kpiBox('3. Derivatives Filtered', String(a.excluded_derivatives), 'Wrapped, staked, bridged, CEX, versioned'),
        kpiBox('4. Pre-Token Board', String(a.ranked_pre_token), a.watchlist_count + ' Watchlist + ' + a.early_count + ' Early Radar', 'mono-grn')
      ),
      el('div', { class: 'two-col' },
        el('div', { class: 'panel' },
          el('div', { class: 'panel-head' }, el('div', { class: 'panel-title', text: 'Empirical Valuation Formula (dashboard/model.js)' }), el('div', { class: 'panel-meta', text: 'Zero hardcoded names' })),
          el('div', { class: 'detail-section' },
            el('div', { class: 'formula-box', text: 'implied_value_usd = round(\n  tvl_usd\n  * cat_mult(category)      // Log-Bayes shrunk from ' + DATA.calibration.comp_count + ' live comps (k=6)\n  * growth_mult(change_7d)  // 1 + clamp(change_7d, -50, 100)/100 * 0.45\n  * maturity_mult(age_days) // 0.68x (0d) -> 1.16x (1-2y) -> 0.94x (5y+); 0.88x null\n  * breadth_mult(chains)    // 1 + min(0.18, 0.06 * ln(chains.length))\n)\nest_farm_yield_pct = 7.5% * (implied_value_usd / tvl_usd)' }),
            el('p', { class: 'method-note', text: 'Log-space Empirical Bayes shrinkage (k=6, Winsorized 0.04x-1.50x) preserves empirical multiples for deep categories while damping single-comp outliers.' })
          )
        ),
        el('div', { class: 'panel' },
          el('div', { class: 'panel-head' }, el('div', { class: 'panel-title', text: 'Excluded Derivative Sample (Top 20 by TVL)' }), el('div', { class: 'panel-meta', text: 'Filtered by rule' })),
          el('div', { class: 'table-wrap' },
            el('table', { class: 'mini-table' },
              el('thead', null, el('tr', null, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { class: 'num', text: 'TVL' }), el('th', { text: 'Rule' }))),
              el('tbody', null, DATA.excluded_sample.map(function (x) {
                return el('tr', null, el('td', { class: 'fw6', text: x.name }), el('td', null, el('span', { class: 'badge badge-cat', text: x.category || 'Other' })), el('td', { class: 'num', text: fmtUsd(x.tvl_usd) }), el('td', { class: 'mono-red', text: x.reason }));
              }))
            )
          )
        )
      )
    );
  }

  function render() {
    var ae = document.activeElement, wasQ = ae && ae.className === 'search-input', pos = wasQ ? ae.selectionStart : null;
    rootEl.innerHTML = '';
    rootEl.appendChild(renderMasthead());
    var body = el('main', { id: 'main-workspace', class: 'page-body', tabindex: '-1' });
    if (state.tab === 'radar') {
      var visible = filteredRows();
      body.appendChild(renderKpis(visible));
      body.appendChild(renderToolbar(visible));
      body.appendChild(el('div', { class: 'workspace' + (state.selected ? ' has-detail' : '') }, renderBoardTable(visible), state.selected ? renderDetail(state.selected) : null));
    } else if (state.tab === 'live') {
      body.appendChild(renderLiveTab());
    } else {
      body.appendChild(renderMethodTab());
    }
    body.appendChild(el('footer', { class: 'footer-bar' },
      el('span', { text: 'Source: ' + DATA.source }),
      el('span', { text: 'Offline static radar · Zero network calls · Model & UI share dashboard/model.js' })
    ));
    rootEl.appendChild(body);
    if (wasQ) { var ni = rootEl.querySelector('.search-input'); if (ni) { ni.focus(); if (pos !== null) ni.setSelectionRange(pos, pos); } }
  }

  readHash();
  window.addEventListener('hashchange', function () { readHash(); render(); });
  render();
})();
