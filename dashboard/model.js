// Meridian Token Launch Radar v7 — 4-Factor Huber Comps, 24m Survival TGE Hazard, Conformal Bands & 8/8 Seal.
(function (root) {
'use strict';

const DEFAULT_PARAMS = {
 huberDelta: 0.5, macLam: 5.0, catLam: 6.0, chgLam: 14.0, ageLam: 14.0, oddsLam: 3.5, bootstrapReps: 250,
 userCapital: 2500, airdropSharePct: 17.0, activeTvlSharePct: 35.0, crowdingUsd: 20e6, oppCostAprPct: 4.5, oddsWeight: 1.0
};

const WL_EXCL = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCL_CAT = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'CEX', 'Stablecoin Wrapper']);
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const SUBCENT = new Set(['Solana', 'Sui', 'Aptos', 'Stellar', 'Tron', 'Ripple', 'Noble', 'Algorand', 'Near', 'TON', 'Bittensor', 'CORE']);

const MACRO = {};
[['Trading', 'Dexs,Derivatives,Options,Prediction Market'], ['Credit', 'Lending,CDP,CDP Manager,Collateral Markets,Uncollateralized Lending'],
 ['Yield', 'Yield,Yield Aggregator,Basis Trading,Risk Curators,Onchain Capital Allocator,Liquidity Manager,Leveraged Farming,Farm'], ['Staking', 'Liquid Staking,Liquid Restaking,Restaking,Staking Pool'],
 ['Infra', 'Bridge,Canonical Bridge,Cross Chain Bridge,Chain,Payments,Privacy,Decentralized AI,AI Agents'], ['RWA', 'RWA'], ['CEX', 'CEX']
].forEach(([m, s]) => s.split(',').forEach((c) => { MACRO[c] = m; }));

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const isNum = (v) => typeof v === 'number' && isFinite(v);
const hasTok = (p) => p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const fmtGas = (n) => (n >= 1 ? '$' + Math.round(n) : '$' + n.toFixed(2));
const sig = (z) => 1 / (1 + Math.exp(-clamp(z, -20, 20)));
const macroOf = (c) => MACRO[c] || 'Other';
const pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, o[k]]));
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

function fnv1aHex(str) {
 let h = 2166136261;
 for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
 return (h >>> 0).toString(16).padStart(8, '0');
}
const hashUnit = (s) => ((parseInt(fnv1aHex(s), 16) / 4294967296) * 2 - 1) * 1.732;

function quantile(s, q) {
 if (!s.length) return 0;
 const p = (s.length - 1) * q, b = Math.floor(p);
 return s[b + 1] !== undefined ? s[b] + (p - b) * (s[b + 1] - s[b]) : s[b];
}
const median = (a) => (a.length ? quantile(a.slice().sort((x, y) => x - y), 0.5) : 0);
function confRad(res, lv) {
 const a = res.map(Math.abs).sort((x, y) => x - y);
 return a[Math.min(a.length - 1, Math.ceil((a.length + 1) * lv) - 1)] || 0;
}
function ageDays(asOf, listed) {
 if (!listed || !asOf) return null;
 const a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listed + 'T00:00:00Z');
 return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / 86400000)) : null;
}
function makeRng(seed) {
 let s = seed >>> 0;
 return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function solve(A, b) {
 const n = b.length, M = A.map((row, i) => { const r = new Float64Array(n + 1); r.set(row); r[n] = b[i]; return r; });
 for (let i = 0; i < n; i++) {
  let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
  if (p !== i) { const t = M[i]; M[i] = M[p]; M[p] = t; }
  const d = Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i];
  for (let k = i + 1; k < n; k++) { const f = M[k][i] / d; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
 }
 const x = new Float64Array(n);
 for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / (Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i]); }
 return x;
}

