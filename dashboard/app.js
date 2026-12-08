// Meridian Token Launch Radar v3 — Offline Quantitative Dashboard Controller
(function () {
'use strict';

const DATA = window.RADAR, MODEL = window.TOKEN_RADAR_MODEL, rootEl = document.getElementById('app');
if (!DATA || !MODEL || !rootEl) return;

const state = {
 tab: 'radar', view: 'board', slidersOpen: false,
 tier: 'all', verdict: 'all', macro: 'all', q: '', sort: 'rank', dir: 1,
 selected: DATA.rows.length ? DATA.rows[0].slug : null, compare: [],
 userCapital: DATA.params.userCapital, airdropSharePct: DATA.params.airdropSharePct,
 activeTvlSharePct: DATA.params.activeTvlSharePct, oddsWeight: DATA.params.oddsWeight
};

(function initFromHash() {
 const raw = (window.location.hash || '').replace(/^#/, '');
 if (!raw) return;
 const p = new URLSearchParams(raw);
 ['tab', 'view', 'tier', 'verdict', 'macro', 'sort'].forEach((k) => { if (p.get(k)) state[k] = p.get(k); });
 if (p.get('sliders') === '1') state.slidersOpen = true;
 if (p.get('dir')) state.dir = Number(p.get('dir')) || -1;
 if (p.get('p')) { state.selected = p.get('p'); if (!p.get('view')) state.view = 'split'; }
 if (p.get('cmp')) state.compare = p.get('cmp').split(',').filter(Boolean).slice(0, 3);
})();

function fmtUsd(n) {
 if (n === null || n === undefined || !isFinite(n)) return 'n/a';
 const a = Math.abs(n), sg = n < 0 ? '-' : '';
 if (a >= 1e9) return `${sg}$${(a / 1e9).toFixed(2)}B`;
 if (a >= 1e6) return `${sg}$${(a / 1e6).toFixed(1)}M`;
 if (a >= 1e3) return `${sg}$${Math.round(a / 1e3)}K`;
 return `${sg}$${a >= 10 ? Math.round(a) : a.toFixed(2)}`;
}
const fmtHr = (n) => `${n < 0 ? '-$' : '$'}${Math.abs(n).toFixed(1)}/hr`;
const fmtPct = (n) => `${Math.round(n * 100)}%`;
const fmtChg = (c) => (c === null || c === undefined ? 'n/a' : `${c >= 0 ? '+' : ''}${c.toFixed(1)}%`);
const fmtRun = (d) => (d === null || d === undefined ? 'unlisted' : (d >= 365 ? `${(d / 365).toFixed(1)}y (${d}d)` : `${d}d`));

function el(tag, attrs, ...kids) {
 const node = document.createElement(tag);
 if (attrs) {
  for (const k in attrs) {
   const v = attrs[k];
   if (k === 'class') node.className = v;
   else if (k === 'text') node.textContent = v;
   else if (k === 'html') node.innerHTML = v;
   else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
   else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
 }
 for (const ch of kids) {
  if (ch === null || ch === undefined) continue;
  if (Array.isArray(ch)) ch.forEach((c) => { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  else node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
 }
 return node;
}
const div = (cls, ...kids) => el('div', cls ? { class: cls } : null, ...kids);
const span = (cls, text) => el('span', cls ? { class: cls, text } : { text });
const th = (text, cls) => el('th', cls ? { class: cls, text } : { text });
const td = (text, cls) => el('td', cls ? { class: cls, text } : { text });
const btn = (cls, text, onclick) => el('button', { class: cls, text, onclick });

const currentParams = () => ({
 userCapital: state.userCapital, airdropSharePct: state.airdropSharePct,
 activeTvlSharePct: state.activeTvlSharePct, oddsWeight: state.oddsWeight
});
const livePlan = (r) => MODEL.buildFarmPlan({ name: r.name, tvl_usd: r.tvl_usd, category: r.category, chains: r.chains }, r.conditional_fdv_usd, r.launch_odds, r.age_days, currentParams());
const liveEcon = (r) => MODEL.computeFarmEconomics({ tvl_usd: r.tvl_usd, category: r.category, chains: r.chains }, r.conditional_fdv_usd, r.launch_odds, r.age_days, currentParams());
const verdictBadge = (v) => span(`badge ${v === 'FARM' ? 'badge-farm' : (v === 'SELECTIVE' ? 'badge-sel' : 'badge-pass')}`, v);

function toggleCompare(slug, ev) {
 if (ev) ev.stopPropagation();
 const idx = state.compare.indexOf(slug);
 if (idx >= 0) state.compare.splice(idx, 1);
 else { if (state.compare.length >= 3) state.compare.shift(); state.compare.push(slug); }
 render();
}

function renderSizeCurveSvg(sel, W, H) {
 const peers = DATA.valueModel.peerPoints || [], vm = DATA.valueModel, pad = { l: 46, r: 12, t: 13, b: 24 };
 const minX = 7, maxX = Math.log10(4e10), minY = Math.log10(5e5), maxY = maxX;
 const sx = (tvl) => pad.l + ((Math.log10(Math.max(1e7, Math.min(4e10, tvl))) - minX) / (maxX - minX)) * (W - pad.l - pad.r);
 const sy = (mc) => H - pad.b - ((Math.log10(Math.max(5e5, Math.min(4e10, mc))) - minY) / (maxY - minY)) * (H - pad.t - pad.b);
 const out = [`<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">`];
 [1e7, 1e8, 1e9, 1e10].forEach((v) => {
  const x = sx(v).toFixed(1);
  out.push(`<line x1="${x}" y1="${pad.t}" x2="${x}" y2="${H - pad.b}" stroke="#e6dfd1"/><text x="${x}" y="${H - 6}" text-anchor="middle" font-size="8.8" fill="#717d8e" font-family="monospace">${fmtUsd(v)}</text>`);
 });
 [1e6, 1e7, 1e8, 1e9, 1e10].forEach((v) => {
  const y = sy(v).toFixed(1);
  out.push(`<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="#e6dfd1"/><text x="${pad.l - 5}" y="${Number(y) + 3}" text-anchor="end" font-size="8.8" fill="#717d8e" font-family="monospace">${fmtUsd(v)}</text>`);
 });
 const secAdj = sel ? (vm.sectorEffects[sel.macro] || 0) : 0, x1 = 1.2e7, x2 = 2.5e10;
 const y1 = Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x1) - vm.muLt) + secAdj);
 const y2 = Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x2) - vm.muLt) + secAdj);
 out.push(`<line x1="${sx(x1).toFixed(1)}" y1="${sy(y1).toFixed(1)}" x2="${sx(x2).toFixed(1)}" y2="${sy(y2).toFixed(1)}" stroke="#b46218" stroke-width="2" stroke-dasharray="5,3"/>`);
 for (const p of peers) {
  const same = sel && p.macro === sel.macro;
  out.push(`<circle cx="${sx(p.tvl_usd).toFixed(1)}" cy="${sy(p.mcap_usd).toFixed(1)}" r="${same ? 3.3 : 2.1}" fill="${same ? '#0c6b50' : '#94a3b8'}" opacity="${same ? '0.85' : '0.42'}"><title>${p.name}: TVL ${fmtUsd(p.tvl_usd)}, MCap ${fmtUsd(p.mcap_usd)}</title></circle>`);
 }
 if (sel) {
  const px = sx(sel.tvl_usd).toFixed(1), pyC = sy(sel.conditional_fdv_usd).toFixed(1), pyE = sy(sel.implied_value_usd).toFixed(1);
  out.push(`<line x1="${px}" y1="${pyC}" x2="${px}" y2="${pyE}" stroke="#b46218" stroke-width="2"/><circle cx="${px}" cy="${pyC}" r="5" fill="#fffdf9" stroke="#b46218" stroke-width="2.1"/><circle cx="${px}" cy="${pyE}" r="4.2" fill="#b46218"/>`);
  out.push(`<text x="${Math.min(W - 90, Number(px) + 7)}" y="${Number(pyE) + 3}" font-size="9" font-weight="700" fill="#b46218" font-family="sans-serif">${sel.name}</text>`);
 }
 out.push(`<text x="${pad.l + 4}" y="${pad.t + 9}" font-size="9" fill="#4f5b6b" font-family="sans-serif">Huber MCap ~ TVL^${vm.tvlSlope}${sel ? ` · ${sel.macro} peers (teal) · hollow=Cond FDV, solid=Implied EV` : ' · 128 priced traded peers'}</text></svg>`);
 return out.join('');
}

