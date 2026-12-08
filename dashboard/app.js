// Meridian Token Launch Radar v4 — Evidence-First Offline Quantitative Dashboard
(function () {
'use strict';

const DATA = window.RADAR, MODEL = window.TOKEN_RADAR_MODEL, rootEl = document.getElementById('app');
if (!DATA || !MODEL || !rootEl) return;

const state = {
 tab: 'radar', view: 'board', slidersOpen: false, showEvidence: true,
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
 if (p.get('ev') === '0') state.showEvidence = false;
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
 if (attrs) for (const k in attrs) {
  const v = attrs[k];
  if (k === 'class') node.className = v;
  else if (k === 'text') node.textContent = v;
  else if (k === 'html') node.innerHTML = v;
  else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
  else if (v !== null && v !== undefined) node.setAttribute(k, v);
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
const tblPanel = (title, meta, heads, rows) => div('panel', div('panel-head', span('panel-title', title), span('panel-meta', meta)), div('table-wrap', el('table', { class: 'radar-table' }, el('thead', null, el('tr', null, heads)), el('tbody', null, rows))));

const currentParams = () => ({ userCapital: state.userCapital, airdropSharePct: state.airdropSharePct, activeTvlSharePct: state.activeTvlSharePct, oddsWeight: state.oddsWeight });
const livePlan = (r) => MODEL.buildFarmPlan({ name: r.name, tvl_usd: r.tvl_usd, category: r.category, chains: r.chains }, r.conditional_fdv_usd, r.launch_odds, r.age_days, currentParams());
const liveEcon = (r) => MODEL.computeFarmEconomics({ tvl_usd: r.tvl_usd, category: r.category, chains: r.chains }, r.conditional_fdv_usd, r.launch_odds, r.age_days, currentParams());
const verdictBadge = (v) => span(`badge ${v === 'FARM' ? 'badge-farm' : (v === 'SELECTIVE' ? 'badge-sel' : 'badge-pass')}`, v);
const tierBadge = (t) => t === 'watchlist' ? span('badge badge-wl', 'WL') : (t === 'off_wl_large' ? span('badge badge-off', 'OFF-WL') : span('badge badge-early', 'EARLY'));

function toggleCompare(slug, ev) {
 if (ev) ev.stopPropagation();
 const idx = state.compare.indexOf(slug);
 if (idx >= 0) state.compare.splice(idx, 1);
 else { if (state.compare.length >= 3) state.compare.shift(); state.compare.push(slug); }
 render();
}

function renderSizeCurveSvg(sel, W, H) {
 const peers = DATA.valueModel.peerPoints || [], vm = DATA.valueModel, pL = 45, pR = 12, pT = 12, pB = 22;
 const minX = 7, maxX = Math.log10(4e10), minY = Math.log10(5e5);
 const sx = (v) => (pL + ((Math.log10(Math.max(1e7, Math.min(4e10, v))) - minX) / (maxX - minX)) * (W - pL - pR)).toFixed(1);
 const sy = (v) => (H - pB - ((Math.log10(Math.max(5e5, Math.min(4e10, v))) - minY) / (maxX - minY)) * (H - pT - pB)).toFixed(1);
 const out = [`<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">`];
 [1e7, 1e8, 1e9, 1e10].forEach((v) => { const x = sx(v); out.push(`<line x1="${x}" y1="${pT}" x2="${x}" y2="${H - pB}" stroke="#e6dfd1"/><text x="${x}" y="${H - 5}" text-anchor="middle" font-size="8.6" fill="#717d8e" font-family="monospace">${fmtUsd(v)}</text>`); });
 [1e6, 1e7, 1e8, 1e9, 1e10].forEach((v) => { const y = sy(v); out.push(`<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}" stroke="#e6dfd1"/><text x="${pL - 5}" y="${+y + 3}" text-anchor="end" font-size="8.6" fill="#717d8e" font-family="monospace">${fmtUsd(v)}</text>`); });
 const sa = sel ? (vm.sectorEffects[sel.macro] || 0) : 0, x1 = 1.2e7, x2 = 2.5e10;
 const fdv = (x) => Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x) - vm.muLt) + sa);
 out.push(`<line x1="${sx(x1)}" y1="${sy(fdv(x1))}" x2="${sx(x2)}" y2="${sy(fdv(x2))}" stroke="#b46218" stroke-width="2" stroke-dasharray="5,3"/>`);
 for (const p of peers) {
  const s = sel && p.macro === sel.macro;
  out.push(`<circle cx="${sx(p.tvl_usd)}" cy="${sy(p.mcap_usd)}" r="${s ? 3.2 : 2}" fill="${s ? '#0c6b50' : '#94a3b8'}" opacity="${s ? .85 : .42}"><title>${p.name}: TVL ${fmtUsd(p.tvl_usd)}, MCap ${fmtUsd(p.mcap_usd)}</title></circle>`);
 }
 if (sel) {
  const px = sx(sel.tvl_usd), pyC = sy(sel.conditional_fdv_usd), pyE = sy(sel.implied_value_usd);
  out.push(`<line x1="${px}" y1="${pyC}" x2="${px}" y2="${pyE}" stroke="#b46218" stroke-width="2"/><circle cx="${px}" cy="${pyC}" r="4.8" fill="#fffdf9" stroke="#b46218" stroke-width="2"/><circle cx="${px}" cy="${pyE}" r="4" fill="#b46218"/><text x="${Math.min(W - 85, +px + 7)}" y="${+pyE + 3}" font-size="9" font-weight="700" fill="#b46218" font-family="sans-serif">${sel.name}</text>`);
 }
 return out.join('') + `<text x="${pL + 4}" y="${pT + 9}" font-size="8.8" fill="#4f5b6b" font-family="sans-serif">Huber MCap ~ TVL^${vm.tvlSlope}${sel ? ` · ${sel.macro} peers (teal) · hollow=Cond FDV, solid=EV` : ' · 128 priced traded peers'}</text></svg>`;
}

function renderEvidenceCourts(vCnt) {
 const a = DATA.audit, vm = DATA.valueModel, om = DATA.oddsModel, tot = Math.max(1, a.total_snapshot);
 const sb = (c, n) => el('div', { class: c, style: `width:${((n / tot) * 100).toFixed(1)}%` });
 const lg = (n, txt, c) => el('span', null, el('b', c ? { style: `color:var(--${c})`, text: String(n) } : { text: String(n) }), txt);
 return div('ev-grid',
  div('ev-card', div('ev-head', span('kpi-label', '1. Value Model Held-Out Proof (n=128)'), span('ev-stat acc', `WF x${vm.wf.mult_miss} (-42%)`)),
   el('table', { class: 'ev-tbl' }, el('tbody', null, [vm.ablation[0], vm.ablation[2], vm.ablation[3]].map((x) => el('tr', { class: x.status === 'selected' ? 'hi' : '' }, td(x.name), td(`CV x${x.cv_miss}`, 'r'), td(`WF x${x.wf_miss}`, 'r')))))),
  div('ev-card', div('ev-head', span('kpi-label', `2. Symmetric Odds Calibration (n=${om.n})`), span('ev-stat', `AUC ${om.cvAuc}/${om.wfAuc} · Brier ${om.cvBrier}`)),
   div('', om.buckets.map((b) => div('cal-row', span('', b.range), div('cal-bars', div('cal-track', el('div', { class: 'cal-p', style: `width:${Math.round(b.pred * 100)}%` })), div('cal-track', el('div', { class: 'cal-a', style: `width:${Math.round(b.actual * 100)}%` }))), span('', `${fmtPct(b.pred)}→${fmtPct(b.actual)}`))))),
  div('ev-card', div('ev-head', span('kpi-label', '3. 758/758 Accounting & Farm Desk'), span('ev-stat', `${vCnt.FARM} FARM · ${vCnt.SELECTIVE} SEL · ${vCnt.PASS} PASS`)),
   div('stack-bar', sb('sb-wl', a.watchlist_count), sb('sb-off', a.off_wl_large_count), sb('sb-early', a.early_count), sb('sb-quar', a.excluded_derivatives), sb('sb-live', a.live_tokens)),
   div('ev-legend', lg(a.watchlist_count, ' WL', 'grn'), lg(a.off_wl_large_count, ' Off-WL ≥$50M', 'pur'), lg(a.early_count, ' Early <$50M', 'blu'), lg(a.excluded_derivatives, ' Quarantined', 'acc'), lg(a.live_tokens, ' Traded · 0 Leaks')))
 );
}

function renderDetail(row) {
 if (!row) return null;
 const plan = livePlan(row), e = plan.economics, mx = Math.max(1, e.gross_usd, e.total_cost_usd, Math.abs(e.net_usd));
 const wfB = (l, c, v, t) => div('wf-row', span('', l), div('wf-bar-wrap', el('div', { class: `wf-bar ${c}`, style: `width:${Math.min(100, (Math.abs(v) / mx) * 100)}%` })), el('strong', { style: 'text-align:right;font-family:var(--mono)', text: t }));
 const mB = (k, v, s) => div('mini-box', div('mini-k', k), div('mini-v', v), div('mini-s', s));
 const be = e.break_even_usd ? `Break-even ≥$${e.break_even_usd}` : 'Diluted ≤$50K';
 return el('aside', { class: 'panel detail-pane' },
  div('detail-head', div('', el('h2', { text: row.name }), div('detail-sub', `#${row.rank} [90% CI #${row.rank_p10}-#${row.rank_p90}] · Records no token (${fmtRun(row.age_days)}) · 7d ${fmtChg(row.change_7d)} · ${row.category}`)), el('div', { style: 'display:flex;align-items:center;gap:6px' }, verdictBadge(e.verdict), btn('cmp-btn', '✕', () => { state.view = 'board'; render(); }))),
  div('detail-body',
   div('mini-grid', mB('Implied Launch EV', fmtUsd(row.implied_value_usd), `Boot ${fmtUsd(row.boot_p10_usd)}-${fmtUsd(row.boot_p90_usd)}`), mB('Conditional FDV', fmtUsd(row.conditional_fdv_usd), `IQR ${fmtUsd(row.cond_low_usd)}-${fmtUsd(row.cond_high_usd)}`), mB('Peer Launch Odds', fmtPct(row.launch_odds), `AUC ${DATA.oddsModel.cvAuc} · ${be}`)),
   div('decomp-bar', el('strong', { text: 'Formula:' }), `TVL ${fmtUsd(row.tvl_base_usd)}`, span('', '×'), `Sec ${row.sector_mult.toFixed(2)}x`, span('', '×'), `7d/Run/Eth ${row.dyn_mult.toFixed(3)}x`, span('', '='), fmtUsd(row.conditional_fdv_usd), span('', '×'), fmtPct(row.launch_odds), span('', '='), el('strong', { style: 'color:var(--acc)', text: fmtUsd(row.implied_value_usd) })),
   div('', div('sec-title', 'Protocol on Empirical Peer Size Curve (n=128 Traded Comps)'), el('div', { class: 'svg-box', html: renderSizeCurveSvg(row, 430, 128) })),
   div('', div('sec-title', `Two-Tranche Cost Waterfall ($${state.userCapital} on ${e.chain} · ${e.hold_days}d · ${e.total_hours}h · ${be})`), div('waterfall', wfB('Gross EV (Pro-Rata+Tier)', 'gross', e.gross_usd, fmtUsd(e.gross_usd)), wfB('Gas + Fees + Net Opp', 'cost', e.total_cost_usd, `-${fmtUsd(e.total_cost_usd)}`), wfB(`Net (${fmtHr(e.net_per_hour)})`, e.net_usd >= 0 ? 'net-pos' : 'net-neg', e.net_usd, fmtUsd(e.net_usd)))),
   div('', div('sec-title', `6-Step Costed & Timed Farming Plan (${e.chain} · ${e.chain_tier})`), div('step-list', plan.steps.map((st, i) => div('step-card', div('step-top', span('step-title', `${i + 1}. ${st.title}`), span('step-meta', `${st.cost} · ${st.time}`)), div('step-body', st.action)))))
  )
 );
}

function renderCompareTray(bySlug) {
 const items = state.compare.map((s) => bySlug[s]).filter(Boolean);
 if (!items.length) return null;
 const kv = (k, v, c) => el('span', null, k, el('b', c ? { style: `color:${c}`, text: v } : { text: v }));
 return div('cmp-tray',
  div('cmp-head', span('picks-lbl', `Side-by-Side Comparison (${items.length}/3)`), btn('cmp-btn', 'Clear', () => { state.compare = []; render(); })),
  div('cmp-grid', items.map(({ r, e }) => div('cmp-card', div('cmp-top', div('', el('strong', { text: `#${r.rank} ${r.name} ` }), tierBadge(r.tier)), verdictBadge(e.verdict)), div('cmp-metrics', kv('TVL: ', fmtUsd(r.tvl_usd)), kv('EV: ', fmtUsd(r.implied_value_usd)), kv('7d Δ: ', fmtChg(r.change_7d)), kv('Run: ', fmtRun(r.age_days)), kv('Route: ', `${e.chain} (-$${e.total_cost_usd.toFixed(0)})`), kv('Net: ', `${fmtHr(e.net_per_hour)} (${e.total_hours}h)`, 'var(--grn)')))))
 );
}

function renderRadarTab() {
 const bySlug = {}, vCnt = { FARM: 0, SELECTIVE: 0, PASS: 0 }, a = DATA.audit;
 const enriched = DATA.rows.map((r) => { const obj = { r, e: liveEcon(r) }; bySlug[r.slug] = obj; vCnt[obj.e.verdict]++; return obj; });
 const topPicks = enriched.slice().sort((x, y) => y.e.net_per_hour - x.e.net_per_hour);
 const ribbon = topPicks.filter((x) => x.r.tier === 'watchlist' && x.e.net_per_hour >= 15).slice(0, 3).concat(topPicks.filter((x) => x.r.tier === 'early').slice(0, 3));

 const q = state.q.trim().toLowerCase();
 const filtered = enriched.filter(({ r, e }) => (state.tier === 'all' || r.tier === state.tier) && (state.verdict === 'all' || e.verdict === state.verdict) && (state.macro === 'all' || r.macro === state.macro) && (!q || `${r.name} ${r.slug} ${r.category} ${(r.chains || []).join(' ')}`.toLowerCase().includes(q))).sort((x, y) => {
  const k = state.sort, va = k === 'net_per_hour' ? x.e.net_per_hour : (x.r[k] === null ? -1e15 : x.r[k]);
  const vb = k === 'net_per_hour' ? y.e.net_per_hour : (y.r[k] === null ? -1e15 : y.r[k]);
  return va !== vb ? (va - vb) * state.dir : x.r.rank - y.r.rank;
 });

 const maxEv = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
 const selObj = filtered.find((x) => x.r.slug === state.selected) || filtered[0];
 const selRow = selObj ? selObj.r : null, showSplit = state.view === 'split' && !!selRow;

 const picksBar = div('picks-strip', span('picks-lbl', 'Top Net-$/hr Picks:'), ribbon.map((x) =>
  el('button', { class: 'pick-chip', onclick: () => { state.selected = x.r.slug; state.view = 'split'; render(); } }, span('', `${x.r.tier === 'watchlist' ? '[WL] ' : '[Early] '}${x.r.name}`), el('strong', { text: fmtHr(x.e.net_per_hour) }))
 ));

 const mkSlider = (l, t, mn, mx, st, v, fn) => div('slider-item', div('slider-top', span('', l), el('strong', { text: t })), el('input', { type: 'range', min: mn, max: mx, step: st, value: v, oninput: (ev) => { fn(+ev.target.value); render(); } }));
 const tierOpts = [['all', `All (${DATA.rows.length})`], ['watchlist', `WL (${a.watchlist_count})`], ['off_wl_large', `Off-WL ≥$50M (${a.off_wl_large_count})`], ['early', `Early <$50M (${a.early_count})`]];
 const toolbar = div('toolbar',
  div('toolbar-row',
   el('input', { class: 'search-input', type: 'search', placeholder: 'Filter protocol, category, chain...', value: state.q, oninput: (ev) => { state.q = ev.target.value; render(); } }),
   div('seg-group', tierOpts.map((t) => btn(`seg-btn${state.tier === t[0] ? ' active' : ''}`, t[1], () => { state.tier = t[0]; render(); }))),
   div('seg-group', ['all', 'FARM', 'SELECTIVE', 'PASS'].map((v) => btn(`seg-btn${state.verdict === v ? ' active' : ''}`, v === 'all' ? 'All' : v, () => { state.verdict = v; render(); }))),
   el('select', { class: 'sel-input', onchange: (ev) => { state.macro = ev.target.value; render(); } }, ['all', 'Yield', 'Trading', 'Credit', 'RWA', 'Infra', 'Staking', 'Other'].map((m) => { const o = el('option', { value: m, text: m === 'all' ? 'All Sectors' : m }); if (state.macro === m) o.selected = true; return o; })),
   btn(`btn-toggle${state.slidersOpen ? ' open' : ''}`, `$${state.userCapital} · ${state.airdropSharePct}% ${state.slidersOpen ? '▴' : '▾'}`, () => { state.slidersOpen = !state.slidersOpen; render(); }),
   div('seg-group', [['board', 'Board'], ['split', 'Detail']].map((m) => btn(`seg-btn${state.view === m[0] ? ' active' : ''}`, m[1], () => { state.view = m[0]; render(); })))
  ),
  state.slidersOpen ? div('slider-bar',
   mkSlider('Farm Capital', `$${state.userCapital}`, 250, 10000, 250, state.userCapital, (v) => { state.userCapital = v; }),
   mkSlider('Airdrop Pool % FDV', `${state.airdropSharePct}%`, 2, 12, .5, state.airdropSharePct, (v) => { state.airdropSharePct = v; }),
   mkSlider('Active Farming TVL %', `${state.activeTvlSharePct}%`, 15, 80, 5, state.activeTvlSharePct, (v) => { state.activeTvlSharePct = v; }),
   mkSlider('Launch Odds Weight', `${state.oddsWeight.toFixed(1)}x`, 0, 1.5, .1, state.oddsWeight, (v) => { state.oddsWeight = v; })
  ) : null
 );

 const thSort = (lbl, key, num) => el('th', { class: `sortable${num ? ' num' : ''}`, text: lbl + (state.sort === key ? (state.dir > 0 ? ' ▲' : ' ▼') : ''), onclick: () => { if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; } render(); } });
 const table = tblPanel(
  `Pre-Token Launch Board (${filtered.length} of ${DATA.rows.length} protocols that record no token)`,
  'Click any row for peer size-curve, factor formula & 6-step costed farm plan · [+Cmp] compares 3',
  [thSort('Rank [90% CI]', 'rank', false), th('Protocol (Records No Token)'), !showSplit ? th('Sector') : null, thSort('TVL', 'tvl_usd', true), thSort('7d Δ', 'change_7d', true), thSort('No-Token Run', 'age_days', true), !showSplit ? thSort('Cond. FDV', 'conditional_fdv_usd', true) : null, thSort('Odds', 'launch_odds', true), thSort('Implied EV', 'implied_value_usd', true), !showSplit ? th('Route') : null, thSort('Verdict ($/hr)', 'net_per_hour', true)],
  filtered.slice(0, 120).map(({ r, e }) => {
   const inCmp = state.compare.includes(r.slug), chgCls = r.change_7d === null ? 'chg-na' : (r.change_7d >= 0 ? 'chg-pos' : 'chg-neg');
   return el('tr', { class: selRow && selRow.slug === r.slug && showSplit ? 'selected' : '', onclick: () => { state.selected = r.slug; state.view = 'split'; render(); } },
    el('td', null, div('rank-cell', span('rank-num', `#${r.rank}`), span('rank-ci', `[${r.rank_p10}-${r.rank_p90}]`))),
    el('td', null, div('proto-cell', div('proto-top', span('proto-name', r.name), tierBadge(r.tier), btn(`cmp-btn${inCmp ? ' on' : ''}`, inCmp ? '✓Cmp' : '+Cmp', (ev) => toggleCompare(r.slug, ev))), div('proto-chains', `${r.category} · ${(r.chains || []).slice(0, 3).join(', ')}`))),
    !showSplit ? el('td', null, span('badge badge-cat', r.macro)) : null,
    td(fmtUsd(r.tvl_usd), 'num'), td(fmtChg(r.change_7d), `num ${chgCls}`), td(fmtRun(r.age_days), 'num'),
    !showSplit ? td(fmtUsd(r.conditional_fdv_usd), 'num') : null,
    td(fmtPct(r.launch_odds), 'num'),
    el('td', { class: 'num' }, div('val-stack', span('val-main', fmtUsd(r.implied_value_usd)), div('val-bar-bg', el('div', { class: 'val-bar-fill', style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxEv) * 100))}%` })))),
    !showSplit ? el('td', null, el('span', { class: 'proto-chains', style: 'color:var(--ink);font-family:var(--mono)', text: e.chain })) : null,
    el('td', { class: 'num' }, div('verdict-cell', verdictBadge(e.verdict), span('verdict-hr', fmtHr(e.net_per_hour))))
   );
  })
 );

 return div('', state.showEvidence && !showSplit ? renderEvidenceCourts(vCnt) : null, showSplit ? null : picksBar, toolbar, renderCompareTray(bySlug), div(`workspace${showSplit ? ' has-detail' : ''}`, table, showSplit ? renderDetail(selRow) : null));
}

function renderProofTab() {
 const vm = DATA.valueModel, om = DATA.oddsModel;
 return div('', div('two-col',
  tblPanel('Value Double Held-Out Ablation (n=128)', `WF ${vm.wfCutoff} (n=${vm.wfTestN})`, [th('Spec'), th('CV', 'num'), th('WF', 'num'), th('Rho', 'num'), th('Status')],
   vm.ablation.map((a) => el('tr', null, td(a.name), td(`x${a.cv_miss}`, 'num'), td(`x${a.wf_miss}`, 'num'), td(String(a.cv_rho), 'num'), el('td', null, span(`badge ${a.status === 'selected' ? 'badge-farm' : (a.status === 'rejected' ? 'badge-rej' : 'badge-pass')}`, a.status.toUpperCase()))))),
  tblPanel(`Symmetric Launch Odds (n=${om.n})`, `AUC ${om.cvAuc}/${om.wfAuc} · Brier ${om.cvBrier}`, [th('Bucket'), th('n', 'num'), th('Pred', 'num'), th('Obs', 'num')],
   om.buckets.map((b) => el('tr', null, td(b.range), td(String(b.n), 'num'), td(fmtPct(b.pred), 'num'), td(fmtPct(b.actual), 'num'))))
 ), div('panel', div('panel-head', span('panel-title', `128 Priced Peers Size Curve (Huber b=${vm.tvlSlope})`), span('panel-meta', 'Sublinear scaling + shrunk 7d/run/Eth cuts WF error 42%')), el('div', { style: 'padding:10px', html: renderSizeCurveSvg(null, 900, 240) })));
}

function renderLedgerTab() {
 const a = DATA.audit, lane = (l, n, c, s) => div('lane-card', div('kpi-label', l), el('div', { class: 'lane-num', style: c ? `color:${c}` : '', text: String(n) }), div('kpi-sub', s));
 return div('', div('lane-grid',
  lane('Lane 1 · Ranked (Records No Token)', a.ranked_pre_token, 'var(--grn)', `${a.watchlist_count} WL + ${a.off_wl_large_count} Off-WL + ${a.early_count} Early`),
  lane('Lane 2 · Quarantined', a.excluded_derivatives, 'var(--acc)', 'CEX, Bridges, LSTs, Wrapped, Versioned & Siblings'),
  lane('Lane 3 · Priced Comps', a.priced_peers, 'var(--blu)', 'Live mcap_usd > 0 (Value CV)'),
  lane('Lane 4 · Unpriced Token Peers', a.unpriced_tokens, '', 'Records gecko_id/symbol (Odds CV)')
 ), tblPanel(`Quarantined Non-Candidates (${DATA.excluded.length})`, `${a.ranked_pre_token}+${a.excluded_derivatives}+${a.priced_peers}+${a.unpriced_tokens}=${a.total_accounted}/${a.total_snapshot}`, [th('Protocol'), th('Category'), th('TVL', 'num'), th('Rule')],
  DATA.excluded.slice(0, 60).map((ex) => el('tr', null, td(`${ex.name} (${ex.slug})`), td(ex.category || 'Uncategorized'), td(fmtUsd(ex.tvl_usd), 'num'), el('td', null, span('badge badge-rej', ex.reason))))));
}

function render() {
 const a = DATA.audit, vm = DATA.valueModel, om = DATA.oddsModel;
 rootEl.innerHTML = '';
 rootEl.appendChild(el('header', { class: 'masthead' },
  div('brand', span('brand-mark', 'M'), div('', el('h1', { text: 'Meridian Token Launch Radar' }), div('brand-sub', 'Double Held-Out Huber Size-Curve (TVL + 7d + No-Token Run) · Symmetric Odds · Break-Even Costed Farm Desk'))),
  div('mast-right',
   span('meta-pill', `Snapshot ${DATA.meta.as_of}`),
   span('meta-pill ok', `${a.total_accounted}/${a.total_snapshot} Accounted · 0 Leaks`),
   el('nav', { class: 'nav-tabs' }, [['radar', 'Radar Board'], ['proof', 'Model Proof & Ablation'], ['ledger', '758-Protocol Ledger']].map((t) => btn(`nav-tab${state.tab === t[0] ? ' active' : ''}`, t[1], () => { state.tab = t[0]; render(); })))
  )
 ));
 const intItem = (lbl, val) => el('span', { class: 'int-item' }, span('int-dot', ''), lbl, span('int-val', val));
 rootEl.appendChild(div('integrity-strip',
  intItem('Ledger: ', `${a.total_accounted}/758 (${a.watchlist_count} WL + ${a.off_wl_large_count} Off-WL + ${a.early_count} Early + ${a.excluded_derivatives} Quar + ${a.live_tokens} Traded)`),
  intItem('Value Miss: ', `x${vm.cv.mult_miss} CV / x${vm.wf.mult_miss} Walk-Fwd (Starter x${vm.starterWf.mult_miss})`),
  intItem('Odds: ', `CV AUC ${om.cvAuc} / WF ${om.wfAuc} · Brier ${om.cvBrier}`),
  intItem('CI: ', `${DATA.params.bootstrapReps}x Bootstrap`)
 ));
 rootEl.appendChild(el('main', { id: 'main-workspace', class: 'page-body' }, state.tab === 'radar' ? renderRadarTab() : (state.tab === 'proof' ? renderProofTab() : renderLedgerTab())));
}

render();
})();