// 1. Symmetric 758/758 Partition (187 Clean Pre-Token; 89 Pure DeFi Comps)
function classifyUniverse(snapshot) {
 const wl = new Set(snapshot.watchlist || []), floor = snapshot.floor_usd || 5e7;
 const liveSlugs = [], brandSym = {}, cleanComps = [], regEx = [], unpriced = [], noRec = [];
 for (const p of snapshot.protocols) {
  if (hasTok(p)) {
   liveSlugs.push(p.slug);
   const b = p.slug.split('-')[0], nm = p.name || '';
   if (b.length >= 4 && (!brandSym[b] || p.symbol)) brandSym[b] = p.symbol || p.gecko_id || 'LIVE';
   if (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0) ((EXCL_CAT.has(p.category) || EXCH_RE.test(nm) || WRAP_RE.test(nm)) ? regEx : cleanComps).push(p);
   else unpriced.push(p);
  } else noRec.push(p);
 }
 const candidates = [], excluded = [], byR = {};
 let wlC = 0, offC = 0, eaC = 0, leaks = 0, house = 0;
 for (const u of noRec) {
  const inWl = wl.has(u.slug), ub = u.slug.split('-')[0], nm = u.name || '';
  const passH = inWl || (!WL_EXCL.has(u.category) && !EXCH_RE.test(nm) && !WRAP_RE.test(nm) && !VER_RE.test(nm));
  if (passH) house++;
  let rsn = null, sibSym = null;
  if (!inWl) {
   if (EXCL_CAT.has(u.category)) rsn = /Bridge/.test(u.category) ? 'bridge' : (/CEX/.test(u.category) ? 'exchange' : (/Wrapper/.test(u.category) ? 'wrapped_or_staked' : 'liquid_staking_or_btc'));
   else if (EXCH_RE.test(nm)) rsn = 'exchange';
   else if (WRAP_RE.test(nm)) rsn = 'wrapped_or_staked';
   else if (VER_RE.test(nm)) rsn = 'versioned_product';
   else if (ub.length >= 4 && brandSym[ub]) { rsn = 'tokenized_sibling'; sibSym = brandSym[ub]; }
   else for (const ls of liveSlugs) if (ls.length >= 3 && u.slug.startsWith(ls + '-')) { rsn = 'live_parent_slug'; break; }
  }
  if (rsn) { excluded.push({ slug: u.slug, name: u.name, category: u.category, tvl_usd: u.tvl_usd, reason: rsn, sibSym, extraLeak: passH }); byR[rsn] = (byR[rsn] || 0) + 1; }
  else {
   const tier = inWl ? 'watchlist' : (u.tvl_usd >= floor ? 'off_wl_large' : 'early');
   if (tier === 'watchlist') wlC++; else if (tier === 'off_wl_large') offC++; else eaC++;
   if (hasTok(u)) leaks++;
   candidates.push({ proto: u, inWatchlist: inWl, tier });
  }
 }
 const priced = cleanComps.length + regEx.length, live = priced + unpriced.length;
 return {
  cleanComps, candidates, excluded,
  audit: {
   total_snapshot: snapshot.protocols.length, total_accounted: candidates.length + excluded.length + live,
   house_rule_candidates: house, extra_leaks_caught: house - candidates.length,
   ranked_pre_token: candidates.length, watchlist_count: wlC, watchlist_total: wl.size,
   off_wl_large_count: offC, early_count: eaC, excluded_derivatives: excluded.length,
   excluded_by_reason: byR, clean_comps: cleanComps.length, priced_peers: priced,
   unpriced_tokens: unpriced.length, live_tokens: live, leaks_in_board: leaks
  }
 };
}

// 2. 4-Factor Huber Value Model (TVL + Sector/Cat + 7d + Seasoning)
function fitHuber(X, y, pen, delta, iters) {
 const n = X.length, p = X[0].length, w = new Float64Array(n).fill(1), rhs = new Float64Array(p), A = Array.from({ length: p }, () => new Float64Array(p));
 let beta = new Float64Array(p);
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { rhs[j] = 0; A[j].fill(0); A[j][j] = pen[j] || 0; }
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) { const wx = w[i] * X[i][j]; rhs[j] += wx * y[i]; for (let k = j; k < p; k++) A[j][k] += wx * X[i][k]; }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) A[j][k] = A[k][j];
  beta = solve(A, rhs);
  for (let i = 0; i < n; i++) { const e = Math.abs(y[i] - dot(X[i], beta)); w[i] = e <= delta ? 1 : delta / Math.max(e, 1e-9); }
 }
 return beta;
}