function renderDetail(row) {
 if (!row) return null;
 const plan = livePlan(row), econ = plan.economics, maxWf = Math.max(1, econ.gross_usd, econ.total_cost_usd, Math.abs(econ.net_usd));
 const wfBar = (lbl, cls, val, txt) => div('wf-row', span('', lbl), div('wf-bar-wrap', el('div', { class: `wf-bar ${cls}`, style: `width:${Math.min(100, (Math.abs(val) / maxWf) * 100)}%` })), el('strong', { style: 'text-align:right;font-family:var(--mono)', text: txt }));
 const mBox = (k, v, s) => div('mini-box', div('mini-k', k), div('mini-v', v), div('mini-s', s));
 return el('aside', { class: 'panel detail-pane' },
  div('detail-head',
   div('', el('h2', { text: row.name }), div('detail-sub', `#${row.rank} [90% CI #${row.rank_p10}-#${row.rank_p90}] · Records no token (${fmtRun(row.age_days)}) · 7d ${fmtChg(row.change_7d)} · ${row.category}`)),
   el('div', { style: 'display:flex;align-items:center;gap:6px' }, verdictBadge(econ.verdict), btn('cmp-btn', '✕', () => { state.view = 'board'; render(); }))
  ),
  div('detail-body',
   div('mini-grid',
    mBox('Implied Launch EV', fmtUsd(row.implied_value_usd), `Boot ${fmtUsd(row.boot_p10_usd)}-${fmtUsd(row.boot_p90_usd)}`),
    mBox('Conditional FDV', fmtUsd(row.conditional_fdv_usd), `IQR ${fmtUsd(row.cond_low_usd)}-${fmtUsd(row.cond_high_usd)}`),
    mBox('Peer Launch Odds', fmtPct(row.launch_odds), `LogReg AUC ${DATA.oddsModel.cvAuc}`)
   ),
   div('decomp-bar', el('strong', { text: 'Value Formula:' }), `TVL Base ${fmtUsd(row.tvl_base_usd)}`, span('', '×'), `Sector ${row.sector_mult.toFixed(2)}x`, span('', '×'), `7d/Run ${row.dyn_mult.toFixed(3)}x`, span('', '='), fmtUsd(row.conditional_fdv_usd), span('', '×'), `${fmtPct(row.launch_odds)} Odds`, span('', '='), el('strong', { style: 'color:var(--acc)', text: fmtUsd(row.implied_value_usd) })),
   div('', div('sec-title', 'Protocol on Empirical Peer Size Curve (n=128 Traded Comps)'), el('div', { class: 'svg-box', html: renderSizeCurveSvg(row, 420, 146) })),
   div('',
    div('sec-title', `Two-Tranche Cost Waterfall ($${state.userCapital} on ${econ.chain} · ${econ.hold_days}d hold · ${econ.total_hours}h)`),
    div('waterfall',
     wfBar('Gross EV (Pro-Rata+Tier)', 'gross', econ.gross_usd, fmtUsd(econ.gross_usd)),
     wfBar('Gas + Fees + Net Opp', 'cost', econ.total_cost_usd, `-${fmtUsd(econ.total_cost_usd)}`),
     wfBar(`Net (${fmtHr(econ.net_per_hour)})`, econ.net_usd >= 0 ? 'net-pos' : 'net-neg', econ.net_usd, fmtUsd(econ.net_usd))
    )
   ),
   div('',
    div('sec-title', `5-Step Costed & Timed Farming Plan (${econ.chain} · ${econ.chain_tier})`),
    div('step-list', plan.steps.map((st, i) => div('step-card', div('step-top', span('step-title', `${i + 1}. ${st.title}`), span('step-meta', `${st.cost} · ${st.time}`)), div('step-body', st.action))))
   )
  )
 );
}

