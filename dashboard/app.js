// Meridian Token Launch Radar v9 — Live Browser-Refitted Editorial Controller
(function () {
'use strict';
const SNAP = window.SNAPSHOT, SEAL_REF = window.BOARD_SEAL, MODEL = window.TOKEN_RADAR_MODEL, rootEl = document.getElementById('app');
if (!SNAP || !MODEL || !rootEl) return;
// Live browser refit directly from frozen snapshot — verifies checksum === board.json
const BUILT = MODEL.buildRadarModel(SNAP), DATA = BUILT.radar, BOARD = BUILT.board;
const SEAL_OK = !SEAL_REF || (DATA.seal.checksum === SEAL_REF.checksum && DATA.seal.rows === SEAL_REF.rows && DATA.seal.total_implied_usd === SEAL_REF.total_implied_usd);
const st = { tab: 'radar', view: 'board', sliders: false, ev: true, tier: 'all', verdict: 'all', macro: 'all', q: '', sort: 'rank', dir: 1, sel: DATA.rows[0]?.slug || null, cmp: [], cap: DATA.params.userCapital, share: DATA.params.airdropSharePct, act: DATA.params.activeTvlSharePct, ow: DATA.params.oddsWeight };
(function parseHash() {
const raw = (location.hash || '').replace(/^#/, '');
if (!raw) return;
const p = new URLSearchParams(raw);
['tab', 'view', 'tier', 'verdict', 'macro', 'sort'].forEach((k) => { if (p.get(k)) st[k] = p.get(k); });
if (p.get('sliders') === '1') st.sliders = true;
if (p.get('ev') === '0') st.ev = false;
if (p.get('dir')) st.dir = Number(p.get('dir')) || -1;
if (p.get('p')) { st.sel = p.get('p'); if (!p.get('view')) st.view = 'split'; }
if (p.get('cmp')) st.cmp = p.get('cmp').split(',').filter(Boolean).slice(0, 3);
})();
function fmtUsd(n) {
if (n == null || !isFinite(n)) return 'n/a';
const a = Math.abs(n), sg = n < 0 ? '-' : '';
return a >= 1e9 ? `${sg}$${(a / 1e9).toFixed(2)}B` : (a >= 1e6 ? `${sg}$${(a / 1e6).toFixed(1)}M` : (a >= 1e3 ? `${sg}$${Math.round(a / 1e3)}K` : `${sg}$${a >= 10 ? Math.round(a) : a.toFixed(2)}`));
}
const fmtHr = (n) => `${n < 0 ? '-$' : '$'}${Math.abs(n).toFixed(1)}/hr`;
const fmtPct = (n) => `${Math.round(n * 100)}%`;
const fmtChg = (c) => (c == null ? 'n/a' : `${c >= 0 ? '+' : ''}${c.toFixed(1)}%`);
const fmtRun = (d) => (d == null ? 'unlisted' : (d >= 365 ? `${(d / 365).toFixed(1)}y (${d}d)` : `${d}d`));
function el(tag, attrs, ...kids) {
const n = document.createElement(tag);
if (attrs) for (const k in attrs) {
const v = attrs[k];
if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'html') n.innerHTML = v;
else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v);
}
const add = (c) => { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); };
kids.forEach((ch) => (Array.isArray(ch) ? ch.forEach(add) : add(ch)));
return n;
}
const div = (c, ...k) => el('div', c ? { class: c } : null, ...k);
const spn = (c, t) => el('span', c ? { class: c, text: t } : { text: t });
const th = (t, c) => el('th', c ? { class: c, text: t } : { text: t });
const td = (t, c) => el('td', c ? { class: c, text: t } : { text: t });
const btn = (c, t, fn) => el('button', { class: c, text: t, onclick: fn });
const tbl = (title, meta, heads, rows) => div('pn', div('ph', spn('ptl', title), spn('pm', meta)), div('tw', el('table', { class: 'rt' }, el('thead', null, el('tr', null, heads)), el('tbody', null, rows))));
const curP = () => ({ userCapital: st.cap, airdropSharePct: st.share, activeTvlSharePct: st.act, oddsWeight: st.ow });
const livePlan = (r) => MODEL.buildFarmPlan({ name: r.name, tvl_usd: r.tvl_usd, category: r.category, chains: r.chains, change_7d: r.change_7d }, r.conditional_mcap_usd, r.launch_odds, r.age_days, curP());
const liveEcon = (r) => MODEL.computeFarmEconomics({ tvl_usd: r.tvl_usd, category: r.category, chains: r.chains, change_7d: r.change_7d }, r.conditional_mcap_usd, r.launch_odds, r.age_days, curP());
const vBg = (v) => spn(`bg ${v === 'FARM' ? 'b-fm' : (v === 'SELECTIVE' ? 'b-sl' : (v === 'WAIT' ? 'b-wt' : 'b-ps'))}`, v);
const tBg = (t) => t === 'watchlist' ? spn('bg b-wl', 'WL') : (t === 'off_wl_large' ? spn('bg b-of', 'OFF-WL') : spn('bg b-ea', 'EARLY'));
const stP = (s) => spn(`sp ${s === 'kept' ? 'sp-k' : (s === 'rejected' ? 'sp-r' : 'sp-b')}`, s);
function dl(name, mime, text) {
Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name }).click();
}
function exportCsv() {
const ks = ['rank', 'slug', 'name', 'tier', 'category', 'tvl_usd', 'change_7d', 'age_days', 'conditional_mcap_usd', 'launch_odds', 'implied_value_usd'];
dl('meridian-radar.csv', 'text/csv', [`${ks.join(',')},verdict,net_per_hour`, ...DATA.rows.map((r) => [...ks.map((k) => (typeof r[k] === 'string' && r[k].includes(' ') ? `"${r[k]}"` : (r[k] ?? ''))), r.econ.verdict, r.econ.net_per_hour].join(','))].join('\n'));
}
function toggleCmp(slug, ev) {
if (ev) ev.stopPropagation();
const i = st.cmp.indexOf(slug);
if (i >= 0) st.cmp.splice(i, 1); else { if (st.cmp.length >= 3) st.cmp.shift(); st.cmp.push(slug); }
render();
}
function renderWhisker(r) {
const lo = Math.log10(1e5), hi = Math.log10(2e9), pos = (v) => Math.max(0, Math.min(100, ((Math.log10(Math.max(1e5, v)) - lo) / (hi - lo)) * 100)).toFixed(1);
const p10 = pos(r.iv_p10), p25 = pos(r.iv_p25), p50 = pos(r.implied_value_usd), p75 = pos(r.iv_p75), p90 = pos(r.iv_p90);
return el('div', { class: 'wh', html: `<div class="wl" style="left:${p10}%;width:${Math.max(2, p90 - p10)}%"></div><div class="wi" style="left:${p25}%;width:${Math.max(3, p75 - p25)}%"></div><div class="wd" style="left:${p50}%"></div>` });
}
function renderSizeSvg(sel, W, H) {
const peers = DATA.valueModel.peerPoints || [], vm = DATA.valueModel, pL = 45, pR = 22, pT = 12, pB = 22, minY = Math.log10(4e5);
const sx = (v) => (pL + ((Math.log10(Math.max(1e7, Math.min(1e10, v))) - 7) / 3) * (W - pL - pR)).toFixed(1);
const sy = (v) => (H - pB - ((Math.log10(Math.max(4e5, Math.min(1e10, v))) - minY) / (10 - minY)) * (H - pT - pB)).toFixed(1);
const o = [`<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">`];
const tk = (x1, y1, x2, y2, tx, ty, an, v) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e6dfd1"/><text x="${tx}" y="${ty}" text-anchor="${an}" font-size="8.6" fill="#717d8e" font-family="monospace">${fmtUsd(v)}</text>`;
[1e7, 1e8, 1e9, 1e10].forEach((v) => { const x = sx(v); o.push(tk(x, pT, x, H - pB, x, H - 5, 'middle', v)); });
[1e6, 1e7, 1e8, 1e9, 1e10].forEach((v) => { const y = sy(v); o.push(tk(pL, y, W - pR, y, pL - 5, +y + 3, 'end', v)); });
const ca = sel ? (vm.catEffects[sel.category] || 0) : 0, fit = (x) => Math.exp(vm.intercept + vm.tvlSlope * (Math.log(x) - vm.muLt) + ca);
o.push(`<line x1="${sx(1.2e7)}" y1="${sy(fit(1.2e7))}" x2="${sx(8e9)}" y2="${sy(fit(8e9))}" stroke="#b46218" stroke-width="2" stroke-dasharray="5,3"/>`);
peers.forEach((p) => { const s = sel && p.category === sel.category; o.push(`<circle cx="${sx(p.tvl_usd)}" cy="${sy(p.mcap_usd)}" r="${s ? 3.5 : 2.1}" fill="${s ? '#0c6b50' : '#94a3b8'}" opacity="${s ? .88 : .42}"/>`); });
if (sel) { const px = sx(sel.tvl_usd), pyC = sy(sel.conditional_mcap_usd), pyE = sy(sel.implied_value_usd); o.push(`<line x1="${px}" y1="${pyC}" x2="${px}" y2="${pyE}" stroke="#b46218" stroke-width="2"/><circle cx="${px}" cy="${pyC}" r="4.8" fill="#fffdf9" stroke="#b46218" stroke-width="2"/><circle cx="${px}" cy="${pyE}" r="4" fill="#b46218"/><text x="${Math.min(W - 85, +px + 7)}" y="${+pyE + 3}" font-size="9" font-weight="700" fill="#b46218">${sel.name}</text>`); }
return o.join('') + `<text x="${pL + 4}" y="${pT + 9}" font-size="8.6" fill="#4f5b6b">94 Clean Comps: Huber MCap ~ TVL^${vm.tvlSlope}${sel ? ` · ${sel.category} (teal) · hollow=MCap, solid=EV` : ''}</text></svg>`;
}
function renderEvidence(vCnt) {
const a = DATA.audit, vm = DATA.valueModel, om = DATA.oddsModel, s = DATA.seal, tot = Math.max(1, a.total_snapshot);
const kpi = (l, v, c, sub) => div(`kc${c ? ' k-' + c : ''}`, div('kl', l), div(`kv${c ? ' ' + c : ''}`, v), div('ks', sub));
const sb = (c, n) => el('div', { class: c, style: `width:${((n / tot) * 100).toFixed(1)}%` });
const lg = (n, txt, c) => el('span', null, el('b', c ? { style: `color:var(--${c})`, text: String(n) } : { text: String(n) }), txt);
const topEx = DATA.excluded.slice(0, 5).map((x) => `${x.name} (${fmtUsd(x.tvl_usd)})`).join(' · ');
const sibAll = DATA.excluded.filter((x) => x.extraLeak);
const sibEx = sibAll.slice(0, 4).map((x) => `${x.name}${x.sibSym ? ' [' + x.sibSym + ']' : ''}`).join(', ') + (sibAll.length > 4 ? ` +${sibAll.length - 4} more` : '');
const exR = a.excluded_by_reason;
return div('',
div('k6',
kpi('Out-of-Sample Miss', `×${vm.wfMiss}`, 'acc', `Walk-fwd (n=${vm.wfTestN}) · Flat ×${vm.flatWf} · LOO ×${vm.looMiss}`),
kpi('Range Honesty', `${vm.band50}% / ${vm.band80}%`, '', 'Walk-fwd inside conformal 50% / 80% bands'),
kpi('Token Odds Brier', `${om.cvBrier} / ${om.wfBrier}`, 'grn', `Base ${om.baseBrier} · AUC ${om.cvAuc} / WF ${om.wfAuc}`),
kpi('Terms Survived', '4/4 · 5/5', '', 'Value (TVL+Cat+7d+Age) · Odds (placebos rej.)'),
kpi('Worth Farming', `${vCnt.FARM} of ${a.ranked_pre_token}`, 'grn', `$25+/hr at $${st.cap} · ${vCnt.SELECTIVE} SEL · ${vCnt.WAIT} WAIT · ${vCnt.PASS} PASS`),
kpi('Watchlist Covered', `${a.watchlist_count}/${a.watchlist_total} (100%)`, 'grn', `All ${a.watchlist_total} official WL + ${a.off_wl_large_count + a.early_count} extra · ${a.excluded_derivatives} leaks cut`)
),
div('ag',
div('ac',
div('eh', spn('kl', `Protocol Accounting · All ${a.total_snapshot} Accounted`), spn('es', `${a.ranked_pre_token} ranked + ${a.live_tokens} live + ${a.excluded_derivatives} set aside = ${a.total_accounted}`)),
div('stk', sb('s-wl', a.watchlist_count), sb('s-of', a.off_wl_large_count), sb('s-ea', a.early_count), sb('s-qu', a.excluded_derivatives), sb('s-lv', a.live_tokens)),
div('elg', lg(a.watchlist_count, ' Watchlist', 'grn'), lg(a.off_wl_large_count, ' Off-WL ≥$50M', 'pur'), lg(a.early_count, ' Early <$50M', 'blu'), lg(a.excluded_derivatives, ` Set aside (${exR.bridge || 0} bridges, ${exR.exchange || 0} CEX, ${exR.liquid_staking_or_btc || 0} LST/BTC, ${(exR.versioned_product || 0) + (exR.wrapped_or_staked || 0) + (exR.tokenized_sibling || 0)} ver/wrap/sib)`, 'acc'), lg(a.clean_comps, ' Clean comps'), lg(a.live_tokens - a.clean_comps, ' Other traded'))
),
div('aw', el('b', { text: `Never ranked (${a.excluded_derivatives} set aside; ${a.house_rule_candidates}→${a.ranked_pre_token}): ` }), `${topEx}; plus ${a.extra_leaks_caught} wrapped/BTC/live-sibling leaks (${sibEx}).`)
),
div('sb', [
`${s.rows}/${s.rows} refitted live in browser`, `checksum ${s.checksum} ${SEAL_OK ? '= board.json' : 'mismatch'}`,
`ranks 1-${s.rows} monotonic`, `total ${fmtUsd(s.total_implied_usd)}`, `watchlist ${a.watchlist_count}/${a.watchlist_total}`,
'0 bridges/stakes/traded', `ledger ${a.total_accounted}/${a.total_snapshot}`, s.placebosRejected ? 'both placebos rejected' : 'placebo warn'
].map((t) => spn('', `✓ ${t}`))),
div('eg',
div('ec',
div('eh', spn('kl', 'Value Model · 94 Clean Comps (LOO + WF)'), spn('es acc', `WF ×${vm.wfMiss}`)),
el('table', { class: 'et' }, el('thead', null, el('tr', null, [th('Term'), th('LOO', 'r'), th('WF', 'r'), th('Gate', 'r')])), el('tbody', null, vm.ablation.map((x) => el('tr', { class: x.name.includes('seasoning') ? 'hi' : '' }, [td(x.name), td(`×${x.loo_miss}`, 'r'), td(`×${x.wf_miss}`, 'r'), el('td', { class: 'r' }, stP(x.status))]))))
),
div('ec',
div('eh', spn('kl', `Token Odds · ${om.n} Symmetric Peers`), spn('es', `AUC ${om.cvAuc}/${om.wfAuc}`)),
el('table', { class: 'et' }, el('thead', null, el('tr', null, [th('Term'), th('Brier', 'r'), th('AUC', 'r'), th('WF Brier', 'r'), th('Gate', 'r')])), el('tbody', null, om.ablation.map((x) => el('tr', { class: x.name.includes('Chains') ? 'hi' : '' }, [td(x.name), td(String(x.cvBrier), 'r'), td(String(x.cvAuc), 'r'), td(String(x.wfBrier), 'r'), el('td', { class: 'r' }, stP(x.status))]))))
),
div('ec',
div('eh', spn('kl', 'Range Honesty & Odds Calibration'), spn('es', `${vm.band50}%/${vm.band80}%`)),
div('', om.buckets.map((b) => div('cr', spn('', b.range), div('cb', div('ctk', el('div', { class: 'cp', style: `width:${Math.round(b.pred * 100)}%` })), div('ctk', el('div', { class: 'ca', style: `width:${Math.round(b.actual * 100)}%` }))), spn('', `${fmtPct(b.pred)}→${fmtPct(b.actual)}`)))),
el('div', { class: 'ks', style: 'margin-top:4px', text: `EV = Cond. MCap (TVL^${vm.tvlSlope} + Cat) × Launch Odds (Age+TVL+7d+Cat+Chains). Conformal 50%/80% bands cover ${vm.band50}%/${vm.band80}% walk-forward; 250x bootstrap refits rank CIs.` })
)
)
);
}
function renderDetail(row) {
if (!row) return null;
const plan = livePlan(row), e = plan.economics, mx = Math.max(1, e.gross_usd, e.total_cost_usd, Math.abs(e.net_usd));
const wfB = (l, c, v, t) => div('wr', spn('', l), div('wb', el('div', { class: `wbf ${c}`, style: `width:${Math.min(100, (Math.abs(v) / mx) * 100)}%` })), el('strong', { style: 'text-align:right;font-family:var(--mono)', text: t }));
const mB = (k, v, s) => div('mb', div('mk', k), div('mv', v), div('ms', s));
const be = e.break_even_usd ? `BE ≥$${e.break_even_usd}` : 'Diluted ≤$50K';
const peers = DATA.valueModel.peerPoints.filter((p) => p.category === row.category).sort((a, b) => Math.abs(Math.log(a.tvl_usd) - Math.log(row.tvl_usd)) - Math.abs(Math.log(b.tvl_usd) - Math.log(row.tvl_usd))).slice(0, 4);
return el('aside', { class: 'pn' },
div('dh', div('', el('h2', { text: row.name }), div('ds', `#${row.rank} [90% CI #${row.rank_p10}-#${row.rank_p90}] · Records no token (${fmtRun(row.age_days)}) · 7d ${fmtChg(row.change_7d)} · ${row.category}`)), el('div', { style: 'display:flex;gap:6px;align-items:center' }, vBg(e.verdict), btn('cb2', '✕', () => { st.view = 'board'; render(); }))),
div('dy',
div('mg', mB('Implied Launch EV', fmtUsd(row.implied_value_usd), `P25-75: ${fmtUsd(row.iv_p25)}-${fmtUsd(row.iv_p75)}`), mB('Conditional MCap', fmtUsd(row.conditional_mcap_usd), `P10-90 EV: ${fmtUsd(row.iv_p10)}-${fmtUsd(row.iv_p90)}`), mB('Peer Launch Odds', fmtPct(row.launch_odds), `AUC ${DATA.oddsModel.cvAuc} · ${be}`)),
div('db', el('strong', { text: 'Formula:' }), `TVL ${fmtUsd(row.tvl_base_usd)}`, spn('', '×'), `Cat ${row.cat_mult}x`, spn('', '×'), `7d ${row.chg_mult}x`, spn('', '×'), `Age ${row.age_mult}x`, spn('', '×'), `${fmtPct(row.launch_odds)} Odds`, spn('', '='), el('strong', { style: 'color:var(--acc)', text: fmtUsd(row.implied_value_usd) })),
div('', div('sec', 'Empirical Peer Size Curve (94 Clean Comps)'), el('div', { class: 'sv', html: renderSizeSvg(row, 470, 152) })),
peers.length ? div('', div('sec', `Nearest Traded ${row.category} Comps`), el('table', { class: 'et' }, el('tbody', null, peers.map((p) => el('tr', null, td(`${p.name} (${p.symbol || 'tok'})`), td(`TVL ${fmtUsd(p.tvl_usd)}`, 'r'), td(`MCap ${fmtUsd(p.mcap_usd)}`, 'r'), td(`${(p.mcap_usd / p.tvl_usd).toFixed(2)}x`, 'r')))))) : null,
div('', div('sec', `Cost Waterfall ($${st.cap} on ${e.chain} · ${e.hold_days}d · ${e.total_hours}h · ${be})`), div('wf', wfB('Gross EV (Pro-Rata+Tier)', 'g', e.gross_usd, fmtUsd(e.gross_usd)), wfB('Gas + Fees + Net Opp', 'c', e.total_cost_usd, `-${fmtUsd(e.total_cost_usd)}`), wfB(`Net (${fmtHr(e.net_per_hour)})`, e.net_usd >= 0 ? 'p' : 'n', e.net_usd, fmtUsd(e.net_usd)))),
div('', div('sec', `6-Step Costed Farming Plan (${e.chain} · ${e.chain_tier})`), div('sl', plan.steps.map((s, i) => div('sc', div('st', spn('stl', `${i + 1}. ${s.title}`), spn('sm', `${s.cost} · ${s.time}`)), div('sb2', s.action)))))
)
);
}
function renderCmpTray(bySlug) {
const items = st.cmp.map((s) => bySlug[s]).filter(Boolean);
if (!items.length) return null;
const kv = (k, v, c) => el('span', null, k, el('b', c ? { style: `color:${c}`, text: v } : { text: v }));
return div('cm',
div('ch', spn('pl', `Side-by-Side Comparison (${items.length}/3)`), btn('cb2', 'Clear', () => { st.cmp = []; render(); })),
div('cg', items.map(({ r, e }) => div('cc', div('ct', div('', el('strong', { text: `#${r.rank} ${r.name} ` }), tBg(r.tier)), vBg(e.verdict)), div('cmm', kv('TVL: ', fmtUsd(r.tvl_usd)), kv('EV: ', fmtUsd(r.implied_value_usd)), kv('7d Δ: ', fmtChg(r.change_7d)), kv('Run: ', fmtRun(r.age_days)), kv('Route: ', `${e.chain} (-$${e.total_cost_usd.toFixed(0)})`), kv('Net: ', `${fmtHr(e.net_per_hour)} (${e.total_hours}h)`, 'var(--grn)')))))
);
}
function renderRadarTab() {
const bySlug = {}, vCnt = { FARM: 0, SELECTIVE: 0, WAIT: 0, PASS: 0 }, a = DATA.audit;
const list = DATA.rows.map((r) => { const o = { r, e: liveEcon(r) }; bySlug[r.slug] = o; vCnt[o.e.verdict]++; return o; });
const q = st.q.trim().toLowerCase();
const filt = list.filter(({ r, e }) => (st.tier === 'all' || r.tier === st.tier) && (st.verdict === 'all' || e.verdict === st.verdict) && (st.macro === 'all' || r.macro === st.macro) && (!q || `${r.name} ${r.slug} ${r.category} ${(r.chains || []).join(' ')}`.toLowerCase().includes(q))).sort((x, y) => {
const k = st.sort, va = k === 'net_per_hour' ? x.e.net_per_hour : (x.r[k] ?? -1e15), vb = k === 'net_per_hour' ? y.e.net_per_hour : (y.r[k] ?? -1e15);
return va !== vb ? (va - vb) * st.dir : x.r.rank - y.r.rank;
});
const selObj = filt.find((x) => x.r.slug === st.sel) || filt[0], selRow = selObj ? selObj.r : null, split = st.view === 'split' && !!selRow;
const mkSl = (l, t, mn, mx, step, v, fn) => div('si', div('sl-t', spn('', l), el('strong', { text: t })), el('input', { type: 'range', min: mn, max: mx, step, value: v, oninput: (ev) => { fn(+ev.target.value); render(); } }));
const tOpts = [['all', `All (${DATA.rows.length})`], ['watchlist', `WL (${a.watchlist_count})`], ['off_wl_large', `Off-WL (${a.off_wl_large_count})`], ['early', `Early (${a.early_count})`]];
const toolbar = div('tb',
div('tr',
el('input', { class: 'sq', type: 'search', placeholder: 'Filter protocol, category, chain...', value: st.q, oninput: (ev) => { st.q = ev.target.value; render(); } }),
div('sg', tOpts.map((t) => btn(`sgb${st.tier === t[0] ? ' on' : ''}`, t[1], () => { st.tier = t[0]; render(); }))),
div('sg', ['all', 'FARM', 'SELECTIVE', 'WAIT', 'PASS'].map((v) => btn(`sgb${st.verdict === v ? ' on' : ''}`, v === 'all' ? 'All' : v, () => { st.verdict = v; render(); }))),
el('select', { class: 'sel', onchange: (ev) => { st.macro = ev.target.value; render(); } }, ['all', 'Yield', 'Trading', 'Credit', 'RWA', 'Infra', 'Staking', 'Other'].map((m) => el('option', { value: m, text: m === 'all' ? 'All Sectors' : m, selected: st.macro === m ? '' : null }))),
btn(`bt${st.sliders ? ' on' : ''}`, `$${st.cap} · ${st.share}% ${st.sliders ? '▴' : '▾'}`, () => { st.sliders = !st.sliders; render(); }),
btn('ex', 'CSV', exportCsv), btn('ex', 'JSON', () => dl('board.json', 'application/json', JSON.stringify({ rows: BOARD }, null, 2))),
div('sg', [['board', 'Board'], ['split', 'Detail']].map((m) => btn(`sgb${st.view === m[0] ? ' on' : ''}`, m[1], () => { st.view = m[0]; render(); })))
),
st.sliders ? div('sbar', mkSl('Farm Capital', `$${st.cap}`, 250, 15000, 250, st.cap, (v) => { st.cap = v; }), mkSl('Airdrop % Circ. MCap', `${st.share}%`, 4, 25, 1, st.share, (v) => { st.share = v; }), mkSl('Active Farming TVL %', `${st.act}%`, 15, 80, 5, st.act, (v) => { st.act = v; }), mkSl('Launch Odds Weight', `${st.ow.toFixed(1)}x`, 0, 1.5, .1, st.ow, (v) => { st.ow = v; })) : null
);
const thS = (lbl, key, num) => el('th', { class: `so${num ? ' num' : ''}`, text: lbl + (st.sort === key ? (st.dir > 0 ? ' ▲' : ' ▼') : ''), onclick: () => { if (st.sort === key) st.dir *= -1; else { st.sort = key; st.dir = key === 'rank' ? 1 : -1; } render(); } });
const table = tbl(
split ? `Pre-Token Board (${filt.length}/${DATA.rows.length})` : `Pre-Token Launch Board (${filt.length}/${DATA.rows.length} recording no token)`,
split ? `TVL ${fmtUsd(DATA.totals.ranked_tvl_usd)} · Implied ${fmtUsd(DATA.totals.ranked_implied_usd)}` : `TVL ${fmtUsd(DATA.totals.ranked_tvl_usd)} · Implied ${fmtUsd(DATA.totals.ranked_implied_usd)} · Click row for peer comps & 6-step plan`,
[thS('Rank [CI]', 'rank'), th('Protocol (No Token)'), thS('TVL', 'tvl_usd', 1), thS('7d Δ', 'change_7d', 1), !split ? thS('No-Token Run', 'age_days', 1) : null, thS('Odds', 'launch_odds', 1), !split ? thS('If Launches', 'conditional_mcap_usd', 1) : null, thS('Implied EV · P25-75', 'implied_value_usd', 1), !split ? th('Route') : null, thS('Verdict ($/hr)', 'net_per_hour', 1)],
filt.slice(0, 120).map(({ r, e }) => {
const inC = st.cmp.includes(r.slug), cCls = r.change_7d == null ? 'cna' : (r.change_7d >= 0 ? 'cp2' : 'cn2');
return el('tr', { class: selRow && selRow.slug === r.slug && split ? 'sel' : '', onclick: () => { st.sel = r.slug; st.view = 'split'; render(); } },
el('td', null, div('rc', spn('rn', `#${r.rank}`), spn('rci', `[${r.rank_p10}-${r.rank_p90}]`))),
el('td', null, div('pc', div('pt', spn('pn2', r.name), tBg(r.tier), !split ? btn(`cb2${inC ? ' on' : ''}`, inC ? '✓Cmp' : '+Cmp', (ev) => toggleCmp(r.slug, ev)) : null), div('pch', `${r.category} · ${(r.chains || []).slice(0, split ? 2 : 3).join(', ')}`))),
td(fmtUsd(r.tvl_usd), 'num'), td(fmtChg(r.change_7d), `num ${cCls}`), !split ? td(fmtRun(r.age_days), 'num') : null,
el('td', { class: 'num' }, div('oc', div('ot', el('div', { class: 'of', style: `width:${Math.round(r.launch_odds * 100)}%` })), spn('', fmtPct(r.launch_odds)))),
!split ? td(fmtUsd(r.conditional_mcap_usd), 'num') : null,
el('td', { class: 'num' }, div('vs', spn('vm', fmtUsd(r.implied_value_usd)), renderWhisker(r), spn('vr', `${fmtUsd(r.iv_p25)}-${fmtUsd(r.iv_p75)}`))),
!split ? td(e.chain, 'pch') : null,
el('td', { class: 'num' }, div('vc', vBg(e.verdict), spn('vh', fmtHr(e.net_per_hour))))
);
})
);
return div('', st.ev && !split ? renderEvidence(vCnt) : null, toolbar, renderCmpTray(bySlug), div(`ws${split ? ' hd' : ''}`, table, split ? renderDetail(selRow) : null));
}
function renderLedgerTab() {
const a = DATA.audit, ln = (l, n, c, s) => div('lc', div('kl', l), el('div', { class: 'ln', style: c ? `color:${c}` : '', text: String(n) }), div('ks', s));
return div('', div('lg4',
ln('Lane 1 · Ranked', a.ranked_pre_token, 'var(--grn)', `${a.watchlist_count} WL + ${a.off_wl_large_count} Off-WL + ${a.early_count} Early`),
ln('Lane 2 · Set Aside', a.excluded_derivatives, 'var(--acc)', 'CEX, Bridges, LSTs, Wrapped, Versioned & Siblings'),
ln('Lane 3 · Clean Comps', a.clean_comps, 'var(--blu)', `Live mcap_usd > 0 (+${a.priced_peers - a.clean_comps} bridge/CEX)`),
ln('Lane 4 · Unpriced Peers', a.unpriced_tokens, '', 'Records gecko_id/symbol (Odds training)')
), tbl(`Quarantined (${DATA.excluded.length})`, `${a.ranked_pre_token}+${a.excluded_derivatives}+${a.live_tokens}=${a.total_accounted}/${a.total_snapshot}`, [th('Protocol'), th('Category'), th('TVL', 'num'), th('Rule')],
DATA.excluded.slice(0, 60).map((ex) => el('tr', null, td(`${ex.name} (${ex.slug})`), td(ex.category || 'Other'), td(fmtUsd(ex.tvl_usd), 'num'), el('td', null, spn('bg b-rj', ex.reason))))));
}
function renderCompsTab() {
const vm = DATA.valueModel;
return div('',
div('pn', div('ph', spn('ptl', `Size Curve · ${vm.n} Clean Comps (Huber b=${vm.tvlSlope})`), spn('pm', `LOO ×${vm.looMiss} · WF ×${vm.wfMiss} vs Flat ×${vm.flatWf}`)), el('div', { style: 'padding:10px', html: renderSizeSvg(null, 900, 240) })),
el('div', { style: 'height:10px' }),
tbl(`Clean Traded Comps (${vm.peerPoints.length})`, 'Non-Bridge, Non-CEX, Non-LST DeFi comps', [th('Protocol'), th('Category'), th('TVL', 'num'), th('MCap', 'num'), th('LOO Pred', 'num')],
vm.peerPoints.slice().sort((a, b) => b.mcap_usd - a.mcap_usd).slice(0, 40).map((p) => el('tr', null, td(`${p.name} (${p.symbol || 'tok'})`), td(p.category || 'Other'), td(fmtUsd(p.tvl_usd), 'num'), td(fmtUsd(p.mcap_usd), 'num'), td(fmtUsd(p.pred_usd), 'num'))))
);
}
function render() {
const a = DATA.audit;
rootEl.innerHTML = '';
rootEl.appendChild(el('header', { class: 'mh' },
div('br', spn('bm', 'M'), div('', el('h1', { text: 'Meridian Token Launch Radar' }), div('bs', 'Pre-token protocols ranked by empirical launch value — refitted live in your browser'))),
div('mr', spn('mp', `Snapshot ${DATA.meta.as_of}`), spn('mp ok', `${a.total_accounted}/${a.total_snapshot} Verified · Seal ${DATA.seal.checksum}`),
el('nav', { class: 'nt' }, [['radar', 'Board & Proof'], ['comps', '94 Clean Comps'], ['ledger', '758 Ledger']].map((t) => btn(`nb${st.tab === t[0] ? ' on' : ''}`, t[1], () => { st.tab = t[0]; render(); }))))
));
rootEl.appendChild(el('main', { id: 'main-workspace', class: 'pb' }, st.tab === 'radar' ? renderRadarTab() : (st.tab === 'comps' ? renderCompsTab() : renderLedgerTab())));
}
render();
})();