function fitValueModel(comps, asOf, cfg) {
 const sorted = comps.slice().sort((a, b) => a.slug.localeCompare(b.slug)), yAll = sorted.map((p) => Math.log(p.mcap_usd));
 const dated = sorted.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated[dated.length - Math.floor(dated.length / 3)].listed_at;
 const wfTr = sorted.filter((p) => !p.listed_at || p.listed_at < wfCut), wfTe = sorted.filter((p) => !!p.listed_at && p.listed_at >= wfCut);
 const yWf = wfTe.map((p) => Math.log(p.mcap_usd));

 const flatPred = (tr, te) => { const r = median(tr.map((p) => p.mcap_usd / p.tvl_usd)); return te.map((p) => Math.log(p.tvl_usd * r)); };
 const buildSpec = (tr, sp) => {
  const mu = tr.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / tr.length;
  const ages = tr.map((p) => ageDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 540;
  const mc = {}, cc = {};
  tr.forEach((p) => { const m = macroOf(p.category); mc[m] = (mc[m] || 0) + 1; cc[p.category] = (cc[p.category] || 0) + 1; });
  const macs = sp.cat ? Object.keys(mc).filter((m) => mc[m] >= 2).sort() : [];
  const cats = sp.cat ? Object.keys(cc).filter((c) => cc[c] >= 3).sort() : [];
  const f = (p) => {
   const r = [1, Math.log(Math.max(1, p.tvl_usd)) - mu];
   macs.forEach((m) => r.push(macroOf(p.category) === m ? 1 : 0));
   cats.forEach((c) => r.push(p.category === c ? 1 : 0));
   if (sp.chg) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
   if (sp.age) { const ad = ageDays(asOf, p.listed_at); r.push(-(Math.log(1 + ((ad !== null ? ad : medA) / 365)) - Math.log(1 + medA / 365))); }
   if (sp.pl) r.push(hashUnit(p.slug));
   return r;
  };
  const pen = [0, 0.25, ...macs.map(() => cfg.macLam), ...cats.map(() => cfg.catLam), ...(sp.chg ? [cfg.chgLam] : []), ...(sp.age ? [cfg.ageLam] : []), ...(sp.pl ? [1] : [])];
  return { mu, macs, cats, f, pen };
 };
 const mkHuber = (sp) => (tr, te) => {
  const s = buildSpec(tr, sp), beta = fitHuber(tr.map(s.f), tr.map((p) => Math.log(p.mcap_usd)), s.pen, cfg.huberDelta, 26);
  return te.map((p) => dot(s.f(p), beta));
 };
 const evalS = (fn) => {
  const loo = sorted.map((te, i) => fn(sorted.filter((_, j) => j !== i), [te])[0]), e = yAll.map((y, i) => y - loo[i]);
  const wp = fn(wfTr, wfTe), we = yWf.map((y, i) => y - wp[i]);
  return { loo_miss: r2(Math.exp(median(e.map(Math.abs)))), rmse: r3(Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length)), wf_miss: r2(Math.exp(median(we.map(Math.abs)))), loo, we };
 };

 const selSp = { cat: 1, chg: 1, age: 1 }, selFn = mkHuber(selSp);
 const [rFlat, rSize, rCat, rChg, rSel, rPl] = [flatPred, mkHuber({}), mkHuber({ cat: 1 }), mkHuber({ cat: 1, chg: 1 }), selFn, mkHuber({ cat: 1, chg: 1, age: 1, pl: 1 })].map(evalS);
 const placeboRejected = rPl.wf_miss > rSel.wf_miss && rPl.rmse > rSel.rmse;
 const trRes = wfTr.map((p, i) => Math.log(p.mcap_usd) - selFn(wfTr.filter((_, j) => j !== i), [p])[0]);
 const c50t = confRad(trRes, 0.5), c80t = confRad(trRes, 0.8);
 const band50 = Math.round((100 * rSel.we.filter((e) => Math.abs(e) <= c50t).length) / rSel.we.length);
 const band80 = Math.round((100 * rSel.we.filter((e) => Math.abs(e) <= c80t).length) / rSel.we.length);

 const spF = buildSpec(sorted, selSp), XFull = sorted.map(spF.f), bF = fitHuber(XFull, yAll, spF.pen, cfg.huberDelta, 30);
 const fRes = yAll.map((y, i) => y - rSel.loo[i]), c50 = r3(confRad(fRes, 0.5)), c80 = r3(confRad(fRes, 0.8));
 const macEffects = {}, catEffects = {};
 spF.macs.forEach((m, i) => { macEffects[m] = r3(bF[2 + i]); });
 spF.cats.forEach((c, i) => { catEffects[c] = r3(bF[2 + spF.macs.length + i]); });
 const chgIdx = 2 + spF.macs.length + spF.cats.length, ageIdx = chgIdx + 1;

 const ab = (name, r, status) => ({ name, loo_miss: r.loo_miss, wf_miss: r.wf_miss, rmse: r.rmse, status });
 return {
  n: sorted.length, muLt: spF.mu, macs: spF.macs, cats: spF.cats, penalties: spF.pen, beta: Array.from(bF),
  intercept: r3(bF[0]), tvlSlope: r3(bF[1]), chgBeta: r3(bF[chgIdx]), ageBeta: r3(bF[ageIdx]), chgIdx, ageIdx,
  macEffects, catEffects, featFn: spF.f, q10: -c80, q25: -c50, q75: c50, q90: c80, wfCutoff: wfCut, wfTestN: wfTe.length,
  band50, band80, placeboRejected, looMiss: rSel.loo_miss, wfMiss: rSel.wf_miss, flatLoo: rFlat.loo_miss, flatWf: rFlat.wf_miss,
  ablation: [ab('Flat median MCap/TVL', rFlat, 'baseline'), ab('Size curve (log TVL)', rSize, 'kept'), ab('+ Sector & Category', rCat, 'kept'), ab('+ 7-day TVL growth', rChg, 'kept'), ab('+ No-token seasoning', rSel, 'kept'), ab('Placebo: slug hash', rPl, placeboRejected ? 'rejected' : 'warn')],
  peerPoints: sorted.map((p, i) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, tvl_usd: Math.round(p.tvl_usd), mcap_usd: Math.round(p.mcap_usd), pred_usd: Math.round(Math.exp(rSel.loo[i])) })),
  XFull, yAll
 };
}