function renderCompareTray(bySlug) {
 const items = state.compare.map((s) => bySlug[s]).filter(Boolean);
 if (!items.length) return null;
 const kv = (k, v, col) => el('span', null, k, el('b', col ? { style: `color:${col}`, text: v } : { text: v }));
 return div('cmp-tray',
  div('cmp-head', span('picks-lbl', `Side-by-Side Farm & Valuation Comparison (${items.length}/3 Selected)`), btn('cmp-btn', 'Clear Compare', () => { state.compare = []; render(); })),
  div('cmp-grid', items.map(({ r, e }) => div('cmp-card',
   div('cmp-top', div('', el('strong', { text: `#${r.rank} ${r.name} ` }), span(`badge ${r.in_watchlist ? 'badge-wl' : 'badge-early'}`, r.in_watchlist ? 'WL' : 'Early')), verdictBadge(e.verdict)),
   div('cmp-metrics', kv('TVL: ', fmtUsd(r.tvl_usd)), kv('Implied EV: ', fmtUsd(r.implied_value_usd)), kv('7d Δ: ', fmtChg(r.change_7d)), kv('No-Token: ', fmtRun(r.age_days)), kv('Route: ', `${e.chain} (-$${e.total_cost_usd.toFixed(0)})`), kv('Return: ', `${fmtHr(e.net_per_hour)} (${e.total_hours}h)`, 'var(--grn)'))
  )))
 );
}

