// Meridian Token Launch Radar v2 — Interactive Offline Dashboard Controller
(function () {
  'use strict';

  var DATA = window.RADAR, MODEL = window.TOKEN_RADAR_MODEL, rootEl = document.getElementById('app');
  if (!DATA || !MODEL || !rootEl) return;

  var state = {
    tab: 'radar', tier: 'all', verdict: 'all', macro: 'all', q: '',
    sort: 'rank', dir: 1, selected: DATA.rows.length ? DATA.rows[0].slug : null,
    userCapital: DATA.params.userCapital,
    airdropSharePct: DATA.params.airdropSharePct,
    activeTvlSharePct: DATA.params.activeTvlSharePct,
    oddsWeight: DATA.params.oddsWeight
  };
  (function initFromHash() {
    var raw = (window.location.hash || '').replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('verdict')) state.verdict = p.get('verdict');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir')) state.dir = Number(p.get('dir')) || -1;
    if (p.get('p')) state.selected = p.get('p');
  })();

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n), sg = n < 0 ? '-' : '';
    if (a >= 1e9) return sg + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sg + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return sg + '$' + Math.round(a / 1e3) + 'K';
    return sg + '$' + (a >= 10 ? Math.round(a) : a.toFixed(2));
  }
  function fmtHr(n) { return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(1) + '/hr'; }
  function fmtPct(n) { return Math.round(n * 100) + '%'; }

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

  function liveEcon(r) {
    return MODEL.computeFarmEconomics(
      { tvl_usd: r.tvl_usd, category: r.category, chains: r.chains },
      r.conditional_fdv_usd, r.launch_odds, r.age_days,
      {
        userCapital: state.userCapital,
        airdropSharePct: state.airdropSharePct,
        activeTvlSharePct: state.activeTvlSharePct,
        oddsWeight: state.oddsWeight
      }
    );
  }

  function verdictBadge(v) {
    var cls = v === 'FARM' ? 'badge-farm' : (v === 'SELECTIVE' ? 'badge-sel' : 'badge-pass');
    return el('span', { class: 'badge ' + cls, text: v });
  }

  // Inline SVG Log-Log Size Curve Scatter Plot (128 traded peers + fitted Huber curve + selected protocol)
  function renderSizeCurveSvg(selectedRow, width, height) {
    var peers = DATA.valueModel.peerPoints || [];
    var vm = DATA.valueModel;
    var pad = { l: 48, r: 14, t: 14, b: 28 };
    var W = width || 410, H = height || 195;
    var minX = Math.log10(1e7), maxX = Math.log10(4e10);
    var minY = Math.log10(5e5), maxY = Math.log10(4e10);
    function sx(tvl) {
      var x = Math.log10(Math.max(1e7, Math.min(4e10, tvl)));
      return pad.l + ((x - minX) / (maxX - minX)) * (W - pad.l - pad.r);
    }
    function sy(mc) {
      var y = Math.log10(Math.max(5e5, Math.min(4e10, mc)));
      return H - pad.b - ((y - minY) / (maxY - minY)) * (H - pad.t - pad.b);
    }

    var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="display:block">'];
    // Grid lines
    [1e7, 1e8, 1e9, 1e10].forEach(function (v) {
      var x = sx(v).toFixed(1);
      parts.push('<line x1="' + x + '" y1="' + pad.t + '" x2="' + x + '" y2="' + (H - pad.b) + '" stroke="#e6dfd1" stroke-width="1"/>');
      parts.push('<text x="' + x + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9" fill="#758090" font-family="monospace">' + fmtUsd(v) + '</text>');
    });
    [1e6, 1e7, 1e8, 1e9, 1e10].forEach(function (v) {
      var y = sy(v).toFixed(1);
      parts.push('<line x1="' + pad.l + '" y1="' + y + '" x2="' + (W - pad.r) + '" y2="' + y + '" stroke="#e6dfd1" stroke-width="1"/>');
      parts.push('<text x="' + (pad.l - 5) + '" y="' + (Number(y) + 3) + '" text-anchor="end" font-size="9" fill="#758090" font-family="monospace">' + fmtUsd(v) + '</text>');
    });

    // Fitted Huber curve line (for selected macro sector or global)
    var secAdj = selectedRow ? (vm.sectorEffects[selectedRow.macro] || 0) : 0;
    var x1 = 1.2e7, x2 = 2.5e10;
    var y1 = Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x1) - vm.muLt) + secAdj);
    var y2 = Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x2) - vm.muLt) + secAdj);
    parts.push('<line x1="' + sx(x1).toFixed(1) + '" y1="' + sy(y1).toFixed(1) + '" x2="' + sx(x2).toFixed(1) + '" y2="' + sy(y2).toFixed(1) + '" stroke="#b5651d" stroke-width="2" stroke-dasharray="5,3"/>');

    // Plot all 128 traded peers (highlight same macro sector)
    for (var i = 0; i < peers.length; i++) {
      var p = peers[i];
      var same = selectedRow && p.macro === selectedRow.macro;
      var cx = sx(p.tvl_usd).toFixed(1), cy = sy(p.mcap_usd).toFixed(1);
      parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (same ? 3.5 : 2.3) + '" fill="' + (same ? '#0d6e52' : '#94a3b8') + '" opacity="' + (same ? '0.85' : '0.45') + '"><title>' + p.name + ' (' + p.category + '): TVL ' + fmtUsd(p.tvl_usd) + ', MCap ' + fmtUsd(p.mcap_usd) + '</title></circle>');
    }

    // Selected protocol marker (conditional FDV + vertical drop to odds-adjusted EV)
    if (selectedRow) {
      var px = sx(selectedRow.tvl_usd).toFixed(1);
      var pyCond = sy(selectedRow.conditional_fdv_usd).toFixed(1);
      var pyEv = sy(selectedRow.implied_value_usd).toFixed(1);
      parts.push('<line x1="' + px + '" y1="' + pyCond + '" x2="' + px + '" y2="' + pyEv + '" stroke="#b5651d" stroke-width="2"/>');
      parts.push('<circle cx="' + px + '" cy="' + pyCond + '" r="5.5" fill="#fffdf8" stroke="#b5651d" stroke-width="2.2"/>');
      parts.push('<circle cx="' + px + '" cy="' + pyEv + '" r="4.5" fill="#b5651d"/>');
    }

    // Legend
    parts.push('<text x="' + (pad.l + 4) + '" y="' + (pad.t + 10) + '" font-size="9.5" fill="#525d6c" font-family="sans-serif">Log-Log Size Curve: MCap ~ TVL^' + vm.tvlSlope + (selectedRow ? ' · ' + selectedRow.macro + ' peers (teal)' : ' · 128 traded peers') + '</text>');
    parts.push('</svg>');
    return parts.join('');
  }

  function renderDetail(row) {
    if (!row) return null;
    var econ = liveEcon(row);
    var maxWf = Math.max(1, econ.gross_usd, econ.total_cost_usd, Math.abs(econ.net_usd));

    return el('aside', { class: 'panel detail-pane' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('h2', { text: row.name }),
          el('div', { class: 'detail-sub', text: '#' + row.rank + ' [P10-P90: #' + row.rank_p10 + '-#' + row.rank_p90 + '] · ' + row.category + ' (' + row.macro + ') · ' + (row.chains || []).slice(0, 4).join(', ') })
        ),
        verdictBadge(econ.verdict)
      ),
      el('div', { class: 'detail-body' },
        el('div', { class: 'mini-grid' },
          el('div', { class: 'mini-box' },
            el('div', { class: 'mini-k', text: 'Odds-Adj EV' }),
            el('div', { class: 'mini-v', text: fmtUsd(row.implied_value_usd) }),
            el('div', { class: 'mini-s', text: 'Boot: ' + fmtUsd(row.boot_p10_usd) + '-' + fmtUsd(row.boot_p90_usd) })
          ),
          el('div', { class: 'mini-box' },
            el('div', { class: 'mini-k', text: 'Cond. FDV' }),
            el('div', { class: 'mini-v', text: fmtUsd(row.conditional_fdv_usd) }),
            el('div', { class: 'mini-s', text: 'IQR: ' + fmtUsd(row.cond_low_usd) + '-' + fmtUsd(row.cond_high_usd) })
          ),
          el('div', { class: 'mini-box' },
            el('div', { class: 'mini-k', text: 'Peer Launch Odds' }),
            el('div', { class: 'mini-v', text: fmtPct(row.launch_odds) }),
            el('div', { class: 'mini-s', text: 'LogReg AUC ' + DATA.oddsModel.cvAuc })
          )
        ),
        el('div', null,
          el('div', { class: 'sec-title', text: 'Protocol on Fitted Size Curve (hollow = Cond. FDV, solid = Odds-Adj EV)' }),
          el('div', { class: 'svg-box', html: renderSizeCurveSvg(row, 410, 185) })
        ),
        el('div', null,
          el('div', { class: 'sec-title', text: 'Pro-Rata Farm Economics Waterfall ($' + state.userCapital + ' capital, ' + econ.hold_days + 'd hold, ' + econ.total_hours + 'h active)' }),
          el('div', { class: 'waterfall' },
            el('div', { class: 'wf-row' },
              el('span', { text: 'Gross Airdrop EV' }),
              el('div', { class: 'wf-bar-wrap' }, el('div', { class: 'wf-bar gross', style: 'width:' + Math.min(100, (econ.gross_usd / maxWf) * 100) + '%' })),
              el('strong', { style: 'text-align:right;font-family:var(--mono)', text: fmtUsd(econ.gross_usd) })
            ),
            el('div', { class: 'wf-row' },
              el('span', { text: 'Gas + Fees + Opp' }),
              el('div', { class: 'wf-bar-wrap' }, el('div', { class: 'wf-bar cost', style: 'width:' + Math.min(100, (econ.total_cost_usd / maxWf) * 100) + '%' })),
              el('strong', { style: 'text-align:right;font-family:var(--mono)', text: '-' + fmtUsd(econ.total_cost_usd) })
            ),
            el('div', { class: 'wf-row' },
              el('span', { text: 'Net Profit (' + fmtHr(econ.net_per_hour) + ')' }),
              el('div', { class: 'wf-bar-wrap' }, el('div', { class: 'wf-bar ' + (econ.net_usd >= 0 ? 'net-pos' : 'net-neg'), style: 'width:' + Math.min(100, (Math.abs(econ.net_usd) / maxWf) * 100) + '%' })),
              el('strong', { style: 'text-align:right;font-family:var(--mono)', text: fmtUsd(econ.net_usd) })
            )
          )
        ),
        el('div', null,
          el('div', { class: 'sec-title', text: '5-Step Costed Farming Plan (' + econ.chain + ' · ' + econ.chain_tier + ')' }),
          el('div', { class: 'step-list' },
            row.farm_plan.map(function (st, i) {
              return el('div', { class: 'step-card' },
                el('div', { class: 'step-top' },
                  el('span', { class: 'step-title', text: (i + 1) + '. ' + st.title }),
                  el('span', { class: 'step-meta', text: st.cost + ' · ' + st.time })
                ),
                el('div', { class: 'step-body', text: st.action })
              );
            })
          )
        )
      )
    );
  }

  function renderRadarTab() {
    var enriched = DATA.rows.map(function (r) { return { r: r, e: liveEcon(r) }; });
    var vCnt = { FARM: 0, SELECTIVE: 0, PASS: 0 };
    enriched.forEach(function (x) { vCnt[x.e.verdict]++; });

    var q = state.q.trim().toLowerCase();
    var filtered = enriched.filter(function (x) {
      var r = x.r, e = x.e;
      if (state.tier === 'watchlist' && !r.in_watchlist) return false;
      if (state.tier === 'early' && r.in_watchlist) return false;
      if (state.verdict !== 'all' && e.verdict !== state.verdict) return false;
      if (state.macro !== 'all' && r.macro !== state.macro) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });

    filtered.sort(function (a, b) {
      var k = state.sort, d = state.dir;
      var va = k === 'net_per_hour' ? a.e.net_per_hour : a.r[k];
      var vb = k === 'net_per_hour' ? b.e.net_per_hour : b.r[k];
      return va !== vb ? (va - vb) * d : a.r.rank - b.r.rank;
    });

    var maxEv = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
    var selRow = null;
    for (var i = 0; i < filtered.length; i++) if (filtered[i].r.slug === state.selected) { selRow = filtered[i].r; break; }
    if (!selRow && filtered.length) selRow = filtered[0].r;

    var vm = DATA.valueModel, om = DATA.oddsModel;
    var kpis = el('div', { class: 'kpi-strip' },
      el('div', { class: 'kpi-card' },
        el('div', { class: 'kpi-label', text: 'Ranked Pre-Token Board' }),
        el('div', { class: 'kpi-val', text: DATA.audit.ranked_pre_token + ' Protocols' }),
        el('div', { class: 'kpi-sub', text: DATA.audit.watchlist_count + '/' + DATA.audit.watchlist_total + ' Watchlist + ' + DATA.audit.early_count + ' Early · 0 Leaks' })
      ),
      el('div', { class: 'kpi-card' },
        el('div', { class: 'kpi-label', text: 'Huber Size-Curve (Blind Validated)' }),
        el('div', { class: 'kpi-val accent', text: 'WF x' + vm.wf.mult_miss + ' (vs x' + vm.starterWf.mult_miss + ')' }),
        el('div', { class: 'kpi-sub', text: 'MCap ~ TVL^' + vm.tvlSlope + ' · 5-Fold CV x' + vm.cv.mult_miss + ' · rho ' + vm.cv.spearman })
      ),
      el('div', { class: 'kpi-card' },
        el('div', { class: 'kpi-label', text: 'Peer Launch Odds (LogReg)' }),
        el('div', { class: 'kpi-val green', text: 'AUC ' + om.cvAuc + ' / WF ' + om.wfAuc }),
        el('div', { class: 'kpi-sub', text: 'Brier ' + om.cvBrier + ' across ' + om.n + ' DeFi peers (' + fmtPct(om.baseRate) + ' base)' })
      ),
      el('div', { class: 'kpi-card' },
        el('div', { class: 'kpi-label', text: 'Live Farm Verdicts ($' + state.userCapital + ' Cap)' }),
        el('div', { class: 'kpi-val', text: vCnt.FARM + ' FARM · ' + vCnt.SELECTIVE + ' SEL · ' + vCnt.PASS + ' PASS' }),
        el('div', { class: 'kpi-sub', text: 'Pro-rata diluted net $/hr after gas, fees & 5% opp' })
      )
    );

    var macros = ['all', 'Yield', 'Trading', 'Credit', 'RWA', 'Infra', 'Staking', 'Other'];
    var toolbar = el('div', { class: 'toolbar' },
      el('div', { class: 'toolbar-row' },
        el('input', { class: 'search-input', type: 'search', placeholder: 'Filter protocol, category, or chain...', value: state.q, oninput: function (ev) { state.q = ev.target.value; render(); } }),
        el('div', { class: 'seg-group' },
          ['all', 'watchlist', 'early'].map(function (t) {
            return el('button', { class: 'seg-btn' + (state.tier === t ? ' active' : ''), text: t === 'all' ? 'All (' + DATA.rows.length + ')' : (t === 'watchlist' ? 'Watchlist (40)' : 'Early (152)'), onclick: function () { state.tier = t; render(); } });
          })
        ),
        el('div', { class: 'seg-group' },
          ['all', 'FARM', 'SELECTIVE', 'PASS'].map(function (v) {
            return el('button', { class: 'seg-btn' + (state.verdict === v ? ' active' : ''), text: v === 'all' ? 'All Verdicts' : v, onclick: function () { state.verdict = v; render(); } });
          })
        ),
        el('select', { class: 'sel-input', onchange: function (ev) { state.macro = ev.target.value; render(); } },
          macros.map(function (m) {
            var opt = el('option', { value: m, text: m === 'all' ? 'All Sectors' : m });
            if (state.macro === m) opt.selected = true;
            return opt;
          })
        )
      ),
      el('div', { class: 'slider-bar' },
        el('div', { class: 'slider-item' },
          el('div', { class: 'slider-top' }, el('span', { text: 'Farm Capital' }), el('strong', { text: '$' + state.userCapital })),
          el('input', { type: 'range', min: 250, max: 10000, step: 250, value: state.userCapital, oninput: function (ev) { state.userCapital = Number(ev.target.value); render(); } })
        ),
        el('div', { class: 'slider-item' },
          el('div', { class: 'slider-top' }, el('span', { text: 'Airdrop Pool %' }), el('strong', { text: state.airdropSharePct + '%' })),
          el('input', { type: 'range', min: 2, max: 12, step: 0.5, value: state.airdropSharePct, oninput: function (ev) { state.airdropSharePct = Number(ev.target.value); render(); } })
        ),
        el('div', { class: 'slider-item' },
          el('div', { class: 'slider-top' }, el('span', { text: 'Active Farming TVL %' }), el('strong', { text: state.activeTvlSharePct + '%' })),
          el('input', { type: 'range', min: 15, max: 80, step: 5, value: state.activeTvlSharePct, oninput: function (ev) { state.activeTvlSharePct = Number(ev.target.value); render(); } })
        ),
        el('div', { class: 'slider-item' },
          el('div', { class: 'slider-top' }, el('span', { text: 'Launch Odds Weight' }), el('strong', { text: state.oddsWeight.toFixed(1) + 'x' })),
          el('input', { type: 'range', min: 0, max: 1.5, step: 0.1, value: state.oddsWeight, oninput: function (ev) { state.oddsWeight = Number(ev.target.value); render(); } })
        )
      )
    );

    function thSort(label, key, num) {
      var active = state.sort === key;
      return el('th', {
        class: 'sortable' + (num ? ' num' : ''),
        text: label + (active ? (state.dir > 0 ? ' ▲' : ' ▼') : ''),
        onclick: function () { if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; } render(); }
      });
    }

    var table = el('div', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('span', { class: 'panel-title', text: 'Pre-Token Launch Board (' + filtered.length + ' shown)' }),
        el('span', { class: 'panel-meta', text: 'Ranked by Odds-Adjusted Expected Launch Value · Click any row for peer curve & farm waterfall' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'radar-table' },
          el('thead', null, el('tr', null,
            thSort('Rank [CI]', 'rank', false),
            el('th', { text: 'Protocol' }),
            el('th', { text: 'Sector' }),
            thSort('TVL', 'tvl_usd', true),
            thSort('Cond. FDV', 'conditional_fdv_usd', true),
            thSort('Odds', 'launch_odds', true),
            thSort('Odds-Adj EV', 'implied_value_usd', true),
            thSort('Verdict ($/hr)', 'net_per_hour', true)
          )),
          el('tbody', null,
            filtered.slice(0, 120).map(function (x) {
              var r = x.r, e = x.e;
              return el('tr', {
                class: selRow && selRow.slug === r.slug ? 'selected' : '',
                onclick: function () { state.selected = r.slug; render(); }
              },
                el('td', null, el('div', { class: 'rank-cell' },
                  el('span', { class: 'rank-num', text: '#' + r.rank }),
                  el('span', { class: 'rank-ci', text: '[' + r.rank_p10 + '-' + r.rank_p90 + ']' })
                )),
                el('td', null, el('div', { class: 'proto-cell' },
                  el('div', { class: 'proto-top' },
                    el('span', { class: 'proto-name', text: r.name }),
                    r.in_watchlist ? el('span', { class: 'badge badge-wl', text: 'WL' }) : el('span', { class: 'badge badge-early', text: 'Early' })
                  ),
                  el('div', { class: 'proto-chains', text: r.category + ' · ' + (r.chains || []).slice(0, 3).join(', ') })
                )),
                el('td', null, el('span', { class: 'badge badge-cat', text: r.macro })),
                el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
                el('td', { class: 'num', text: fmtUsd(r.conditional_fdv_usd) }),
                el('td', { class: 'num', text: fmtPct(r.launch_odds) }),
                el('td', { class: 'num' }, el('div', { class: 'val-stack' },
                  el('span', { class: 'val-main', text: fmtUsd(r.implied_value_usd) }),
                  el('div', { class: 'val-bar-bg' }, el('div', { class: 'val-bar-fill', style: 'width:' + Math.max(4, Math.round((r.implied_value_usd / maxEv) * 100)) + '%' }))
                )),
                el('td', { class: 'num' }, el('div', { class: 'verdict-cell' },
                  verdictBadge(e.verdict),
                  el('span', { class: 'verdict-hr', text: fmtHr(e.net_per_hour) })
                ))
              );
            })
          )
        )
      )
    );

    return el('div', null, kpis, toolbar, el('div', { class: 'workspace has-detail' }, table, renderDetail(selRow)));
  }

  function renderProofTab() {
    var vm = DATA.valueModel, om = DATA.oddsModel;
    return el('div', null,
      el('div', { class: 'two-col' },
        el('div', { class: 'panel' },
          el('div', { class: 'panel-head' },
            el('span', { class: 'panel-title', text: 'Value Model Double Held-Out Ablation (n=128 Priced Peers)' }),
            el('span', { class: 'panel-meta', text: 'Walk-Fwd cutoff: ' + vm.wfCutoff + ' (n=' + vm.wfTestN + ')' })
          ),
          el('div', { class: 'table-wrap' },
            el('table', { class: 'radar-table' },
              el('thead', null, el('tr', null,
                el('th', { text: 'Specification' }),
                el('th', { class: 'num', text: '5-Fold Miss' }),
                el('th', { class: 'num', text: 'Walk-Fwd Miss' }),
                el('th', { class: 'num', text: 'CV Spearman' }),
                el('th', { text: 'Decision' })
              )),
              el('tbody', null, vm.ablation.map(function (a) {
                var bCls = a.status === 'selected' ? 'badge-farm' : (a.status === 'rejected' ? 'badge-rej' : 'badge-pass');
                return el('tr', null,
                  el('td', { text: a.name }),
                  el('td', { class: 'num', text: 'x' + a.cv_miss }),
                  el('td', { class: 'num', text: 'x' + a.wf_miss }),
                  el('td', { class: 'num', text: String(a.cv_rho) }),
                  el('td', null, el('span', { class: 'badge ' + bCls, text: a.status.toUpperCase() }))
                );
              }))
            )
          )
        ),
        el('div', { class: 'panel' },
          el('div', { class: 'panel-head' },
            el('span', { class: 'panel-title', text: 'Token-Launch Odds Calibration (n=' + om.n + ' DeFi Peers)' }),
            el('span', { class: 'panel-meta', text: 'CV AUC ' + om.cvAuc + ' · Brier ' + om.cvBrier + ' · WF AUC ' + om.wfAuc })
          ),
          el('div', { class: 'table-wrap' },
            el('table', { class: 'radar-table' },
              el('thead', null, el('tr', null,
                el('th', { text: 'Predicted Odds Bucket' }),
                el('th', { class: 'num', text: 'Peers (n)' }),
                el('th', { class: 'num', text: 'Mean Predicted' }),
                el('th', { class: 'num', text: 'Observed Token Rate' })
              )),
              el('tbody', null, om.buckets.map(function (b) {
                return el('tr', null,
                  el('td', { text: b.range }),
                  el('td', { class: 'num', text: String(b.n) }),
                  el('td', { class: 'num', text: fmtPct(b.pred) }),
                  el('td', { class: 'num', text: fmtPct(b.actual) })
                );
              }))
            )
          )
        )
      ),
      el('div', { class: 'panel' },
        el('div', { class: 'panel-head' },
          el('span', { class: 'panel-title', text: 'Empirical Size Curve: All 128 Priced DeFi Peers (Huber IRLS b=' + vm.tvlSlope + ')' }),
          el('span', { class: 'panel-meta', text: 'Sublinear scaling explains why linear MCap/TVL overvalues $1B+ TVL curators by 2x-4x' })
        ),
        el('div', { style: 'padding:12px', html: renderSizeCurveSvg(null, 900, 260) })
      )
    );
  }

  function renderLedgerTab() {
    var a = DATA.audit;
    return el('div', null,
      el('div', { class: 'lane-grid' },
        el('div', { class: 'lane-card' },
          el('div', { class: 'kpi-label', text: 'Lane 1 · Ranked Pre-Token' }),
          el('div', { class: 'lane-num', style: 'color:var(--green)', text: String(a.ranked_pre_token) }),
          el('div', { class: 'kpi-sub', text: a.watchlist_count + ' Watchlist + ' + a.early_count + ' Early · 0 Leaks' })
        ),
        el('div', { class: 'lane-card' },
          el('div', { class: 'kpi-label', text: 'Lane 2 · Quarantined Derivatives' }),
          el('div', { class: 'lane-num', style: 'color:var(--accent)', text: String(a.excluded_derivatives) }),
          el('div', { class: 'kpi-sub', text: 'CEX, Bridges, Liquid Staking, Wrapped, Versioned' })
        ),
        el('div', { class: 'lane-card' },
          el('div', { class: 'kpi-label', text: 'Lane 3 · Priced Traded Peers' }),
          el('div', { class: 'lane-num', style: 'color:var(--blue)', text: String(a.priced_peers) }),
          el('div', { class: 'kpi-sub', text: 'Live mcap_usd > 0 (Value Model training & CV)' })
        ),
        el('div', { class: 'lane-card' },
          el('div', { class: 'kpi-label', text: 'Lane 4 · Unpriced Token Peers' }),
          el('div', { class: 'lane-num', text: String(a.unpriced_tokens) }),
          el('div', { class: 'kpi-sub', text: 'Has gecko_id/symbol (Odds Model training & CV)' })
        )
      ),
      el('div', { class: 'panel' },
        el('div', { class: 'panel-head' },
          el('span', { class: 'panel-title', text: 'Quarantined Untokenized Giants & Derivatives (' + DATA.excluded.length + ' excluded from Ranked Board)' }),
          el('span', { class: 'panel-meta', text: 'Total Accounted: ' + a.ranked_pre_token + ' + ' + a.excluded_derivatives + ' + ' + a.priced_peers + ' + ' + a.unpriced_tokens + ' = ' + a.total_accounted + ' / ' + a.total_snapshot })
        ),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'radar-table' },
            el('thead', null, el('tr', null,
              el('th', { text: 'Protocol' }),
              el('th', { text: 'Category' }),
              el('th', { class: 'num', text: 'TVL' }),
              el('th', { text: 'Quarantine Reason' })
            )),
            el('tbody', null, DATA.excluded.slice(0, 60).map(function (ex) {
              return el('tr', null,
                el('td', { text: ex.name + ' (' + ex.slug + ')' }),
                el('td', { text: ex.category || 'Uncategorized' }),
                el('td', { class: 'num', text: fmtUsd(ex.tvl_usd) }),
                el('td', null, el('span', { class: 'badge badge-rej', text: ex.reason }))
              );
            }))
          )
        )
      )
    );
  }

  function render() {
    var a = DATA.audit, vm = DATA.valueModel, om = DATA.oddsModel;
    rootEl.innerHTML = '';
    rootEl.appendChild(el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        el('span', { class: 'brand-mark', text: 'M' }),
        el('div', null,
          el('h1', { text: 'Meridian Token Launch Radar' }),
          el('div', { class: 'brand-sub', text: 'Huber Size-Curve Valuation · Peer-Calibrated Launch Odds · Costed Pro-Rata Farm Desk' })
        )
      ),
      el('div', { class: 'mast-right' },
        el('span', { class: 'meta-pill', text: 'Snapshot ' + DATA.meta.as_of }),
        el('span', { class: 'meta-pill ok', text: a.total_accounted + '/' + a.total_snapshot + ' Verified · 0 Leaks' }),
        el('nav', { class: 'nav-tabs' },
          [['radar', 'Radar Board'], ['proof', 'Model Proof & Ablation'], ['ledger', '758-Protocol Ledger']].map(function (t) {
            return el('button', { class: 'nav-tab' + (state.tab === t[0] ? ' active' : ''), text: t[1], onclick: function () { state.tab = t[0]; render(); } });
          })
        )
      )
    ));

    rootEl.appendChild(el('div', { class: 'integrity-strip' },
      el('span', { class: 'int-item' }, el('span', { class: 'int-dot' }), 'Ledger: ', el('span', { class: 'int-val', text: a.total_accounted + '/' + a.total_snapshot + ' (' + a.ranked_pre_token + ' ranked + ' + a.excluded_derivatives + ' quarantined + ' + a.live_tokens + ' tokenized)' })),
      el('span', { class: 'int-item' }, el('span', { class: 'int-dot' }), 'Watchlist: ', el('span', { class: 'int-val', text: a.watchlist_count + '/' + a.watchlist_total })),
      el('span', { class: 'int-item' }, el('span', { class: 'int-dot' }), 'Blind Value Miss: ', el('span', { class: 'int-val', text: 'x' + vm.cv.mult_miss + ' CV / x' + vm.wf.mult_miss + ' Walk-Fwd (Starter x' + vm.starterWf.mult_miss + ')' })),
      el('span', { class: 'int-item' }, el('span', { class: 'int-dot' }), 'Odds: ', el('span', { class: 'int-val', text: 'AUC ' + om.cvAuc + ' · Brier ' + om.cvBrier })),
      el('span', { class: 'int-item' }, el('span', { class: 'int-dot' }), 'Bootstrap: ', el('span', { class: 'int-val', text: DATA.params.bootstrapReps + 'x Rank CIs' }))
    ));

    var main = el('main', { id: 'main-workspace', class: 'page-body' },
      state.tab === 'radar' ? renderRadarTab() : (state.tab === 'proof' ? renderProofTab() : renderLedgerTab())
    );
    rootEl.appendChild(main);
  }

  render();
})();