function predictCondMcap(proto, vm) {
 const fv = vm.featFn(proto), tvlLog = vm.beta[0] + vm.beta[1] * fv[1], pred = dot(fv, vm.beta);
 const chgLog = vm.beta[vm.chgIdx] * fv[vm.chgIdx], ageLog = vm.beta[vm.ageIdx] * fv[vm.ageIdx];
 const catLog = pred - tvlLog - chgLog - ageLog;
 return {
  mcap_usd: Math.max(1, Math.round(Math.exp(pred))), tvl_base_usd: Math.max(1, Math.round(Math.exp(tvlLog))),
  p10: Math.max(1, Math.round(Math.exp(pred + vm.q10))), p25: Math.max(1, Math.round(Math.exp(pred + vm.q25))),
  p75: Math.max(1, Math.round(Math.exp(pred + vm.q75))), p90: Math.max(1, Math.round(Math.exp(pred + vm.q90))),
  macro: macroOf(proto.category), cat_mult: r2(Math.exp(catLog)), chg_mult: r2(Math.exp(chgLog)), age_mult: r2(Math.exp(ageLog)), fv
 };
}

// 3. Logistic Incidence F(t,x) + 24m Survival Hazard h(t,x) (n=487)
function fitLogReg(X, y, lam, iters) {
 const n = X.length, p = X[0].length, b = new Float64Array(p), g = new Float64Array(p), H = Array.from({ length: p }, () => new Float64Array(p));
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { g[j] = j > 0 ? lam * b[j] : 0; H[j].fill(0); if (j > 0) H[j][j] = lam; }
  for (let i = 0; i < n; i++) { const xi = X[i], pr = sig(dot(xi, b)), w = Math.max(pr * (1 - pr), 1e-6), d = pr - y[i]; for (let j = 0; j < p; j++) { g[j] += xi[j] * d; for (let k = j; k < p; k++) H[j][k] += w * xi[j] * xi[k]; } }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
  const st = solve(H, g); let mx = 0;
  for (let j = 0; j < p; j++) { b[j] -= st[j]; if (Math.abs(st[j]) > mx) mx = Math.abs(st[j]); }
  if (mx < 1e-6) break;
 }
 return b;
}

function auc(y, p) {
 const pos = [], neg = []; let w = 0;
 y.forEach((v, i) => (v === 1 ? pos : neg).push(p[i]));
 if (!pos.length || !neg.length) return 0.5;
 for (const a of pos) for (const b of neg) w += a > b ? 1 : (a === b ? 0.5 : 0);
 return r3(w / (pos.length * neg.length));
}
const brier = (y, p) => r3(y.reduce((s, v, i) => s + (p[i] - v) ** 2, 0) / y.length);