function renderRadarTab() {
 const bySlug = {}, vCnt = { FARM: 0, SELECTIVE: 0, PASS: 0 };
 const enriched = DATA.rows.map((r) => { const obj = { r, e: liveEcon(r) }; bySlug[r.slug] = obj; vCnt[obj.e.verdict]++; return obj; });
 const topPicks = enriched.slice().sort((a, b) => b.e.net_per_hour - a.e.net_per_hour);
 const ribbon = topPicks.filter((x) => x.r.in_watchlist && x.e.net_per_hour >= 15).slice(0, 3).concat(topPicks.filter((x) => !x.r.in_watchlist).slice(0, 3));

 const q = state.q.trim().toLowerCase();
 const filtered = enriched.filter(({ r, e }) => {
  if (state.tier === 'watchlist' && !r.in_watchlist) return false;
  if (state.tier === 'early' && r.in_watchlist) return false;
  if (state.verdict !== 'all' && e.verdict !== state.verdict) return false;
  if (state.macro !== 'all' && r.macro !== state.macro) return false;
  return !q || `${r.name} ${r.slug} ${r.category} ${(r.chains || []).join(' ')}`.toLowerCase().includes(q);
 }).sort((a, b) => {
  const k = state.sort, va = k === 'net_per_hour' ? a.e.net_per_hour : (a.r[k] === null ? -1e15 : a.r[k]);
  const vb = k === 'net_per_hour' ? b.e.net_per_hour : (b.r[k] === null ? -1e15 : b.r[k]);
  return va !== vb ? (va - vb) * state.dir : a.r.rank - b.r.rank;
 });

 const maxEv = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
 const selObj = filtered.find((x) => x.r.slug === state.selected) || filtered[0];
 const selRow = selObj ? selObj.r : null, vm = DATA.valueModel, om = DATA.oddsModel, showSplit = state.view === 'split' && !!selRow;

 const kpi = (lbl, val, cls, sub) => div('kpi-card', div('kpi-label', lbl), div(`kpi-val${cls ? ' ' + cls : ''}`, val), div('kpi-sub', sub));
 const kpis = div('kpi-strip',
  kpi('Pre-Token Radar (Records No Token)', `${DATA.audit.ranked_pre_token} Protocols`, '', `${DATA.audit.watchlist_count}/40 Watchlist + ${DATA.audit.early_count} Early <$50M · 0 Leaks`),
  kpi('TVL + 7d Growth + No-Token Run Model', `WF x${vm.wf.mult_miss} vs x${vm.starterWf.mult_miss}`, 'accent', `Huber MCap ~ TVL^${vm.tvlSlope} · 5-Fold CV x${vm.cv.mult_miss} (-41% WF err)`),
  kpi('Peer Token-Launch Odds (LogReg)', `CV AUC ${om.cvAuc}`, 'green', `Walk-Fwd AUC ${om.wfAuc} · Brier ${om.cvBrier} (n=${om.n} peers)`),
  kpi(`Two-Tranche Farm Desk ($${state.userCapital})`, `${vCnt.FARM} FARM · ${vCnt.SELECTIVE} SEL · ${vCnt.PASS} PASS`, '', '75% pro-rata + 25% wallet-tier net $/hr after gas & opp')
 );

 const picksBar = div('picks-strip', span('picks-lbl', 'Top Net-$/hr Picks:'), ribbon.map((x) =>
  el('button', { class: 'pick-chip', onclick: () => { state.selected = x.r.slug; state.view = 'split'; render(); } }, span('', `${x.r.in_watchlist ? '[WL] ' : '[Early] '}${x.r.name}`), el('strong', { text: fmtHr(x.e.net_per_hour) }))
 ));

 const mkSlider = (lbl, valTxt, min, max, step, val, fn) => div('slider-item', div('slider-top', span('', lbl), el('strong', { text: valTxt })), el('input', { type: 'range', min, max, step, value: val, oninput: (ev) => { fn(Number(ev.target.value)); render(); } }));
 const toolbar = div('toolbar',
  div('toolbar-row',
   el('input', { class: 'search-input', type: 'search', placeholder: 'Filter protocol, category, or chain...', value: state.q, oninput: (ev) => { state.q = ev.target.value; render(); } }),
   div('seg-group', ['all', 'watchlist', 'early'].map((t) => btn(`seg-btn${state.tier === t ? ' active' : ''}`, t === 'all' ? `All (${DATA.rows.length})` : (t === 'watchlist' ? `Watchlist (${DATA.audit.watchlist_count})` : `Early (${DATA.audit.early_count})`), () => { state.tier = t; render(); }))),
   div('seg-group', ['all', 'FARM', 'SELECTIVE', 'PASS'].map((v) => btn(`seg-btn${state.verdict === v ? ' active' : ''}`, v === 'all' ? 'All Verdicts' : v, () => { state.verdict = v; render(); }))),
   el('select', { class: 'sel-input', onchange: (ev) => { state.macro = ev.target.value; render(); } },
    ['all', 'Yield', 'Trading', 'Credit', 'RWA', 'Infra', 'Staking', 'Other'].map((m) => { const o = el('option', { value: m, text: m === 'all' ? 'All Sectors' : m }); if (state.macro === m) o.selected = true; return o; })
   ),
   btn(`btn-toggle${state.slidersOpen ? ' open' : ''}`, `Assumptions: $${state.userCapital} · ${state.airdropSharePct}% Pool ${state.slidersOpen ? '▴' : '▾'}`, () => { state.slidersOpen = !state.slidersOpen; render(); }),
   div('seg-group', [['board', 'Full Board'], ['split', 'Detail Split']].map((m) => btn(`seg-btn${state.view === m[0] ? ' active' : ''}`, m[1], () => { state.view = m[0]; render(); })))
  ),
  state.slidersOpen ? div('slider-bar',
   mkSlider('Farm Capital', `$${state.userCapital}`, 250, 10000, 250, state.userCapital, (v) => { state.userCapital = v; }),
   mkSlider('Airdrop Pool % FDV', `${state.airdropSharePct}%`, 2, 12, 0.5, state.airdropSharePct, (v) => { state.airdropSharePct = v; }),
   mkSlider('Active Farming TVL %', `${state.activeTvlSharePct}%`, 15, 80, 5, state.activeTvlSharePct, (v) => { state.activeTvlSharePct = v; }),
   mkSlider('Launch Odds Weight', `${state.oddsWeight.toFixed(1)}x`, 0, 1.5, 0.1, state.oddsWeight, (v) => { state.oddsWeight = v; })
  ) : null
 );

 const thSort = (lbl, key, num) => el('th', {
  class: `sortable${num ? ' num' : ''}`,
  text: lbl + (state.sort === key ? (state.dir > 0 ? ' ▲' : ' ▼') : ''),
  onclick: () => { if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; } render(); }
 });

 const table = div('panel',
  div('panel-head',
   span('panel-title', `Pre-Token Launch Board (${filtered.length} of ${DATA.rows.length} protocols that record no token)`),
   span('panel-meta', 'Click any row for peer size-curve, factor formula & 5-step costed farm plan · [+Cmp] compares up to 3')
  ),
  div('table-wrap', el('table', { class: 'radar-table' },
   el('thead', null, el('tr', null,
    thSort('Rank [90% CI]', 'rank', false), th('Protocol (Records No Token)'), !showSplit ? th('Sector') : null,
    thSort('TVL', 'tvl_usd', true), thSort('7d Δ', 'change_7d', true), thSort('No-Token Run', 'age_days', true),
    !showSplit ? thSort('Cond. FDV', 'conditional_fdv_usd', true) : null,
    thSort('Odds', 'launch_odds', true), thSort('Implied EV', 'implied_value_usd', true),
    !showSplit ? th('Route') : null, thSort('Verdict ($/hr)', 'net_per_hour', true)
   )),
   el('tbody', null, filtered.slice(0, 120).map(({ r, e }) => {
    const inCmp = state.compare.includes(r.slug);
    const chgCls = r.change_7d === null ? 'chg-na' : (r.change_7d >= 0 ? 'chg-pos' : 'chg-neg');
    return el('tr', { class: selRow && selRow.slug === r.slug && showSplit ? 'selected' : '', onclick: () => { state.selected = r.slug; state.view = 'split'; render(); } },
     el('td', null, div('rank-cell', span('rank-num', `#${r.rank}`), span('rank-ci', `[${r.rank_p10}-${r.rank_p90}]`))),
     el('td', null, div('proto-cell',
      div('proto-top', span('proto-name', r.name), span(`badge ${r.in_watchlist ? 'badge-wl' : 'badge-early'}`, r.in_watchlist ? 'WL' : 'Early'), btn(`cmp-btn${inCmp ? ' on' : ''}`, inCmp ? '✓Cmp' : '+Cmp', (ev) => toggleCompare(r.slug, ev))),
      div('proto-chains', `${r.category} · ${(r.chains || []).slice(0, 3).join(', ')}`)
     )),
     !showSplit ? el('td', null, span('badge badge-cat', r.macro)) : null,
     td(fmtUsd(r.tvl_usd), 'num'), td(fmtChg(r.change_7d), `num ${chgCls}`), td(fmtRun(r.age_days), 'num'),
     !showSplit ? td(fmtUsd(r.conditional_fdv_usd), 'num') : null,
     td(fmtPct(r.launch_odds), 'num'),
     el('td', { class: 'num' }, div('val-stack', span('val-main', fmtUsd(r.implied_value_usd)), div('val-bar-bg', el('div', { class: 'val-bar-fill', style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxEv) * 100))}%` })))),
     !showSplit ? el('td', null, el('span', { class: 'proto-chains', style: 'color:var(--ink);font-family:var(--mono)', text: e.chain })) : null,
     el('td', { class: 'num' }, div('verdict-cell', verdictBadge(e.verdict), span('verdict-hr', fmtHr(e.net_per_hour))))
    );
   }))
  ))
 );

 return div('', kpis, showSplit ? null : picksBar, toolbar, renderCompareTray(bySlug), div(`workspace${showSplit ? ' has-detail' : ''}`, table, showSplit ? renderDetail(selRow) : null));
}

function renderProofTab() {
 const vm = DATA.valueModel, om = DATA.oddsModel;
 return div('',
  div('two-col',
   div('panel',
    div('panel-head', span('panel-title', 'Implied Value Double Held-Out Ablation (n=128 Priced Peers)'), span('panel-meta', `Walk-Fwd cutoff: ${vm.wfCutoff} (n=${vm.wfTestN})`)),
    div('table-wrap', el('table', { class: 'radar-table' },
     el('thead', null, el('tr', null, th('Specification'), th('5-Fold Miss', 'num'), th('Walk-Fwd Miss', 'num'), th('CV Spearman', 'num'), th('Decision'))),
     el('tbody', null, vm.ablation.map((a) => el('tr', null, td(a.name), td(`x${a.cv_miss}`, 'num'), td(`x${a.wf_miss}`, 'num'), td(String(a.cv_rho), 'num'), el('td', null, span(`badge ${a.status === 'selected' ? 'badge-farm' : (a.status === 'rejected' ? 'badge-rej' : 'badge-pass')}`, a.status.toUpperCase())))))
    ))
   ),
   div('panel',
    div('panel-head', span('panel-title', `Peer Token-Launch Odds Calibration (n=${om.n} DeFi Peers)`), span('panel-meta', `CV AUC ${om.cvAuc} · Brier ${om.cvBrier} · WF AUC ${om.wfAuc}`)),
    div('table-wrap', el('table', { class: 'radar-table' },
     el('thead', null, el('tr', null, th('Predicted Odds Bucket'), th('Peers (n)', 'num'), th('Mean Predicted', 'num'), th('Observed Token Rate', 'num'))),
     el('tbody', null, om.buckets.map((b) => el('tr', null, td(b.range), td(String(b.n), 'num'), td(fmtPct(b.pred), 'num'), td(fmtPct(b.actual), 'num'))))
    ))
   )
  ),
  div('panel',
   div('panel-head', span('panel-title', `Empirical Size Curve Across All 128 Priced Traded Peers (Huber IRLS b=${vm.tvlSlope})`), span('panel-meta', 'Sublinear scaling + differential Ridge shrinkage on 7d growth & no-token seasoning cuts Walk-Forward error by 41%')),
   el('div', { style: 'padding:10px', html: renderSizeCurveSvg(null, 900, 240) })
  )
 );
}

function renderLedgerTab() {
 const a = DATA.audit;
 const lane = (lbl, n, col, sub) => div('lane-card', div('kpi-label', lbl), el('div', { class: 'lane-num', style: col ? `color:${col}` : '', text: String(n) }), div('kpi-sub', sub));
 return div('',
  div('lane-grid',
   lane('Lane 1 · Ranked (Records No Token)', a.ranked_pre_token, 'var(--grn)', `${a.watchlist_count} Watchlist + ${a.early_count} Early · 0 Leaks`),
   lane('Lane 2 · Quarantined Non-Candidates', a.excluded_derivatives, 'var(--acc)', 'CEX, Bridges, LSTs, Wrapped, Versioned & Tokenized Siblings'),
   lane('Lane 3 · Priced Traded Comps', a.priced_peers, 'var(--blu)', 'Live mcap_usd > 0 (Value Model training & CV)'),
   lane('Lane 4 · Unpriced Token Peers', a.unpriced_tokens, '', 'Records gecko_id/symbol (Odds Model training & CV)')
  ),
  div('panel',
   div('panel-head', span('panel-title', `Quarantined Derivatives, Wrappers & Tokenized Siblings (${DATA.excluded.length} separated)`), span('panel-meta', `${a.ranked_pre_token} + ${a.excluded_derivatives} + ${a.priced_peers} + ${a.unpriced_tokens} = ${a.total_accounted}/${a.total_snapshot}`)),
   div('table-wrap', el('table', { class: 'radar-table' },
    el('thead', null, el('tr', null, th('Protocol'), th('Category'), th('TVL', 'num'), th('Quarantine Rule'))),
    el('tbody', null, DATA.excluded.slice(0, 60).map((ex) => el('tr', null, td(`${ex.name} (${ex.slug})`), td(ex.category || 'Uncategorized'), td(fmtUsd(ex.tvl_usd), 'num'), el('td', null, span('badge badge-rej', ex.reason)))))
   ))
  )
 );
}

function render() {
 const a = DATA.audit, vm = DATA.valueModel, om = DATA.oddsModel;
 rootEl.innerHTML = '';
 rootEl.appendChild(el('header', { class: 'masthead' },
  div('brand', span('brand-mark', 'M'), div('', el('h1', { text: 'Meridian Token Launch Radar' }), div('brand-sub', 'TVL + 7d Growth + No-Token Seasoning Curve · Peer Launch Odds · Costed Two-Tranche Farm Desk'))),
  div('mast-right',
   span('meta-pill', `Snapshot ${DATA.meta.as_of}`),
   span('meta-pill ok', `${a.total_accounted}/${a.total_snapshot} Accounted · 0 Leaks`),
   el('nav', { class: 'nav-tabs' }, [['radar', 'Radar Board'], ['proof', 'Model Proof & Ablation'], ['ledger', '758-Protocol Ledger']].map((t) =>
    btn(`nav-tab${state.tab === t[0] ? ' active' : ''}`, t[1], () => { state.tab = t[0]; render(); })
   ))
  )
 ));
 const intItem = (lbl, val) => el('span', { class: 'int-item' }, span('int-dot', ''), lbl, span('int-val', val));
 rootEl.appendChild(div('integrity-strip',
  intItem('Ledger: ', `${a.total_accounted}/758 (${a.ranked_pre_token} records-no-token + ${a.excluded_derivatives} quarantined + ${a.live_tokens} traded)`),
  intItem('Watchlist: ', `${a.watchlist_count}/${a.watchlist_total}`),
  intItem('Value Miss: ', `x${vm.cv.mult_miss} CV / x${vm.wf.mult_miss} Walk-Fwd (Starter x${vm.starterWf.mult_miss})`),
  intItem('Odds: ', `AUC ${om.cvAuc} · Brier ${om.cvBrier}`),
  intItem('Uncertainty: ', `${DATA.params.bootstrapReps}x Bootstrap CIs`)
 ));
 rootEl.appendChild(el('main', { id: 'main-workspace', class: 'page-body' },
  state.tab === 'radar' ? renderRadarTab() : (state.tab === 'proof' ? renderProofTab() : renderLedgerTab())
 ));
}

render();
})();