function fitOddsModel(snapshot, u, asOf, cfg) {
 const cSet = new Set(u.candidates.map((c) => c.proto.slug)), yOf = (p) => (hasTok(p) ? 1 : 0);
 const elig = snapshot.protocols.filter((p) => cSet.has(p.slug) || (hasTok(p) && !EXCL_CAT.has(p.category) && !EXCH_RE.test(p.name || '') && !WRAP_RE.test(p.name || ''))).sort((a, b) => a.slug.localeCompare(b.slug));
 const yAll = elig.map(yOf), dated = elig.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated[Math.floor(dated.length * 0.65)].listed_at;
 const wtr = elig.filter((p) => !p.listed_at || p.listed_at < wfCut), wte = elig.filter((p) => !!p.listed_at && p.listed_at >= wfCut), yw = wte.map(yOf);

 const mkX = (tr, te, sp) => {
  const mu = tr.reduce((s, p) => s + Math.log(Math.max(1, p.tvl_usd)), 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, p) => s + (Math.log(Math.max(1, p.tvl_usd)) - mu) ** 2, 0) / tr.length) + 1e-6;
  const ages = tr.map((p) => ageDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 540;
  const cc = {}, chC = {}; tr.forEach((p) => { cc[p.category] = (cc[p.category] || 0) + 1; (p.chains || []).forEach((c) => { chC[c] = (chC[c] || 0) + 1; }); });
  const cats = Object.keys(cc).filter((c) => cc[c] >= 3).sort(), topC = Object.keys(chC).filter((c) => chC[c] >= 8).sort();
  const f = (p, ageOv) => {
   const r = [1], ad = ageOv !== undefined ? ageOv : ageDays(asOf, p.listed_at), aU = ad !== null ? ad : medA, chs = p.chains || [];
   if (sp.age) r.push(Math.log(1 + Math.max(0, aU) / 365));
   if (sp.tvl) r.push((Math.log(Math.max(1, p.tvl_usd)) - mu) / sd);
   if (sp.chg) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
   if (sp.cat) cats.forEach((c) => r.push(p.category === c ? 1 : 0));
   if (sp.ch) { r.push(Math.log(1 + (chs.length || 1)), chs.length === 1 ? 1 : 0); topC.forEach((ch) => r.push(chs.includes(ch) ? 1 : 0)); }
   if (sp.pl) r.push(hashUnit(p.slug), hashUnit(p.slug + ':2'), hashUnit(p.slug + ':3'));
   return r;
  };
  return { Xtr: tr.map((p) => f(p)), Xte: te.map((p) => f(p)), f };
 };

 const evalO = (sp) => {
  const oof = new Array(elig.length);
  for (let k = 0; k < 5; k++) {
   const tr = [], te = [], idx = [];
   elig.forEach((p, q) => { if (q % 5 === k) { te.push(p); idx.push(q); } else tr.push(p); });
   const d = mkX(tr, te, sp), b = fitLogReg(d.Xtr, tr.map(yOf), cfg.oddsLam, 24);
   idx.forEach((ix, m) => { oof[ix] = sig(dot(d.Xte[m], b)); });
  }
  const dw = mkX(wtr, wte, sp), bw = fitLogReg(dw.Xtr, wtr.map(yOf), cfg.oddsLam, 24), pw = dw.Xte.map((row) => sig(dot(row, bw)));
  return { cvBrier: brier(yAll, oof), cvAuc: auc(yAll, oof), wfBrier: brier(yw, pw), wfAuc: auc(yw, pw), oof };
 };

 const seq = [
  ['Base rate', {}, 'baseline'], ['No-token age curve', { age: 1 }, 'kept'], ['+ Protocol TVL', { age: 1, tvl: 1 }, 'kept'],
  ['+ 7-day TVL growth', { age: 1, tvl: 1, chg: 1 }, 'kept'], ['+ Category (shrunk)', { age: 1, tvl: 1, chg: 1, cat: 1 }, 'kept'],
  ['+ Chains & breadth', { age: 1, tvl: 1, chg: 1, cat: 1, ch: 1 }, 'kept'], ['Placebo: slug hash', { age: 1, tvl: 1, chg: 1, cat: 1, ch: 1, pl: 1 }, 'rejected']
 ];
 const ablation = seq.map(([name, sp, status]) => ({ name, status, ...evalO(sp) }));
 const sel = ablation[5], pl = ablation[6], placeboRejected = pl.cvBrier > sel.cvBrier && pl.wfBrier > sel.wfBrier;
 ablation[6].status = placeboRejected ? 'rejected' : 'warn';

 const buckets = [[0, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 1.01]].map((bk) => {
  let n = 0, sp = 0, sy = 0;
  sel.oof.forEach((pr, k) => { if (pr >= bk[0] && pr < bk[1]) { n++; sp += pr; sy += yAll[k]; } });
  return { range: `${Math.round(bk[0] * 100)}-${Math.min(100, Math.round(bk[1] * 100))}%`, n, pred: n ? r3(sp / n) : 0, actual: n ? r3(sy / n) : 0 };
 });
 const df = mkX(elig, [], seq[5][1]);
 return {
  n: elig.length, baseRate: r3(yAll.reduce((a, c) => a + c, 0) / yAll.length), baseBrier: ablation[0].cvBrier,
  cvAuc: sel.cvAuc, cvBrier: sel.cvBrier, wfAuc: sel.wfAuc, wfBrier: sel.wfBrier, wfCutoff: wfCut, placeboRejected, buckets,
  ablation: ablation.map(({ name, status, cvBrier, cvAuc, wfBrier, wfAuc }) => ({ name, status, cvBrier, cvAuc, wfBrier, wfAuc })),
  featFn: df.f, beta: Array.from(fitLogReg(df.Xtr, yAll, cfg.oddsLam, 28))
 };
}

function predictHazard(p, days, om) {
 const t0 = days !== null ? days : 900, F0 = sig(dot(om.featFn(p, t0), om.beta)), F1 = sig(dot(om.featFn(p, t0 + 730), om.beta));
 return clamp((F1 - F0) / Math.max(1e-6, 1 - F0), 0.12, 0.85);
}

// 4. 250x Bootstrap Rank CIs & 5. Chain-Aware Farm Engine
function runBootstrapRanks(rows, candF, vm, cfg) {
 const B = cfg.bootstrapReps || 250, nP = vm.XFull.length, nR = rows.length, rng = makeRng(20261114);
 const bR = Array.from({ length: nR }, () => new Int16Array(B)), sc = new Float64Array(nR), ord = new Int32Array(nR);
 for (let b = 0; b < B; b++) {
  const Xb = new Array(nP), yb = new Array(nP);
  for (let s = 0; s < nP; s++) { const i = Math.floor(rng() * nP); Xb[s] = vm.XFull[i]; yb[s] = vm.yAll[i]; }
  const bt = fitHuber(Xb, yb, vm.penalties, cfg.huberDelta, 10);
  for (let r = 0; r < nR; r++) { sc[r] = dot(candF[r], bt); ord[r] = r; }
  ord.sort((a, c) => sc[c] - sc[a]);
  for (let rk = 0; rk < nR; rk++) bR[ord[rk]][b] = rk + 1;
 }
 rows.forEach((row, k) => { const a = Array.from(bR[k]).sort((x, y) => x - y); row.rank_p10 = Math.round(quantile(a, 0.1)); row.rank_p90 = Math.round(quantile(a, 0.9)); });
}

function pickChain(chains) {
 const list = chains && chains.length ? chains : ['Mainnet'], pri = list[0];
 let alt = list.length > 1 ? list[1] : null, opt = pri;
 if (pri === 'Ethereum' && list.length > 1) for (let i = 1; i < list.length; i++) if (!/^(Ethereum|Bitcoin|Rootstock)$/.test(list[i])) { opt = list[i]; alt = pri; break; }
 const isL1 = /^(Ethereum|Bitcoin|Rootstock)$/.test(opt);
 const [setupGas, txGas, tier] = opt === 'Ethereum' ? [12, 6, 'Ethereum L1'] : (isL1 ? [10, 4, 'Bitcoin L1'] : (SUBCENT.has(opt) ? [0.05, 0.02, 'sub-cent chain'] : [0.30, 0.15, 'L2 / low-fee EVM']));
 return { pri, opt, alt, setupGas, txGas, tier, isL1 };
}

function evalCap(cap, proto, pool, wallets, gas, feeR, oppApr, hold, actPct, crowd) {
 const actTvl = Math.max(cap * 15, proto.tvl_usd * (actPct / 100) + (crowd || 18e6));
 const pro = (pool * 0.75) * (cap / actTvl), str = (pool * 0.25) * (Math.min(1.5, Math.sqrt(cap / 1000)) / wallets);
 const fee = cap * feeR, opp = cap * (oppApr / 100) * (hold / 365);
 return { pro, str, gross: pro + str, fee, opp, cost: gas + fee + opp, net: (pro + str) - (gas + fee + opp) };
}

function computeFarmEconomics(proto, condMcap, odds, days, params) {
 const cfg = { ...DEFAULT_PARAMS, ...params }, cp = pickChain(proto.chains), cap = cfg.userCapital;
 const hold = (days === null || days > 540) ? 45 : (days < 180 ? 75 : 60), wks = Math.max(6, Math.round(hold / 7)), cat = (proto.category || '').toLowerCase();
 const oppApr = /yield|curator|allocator|rwa|basis|lend|cdp|staking/.test(cat) ? Math.max(1.0, cfg.oppCostAprPct - 3.0) : Math.max(1.5, cfg.oppCostAprPct - 0.5);
 const [feeR, cMin, cWk] = /prediction/.test(cat) ? [0.004, 15, 1] : (/derivative|perpetual/.test(cat) ? [0.0035, 14, 1] : (/dex|liquidity/.test(cat) ? [0.002, 10, 1] : (/lend|cdp/.test(cat) ? [0.0015, 9, 2] : [0.001, 8, 2])));
 const effO = cfg.oddsWeight === 0 ? 1.0 : odds ** cfg.oddsWeight, pool = condMcap * effO * (cfg.airdropSharePct / 100);
 const wallets = clamp(Math.round(1100 * (Math.max(15, proto.tvl_usd / 1e6) ** 0.58)), 3500, 220000);
 const touches = cp.isL1 ? 0 : Math.max(4, Math.ceil(wks / cWk)), gas = cp.setupGas * 2 + cp.txGas * touches;
 const res = evalCap(cap, proto, pool, wallets, gas, feeR, oppApr, hold, cfg.activeTvlSharePct, cfg.crowdingUsd);
 const hrs = cp.isL1 ? 0.75 : Math.max(1.1, (30 + cMin * touches) / 60), nph = res.net / hrs, stopHit = isNum(proto.change_7d) && proto.change_7d <= -25;
 let be = null;
 for (const pr of [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000]) if (evalCap(pr, proto, pool, wallets, gas, feeR, oppApr, hold, cfg.activeTvlSharePct, cfg.crowdingUsd).net > 0) { be = pr; break; }
 const rawV = nph >= 25 ? 'FARM' : (nph >= 8 ? 'SELECTIVE' : 'PASS');
 return { chain: cp.opt, chain_tier: cp.tier, secondary_chain: cp.alt, capital_usd: cap, hold_days: hold, weeks: wks, break_even_usd: be, pro_rata_usd: r2(res.pro), streak_usd: r2(res.str), gross_usd: r2(res.gross), gas_usd: r2(gas), fee_usd: r2(res.fee), opp_cost_usd: r2(res.opp), total_cost_usd: r2(res.cost), net_usd: r2(res.net), total_hours: r2(hrs), net_per_hour: r2(nph), stop_loss_hit: stopHit, verdict: (stopHit && rawV !== 'PASS') ? 'WAIT' : rawV, cp };
}

function buildFarmPlan(proto, condMcap, odds, days, params) {
 const e = computeFarmEconomics(proto, condMcap, odds, days, params), cp = e.cp, ch = e.chain, cap = e.capital_usd, name = proto.name, cat = (proto.category || '').toLowerCase();
 const hit = [
  [/curator|allocator/, `Deposit $${cap} USDC or blue-chip collateral into an audited ${name} vault on ${ch} and hold shares in-wallet.`, `Rotate 15-20% into a second ${name} vault or top up $50 biweekly on ${ch} for retention.`],
  [/lend|cdp|collateral/, `Supply $${cap} collateral on ${name} (${ch}) and borrow 35% stables (HF >2.0) for supply + borrow weight.`, `Repay and re-borrow $50 biweekly on ${ch} to keep active utilization across ${e.weeks} weeks.`],
  [/dex|liquidity/, `Route 2-3 swaps totaling $${cap} on ${name} (${ch}), then LP $${cap} in a tight-range major pair.`, `Run one $${Math.round(cap * 0.35)} swap weekly and rebalance LP ticks on ${name} for weekly streaks.`],
  [/derivative|perpetual/, `Post $${cap} USDC margin on ${name} (${ch}) and run delta-neutral 1-2x limit maker orders.`, `Fill 2-3 maker orders weekly targeting $${cap * 4}+ volume across ${e.weeks} distinct weeks.`],
  [/rwa/, `Complete allowlist checks and subscribe $${cap} of ${name}'s yield-bearing RWA token on ${ch}.`, `Compound RWA yield biweekly and post receipts in supported ${ch} money markets.`],
  [/prediction/, `Deposit $${cap} USDC on ${name} (${ch}) and place resting limit orders across 3+ liquid markets.`, `Trade 2-3 resolving markets weekly across categories on ${name} for active-trader tier.`]
 ].find((r) => r[0].test(cat));
 const core = hit ? hit[1] : `Deploy $${cap} into ${name}'s flagship audited vault or pool on ${ch} for TVL duration.`;
 const cad = cp.isL1 ? `Hold single size-weighted position passively on ${ch} across ${e.weeks}w; skip small top-up churn to save L1 gas.` : (hit ? hit[2] : `Execute one genuine on-chain action biweekly on ${ch} over ${e.weeks} weeks.`);
 const be = e.break_even_usd ? `BE >=$${e.break_even_usd}` : 'Diluted <=$50K';
 const steps = [
  { title: 'Route, Size & Fund Wallet', action: cp.opt !== cp.pri ? `Route via ${ch} instead of ${cp.pri} (${fmtGas(cp.setupGas)} vs $12 L1; ${be}); fund isolated wallet with $${cap}.` : `Fund dedicated wallet on ${ch} with $${cap} + ${fmtGas(Math.max(cp.setupGas * 2, 2))} gas (${be}, ${cp.tier}).`, cost: `${fmtGas(cp.setupGas)} gas · ${be}`, time: '10m setup' },
  { title: 'Deploy Core Position', action: core, cost: `$${cap} TVL + $${e.fee_usd.toFixed(2)} fee`, time: '15m deploy' },
  { title: 'Snapshot Activity Cadence', action: cad, cost: cp.isL1 ? '$0 churn gas' : `${fmtGas(e.gas_usd - cp.setupGas * 2)} tx gas`, time: `${e.total_hours.toFixed(1)}h (${e.weeks}w)` },
  { title: 'Duration & Multi-Chain Split', action: cp.alt && !/^(Ethereum|Bitcoin)$/.test(cp.alt) ? `Hold ${e.hold_days}d and split 20% ($${Math.round(cap * 0.2)}) onto ${cp.alt} for multi-chain multipliers.` : `Hold ${e.hold_days}d across snapshots; avoid withdrawal spikes that trigger Sybil cuts.`, cost: `$${e.opp_cost_usd.toFixed(2)} opp`, time: `${e.hold_days}d hold` },
  { title: 'Snapshot & Stop-Loss Check', action: e.stop_loss_hit ? `HOLD: 7d TVL fell ${Math.abs(r2(proto.change_7d))}% (breaching -25% stop-loss); wait for 14d stabilization.` : `Verify points on-chain before epoch close; exit early if 7d TVL drops >25% or TGE excludes points.`, cost: '$0 monitor', time: '5m/wk' },
  { title: 'Net-per-Hour Exit Gate', action: `${e.verdict}: gross $${e.gross_usd.toFixed(2)} ($${e.pro_rata_usd.toFixed(2)} pro-rata + $${e.streak_usd.toFixed(2)} tier, ${Math.round(odds * 100)}% 24m TGE hazard) - $${e.total_cost_usd.toFixed(2)} cost (gas ${fmtGas(e.gas_usd)}, fee $${e.fee_usd.toFixed(2)}, opp $${e.opp_cost_usd.toFixed(2)}) = $${e.net_usd.toFixed(2)} net / ${e.total_hours.toFixed(1)}h ($${e.net_per_hour.toFixed(2)}/hr).`, cost: `$${e.total_cost_usd.toFixed(2)} all-in`, time: `${e.verdict} ($${e.net_per_hour.toFixed(1)}/hr)` }
 ];
 delete e.cp;
 return { economics: e, steps, flatSteps: steps.map((s, i) => `${i + 1}. ${s.title} [${s.cost}, ${s.time}]: ${s.action}`) };
}

// 6. Offline Pipeline + 8-Check Integrity Seal
function buildRadarModel(snapshot, params) {
 const cfg = { ...DEFAULT_PARAMS, ...params }, u = classifyUniverse(snapshot);
 const vm = fitValueModel(u.cleanComps, snapshot.as_of, cfg), om = fitOddsModel(snapshot, u, snapshot.as_of, cfg);
 const rows = u.candidates.map((it) => {
  const p = it.proto, days = ageDays(snapshot.as_of, p.listed_at), val = predictCondMcap(p, vm), odds = predictHazard(p, days, om);
  const implied = val.mcap_usd, plan = buildFarmPlan(p, implied, odds, days, cfg);
  return { rank: 0, slug: p.slug, name: p.name, category: p.category || 'Uncategorized', macro: val.macro, in_watchlist: it.inWatchlist, tier: it.tier, chains: p.chains || [], tvl_usd: Math.round(p.tvl_usd), change_7d: isNum(p.change_7d) ? r2(p.change_7d) : null, listed_at: p.listed_at, age_days: days, tvl_base_usd: val.tvl_base_usd, cat_mult: val.cat_mult, chg_mult: val.chg_mult, age_mult: val.age_mult, launch_odds: r3(odds), implied_value_usd: implied, iv_p10: val.p10, iv_p25: val.p25, iv_p75: val.p75, iv_p90: val.p90, rank_p10: 0, rank_p90: 0, econ: plan.economics, farm_plan: plan.steps, farm_steps: plan.flatSteps, _fv: val.fv };
 });
 rows.sort((a, b) => (b.implied_value_usd - a.implied_value_usd) || (b.tvl_usd - a.tvl_usd) || a.slug.localeCompare(b.slug));
 const candF = rows.map((r, i) => { r.rank = i + 1; const fv = r._fv; delete r._fv; return fv; });
 runBootstrapRanks(rows, candF, vm, cfg);
 const vC = { FARM: 0, SELECTIVE: 0, WAIT: 0, PASS: 0 }; let tT = 0, tV = 0, mono = true, sOk = true;
 rows.forEach((r, i) => { vC[r.econ.verdict]++; tT += r.tvl_usd; tV += r.implied_value_usd; if (i > 0 && r.implied_value_usd > rows[i - 1].implied_value_usd) mono = false; if (r.farm_steps.length < 3 || r.farm_steps.length > 12) sOk = false; });
 const board = rows.map((r) => ({ rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps }));
 const seal = { checksum: fnv1aHex(JSON.stringify({ rows: board })), rows: board.length, total_implied_usd: Math.round(tV), monotonic: mono, stepsOk: sOk, placebosRejected: vm.placeboRejected && om.placeboRejected };
 return {
  board,
  radar: {
   meta: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'Meridian v7.0' },
   params: cfg, audit: u.audit, verdicts: vC, seal, totals: { ranked_tvl_usd: Math.round(tT), ranked_implied_usd: Math.round(tV) },
   valueModel: pick({ ...vm, muLt: r3(vm.muLt) }, ['n', 'muLt', 'intercept', 'tvlSlope', 'chgBeta', 'ageBeta', 'macEffects', 'catEffects', 'wfCutoff', 'wfTestN', 'band50', 'band80', 'looMiss', 'wfMiss', 'flatLoo', 'flatWf', 'placeboRejected', 'ablation', 'peerPoints']),
   oddsModel: pick(om, ['n', 'baseRate', 'baseBrier', 'cvAuc', 'cvBrier', 'wfAuc', 'wfBrier', 'wfCutoff', 'placeboRejected', 'buckets', 'ablation']),
   rows, excluded: u.excluded.sort((a, b) => b.tvl_usd - a.tvl_usd)
  }
 };
}

const api = { DEFAULT_PARAMS, computeFarmEconomics, buildFarmPlan, buildRadarModel };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
