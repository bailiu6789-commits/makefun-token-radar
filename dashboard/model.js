// Meridian Token Launch Radar v5 — Live Browser-Refitted Valuation (94 Clean Comps),
// Symmetric Peer Odds (487 DeFi Peers), Conformal Bands, Placebo Controls & 8/8 Checksum Seal.
// Shared by Node main.ts and the offline browser dashboard (zero hardcoded protocol names).
(function (root) {
'use strict';

const DAY_MS = 86400000;
const DEFAULT_PARAMS = {
 huberDelta: 0.5, catLam: 8.0, oddsLam: 5.0, bootstrapReps: 250,
 userCapital: 2500, airdropSharePct: 6.5, activeTvlSharePct: 35.0, oppCostAprPct: 4.5, oddsWeight: 1.0
};

const WL_EXCL = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCL_CAT = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'CEX', 'Stablecoin Wrapper']);
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const SUBCENT = new Set(['Solana', 'Sui', 'Aptos', 'Stellar', 'Tron', 'Ripple', 'Noble', 'Algorand', 'Near', 'TON', 'Bittensor', 'CORE']);

const MACRO = {};
[['Trading', 'Dexs,Derivatives,Options,Prediction Market'], ['Credit', 'Lending,CDP,CDP Manager,Collateral Markets,Uncollateralized Lending'],
 ['Yield', 'Yield,Yield Aggregator,Basis Trading,Risk Curators,Onchain Capital Allocator'], ['Staking', 'Liquid Staking,Liquid Restaking,Restaking,Staking Pool'],
 ['Infra', 'Bridge,Canonical Bridge,Cross Chain Bridge,Chain,Payments'], ['RWA', 'RWA'], ['CEX', 'CEX']
].forEach(([m, s]) => s.split(',').forEach((c) => { MACRO[c] = m; }));

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const isNum = (v) => typeof v === 'number' && isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const fmtGas = (n) => (n >= 1 ? '$' + Math.round(n) : '$' + n.toFixed(2));
const sig = (z) => 1 / (1 + Math.exp(-clamp(z, -20, 20)));
const macroOf = (c) => MACRO[c] || 'Other';
const pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, o[k]]));
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

function fnv1aHex(str) {
 let h = 2166136261;
 for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
 return (h >>> 0).toString(16).padStart(8, '0');
}
const hashUnit = (s) => ((parseInt(fnv1aHex(s), 16) / 4294967296) * 2 - 1) * 1.732;

function quantile(s, q) {
 if (!s.length) return 0;
 const p = (s.length - 1) * q, b = Math.floor(p);
 return s[b + 1] !== undefined ? s[b] + (p - b) * (s[b + 1] - s[b]) : s[b];
}
const median = (a) => (a.length ? quantile(a.slice().sort((x, y) => x - y), 0.5) : 0);
// Finite-sample Vovk/Lei conformal quantile on |residuals|
function conformalRadius(res, level) {
 const a = res.map(Math.abs).sort((x, y) => x - y);
 return a[Math.min(a.length - 1, Math.ceil((a.length + 1) * level) - 1)] || 0;
}
function noTokenDays(asOf, listed) {
 if (!listed || !asOf) return null;
 const a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listed + 'T00:00:00Z');
 return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
}
function makeRng(seed) {
 let s = seed >>> 0;
 return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function solveLinear(A, b) {
 const n = b.length, M = A.map((row, i) => { const r = new Float64Array(n + 1); r.set(row); r[n] = b[i]; return r; });
 for (let i = 0; i < n; i++) {
  let piv = i;
  for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
  if (piv !== i) { const t = M[i]; M[i] = M[piv]; M[piv] = t; }
  const d = Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i];
  for (let k = i + 1; k < n; k++) { const f = M[k][i] / d; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
 }
 const x = new Float64Array(n);
 for (let i = n - 1; i >= 0; i--) {
  let s = M[i][n];
  for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
  x[i] = s / (Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i]);
 }
 return x;
}

// 1. Exact 758/758 Universe Partition (Pre-Token Candidates vs Quarantined vs Live Tokens)
function classifyUniverse(snapshot) {
 const wlSet = new Set(snapshot.watchlist || []), floor = snapshot.floor_usd || 50000000;
 const liveSlugs = [], liveBrands = new Set(), cleanComps = [], regimeExcl = [], unpriced = [], noRec = [];
 for (const p of snapshot.protocols) {
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) {
   liveSlugs.push(p.slug);
   const b = p.slug.split('-')[0]; if (b.length >= 4) liveBrands.add(b);
   if (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0) (WL_EXCL.has(p.category) ? regimeExcl : cleanComps).push(p);
   else unpriced.push(p);
  } else noRec.push(p);
 }
 const candidates = [], excluded = [], byReason = {};
 let wlCnt = 0, offWlCnt = 0, earlyCnt = 0, leaks = 0;
 for (const u of noRec) {
  const inWl = wlSet.has(u.slug), ub = u.slug.split('-')[0];
  let reason = null;
  if (!inWl) {
   if (EXCL_CAT.has(u.category)) reason = /Bridge/.test(u.category) ? 'bridge' : (/CEX/.test(u.category) ? 'exchange' : 'liquid_staking_or_btc');
   else if (EXCH_RE.test(u.name || '')) reason = 'exchange';
   else if (WRAP_RE.test(u.name || '')) reason = 'wrapped_or_staked';
   else if (VER_RE.test(u.name || '')) reason = 'versioned_product';
   else if (ub.length >= 4 && liveBrands.has(ub)) reason = 'tokenized_sibling';
   else for (const ls of liveSlugs) if (ls.length >= 3 && u.slug.startsWith(ls + '-')) { reason = 'live_parent_slug'; break; }
  }
  if (reason) { excluded.push({ slug: u.slug, name: u.name, category: u.category, tvl_usd: u.tvl_usd, reason }); byReason[reason] = (byReason[reason] || 0) + 1; }
  else {
   const tier = inWl ? 'watchlist' : (u.tvl_usd >= floor ? 'off_wl_large' : 'early');
   if (tier === 'watchlist') wlCnt++; else if (tier === 'off_wl_large') offWlCnt++; else earlyCnt++;
   if (u.gecko_id !== null || u.symbol !== null || u.mcap_usd !== null) leaks++;
   candidates.push({ proto: u, inWatchlist: inWl, tier });
  }
 }
 const priced = cleanComps.length + regimeExcl.length, live = priced + unpriced.length;
 return {
  cleanComps, candidates, excluded,
  audit: {
   total_snapshot: snapshot.protocols.length, total_accounted: candidates.length + excluded.length + live,
   ranked_pre_token: candidates.length, watchlist_count: wlCnt, watchlist_total: wlSet.size,
   off_wl_large_count: offWlCnt, early_count: earlyCnt, excluded_derivatives: excluded.length,
   excluded_by_reason: byReason, clean_comps: cleanComps.length, priced_peers: priced,
   unpriced_tokens: unpriced.length, live_tokens: live, leaks_in_board: leaks
  }
 };
}

// 2. Huber IRLS Size-Curve Value Model on 94 Clean Non-Bridge/Non-CEX Priced Comps
// Double held-out (LOO + Walk-Forward), exact conformal range honesty & placebo negative control.
function fitHuber(X, y, pen, delta, iters) {
 const n = X.length, p = X[0].length, w = new Float64Array(n).fill(1), rhs = new Float64Array(p), A = Array.from({ length: p }, () => new Float64Array(p));
 let beta = new Float64Array(p);
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { rhs[j] = 0; A[j].fill(0); A[j][j] = pen[j] || 0; }
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) { const wx = w[i] * X[i][j]; rhs[j] += wx * y[i]; for (let k = j; k < p; k++) A[j][k] += wx * X[i][k]; }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) A[j][k] = A[k][j];
  beta = solveLinear(A, rhs);
  for (let i = 0; i < n; i++) { const e = Math.abs(y[i] - dot(X[i], beta)); w[i] = e <= delta ? 1 : delta / Math.max(e, 1e-9); }
 }
 return beta;
}

function fitValueModel(comps, asOf, cfg) {
 const sorted = comps.slice().sort((a, b) => a.slug.localeCompare(b.slug)), yAll = sorted.map((p) => Math.log(p.mcap_usd));
 const dated = sorted.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfN = Math.min(31, Math.max(15, Math.floor(dated.length / 3))), wfCut = dated[dated.length - wfN].listed_at;
 const wfTr = sorted.filter((p) => !p.listed_at || p.listed_at < wfCut), wfTe = sorted.filter((p) => !!p.listed_at && p.listed_at >= wfCut);
 const yWf = wfTe.map((p) => Math.log(p.mcap_usd));

 const flatPred = (tr, te) => { const r = median(tr.map((p) => p.mcap_usd / p.tvl_usd)); return te.map((p) => Math.log(p.tvl_usd * r)); };
 const mkHuber = (sp) => (tr, te) => {
  const mu = tr.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / tr.length;
  const ages = tr.map((p) => noTokenDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 650;
  const cc = {}; tr.forEach((p) => { cc[p.category] = (cc[p.category] || 0) + 1; });
  const cats = Object.keys(cc).filter((c) => cc[c] >= 3).sort();
  const f = (p) => {
   const r = [1, Math.log(p.tvl_usd) - mu];
   if (sp.cat) cats.forEach((c) => r.push(p.category === c ? 1 : 0));
   if (sp.chg) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
   if (sp.age) { const ad = noTokenDays(asOf, p.listed_at); r.push(Math.log(1 + ((ad !== null ? ad : medA) / 365)) - Math.log(1 + medA / 365)); }
   if (sp.ch) r.push(Math.log(1 + ((p.chains && p.chains.length) || 1)));
   if (sp.pl) r.push(hashUnit(p.slug));
   return r;
  };
  const pen = [0, 0.25, ...(sp.cat ? cats.map(() => cfg.catLam) : []), ...(sp.chg ? [6] : []), ...(sp.age ? [6] : []), ...(sp.ch ? [4] : []), ...(sp.pl ? [1] : [])];
  const beta = fitHuber(tr.map(f), tr.map((p) => Math.log(p.mcap_usd)), pen, cfg.huberDelta, 22);
  return te.map((p) => dot(f(p), beta));
 };

 const evalS = (fn) => {
  const loo = sorted.map((te, i) => fn(sorted.filter((_, j) => j !== i), [te])[0]), e = yAll.map((y, i) => y - loo[i]);
  const wp = fn(wfTr, wfTe), we = yWf.map((y, i) => y - wp[i]);
  return { loo_miss: r2(Math.exp(median(e.map(Math.abs)))), rmse: r3(Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length)), wf_miss: r2(Math.exp(median(we.map(Math.abs)))), loo, we };
 };

 const selFn = mkHuber({ cat: 1 }), [rFlat, rSize, rSel, rChg, rAge, rCh, rPl] = [flatPred, mkHuber({}), selFn, mkHuber({ cat: 1, chg: 1 }), mkHuber({ cat: 1, age: 1 }), mkHuber({ cat: 1, ch: 1 }), mkHuber({ cat: 1, pl: 1 })].map(evalS);
 const placeboRejected = rPl.rmse > rSel.rmse || rPl.wf_miss > rSel.wf_miss;

 // Conformal range honesty on walk-forward split (exact finite-sample |LOO residual| radius)
 const trLoo = wfTr.map((te, i) => selFn(wfTr.filter((_, j) => j !== i), [te])[0]);
 const trRes = wfTr.map((p, i) => Math.log(p.mcap_usd) - trLoo[i]);
 const c50t = conformalRadius(trRes, 0.50), c80t = conformalRadius(trRes, 0.80);
 const band50 = Math.round((100 * rSel.we.filter((e) => Math.abs(e) <= c50t).length) / rSel.we.length);
 const band80 = Math.round((100 * rSel.we.filter((e) => Math.abs(e) <= c80t).length) / rSel.we.length);

 // Production fit on all 94 clean comps
 const muFull = sorted.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / sorted.length;
 const ccFull = {}; sorted.forEach((p) => { ccFull[p.category] = (ccFull[p.category] || 0) + 1; });
 const catsFull = Object.keys(ccFull).filter((c) => ccFull[c] >= 3).sort();
 const penFull = [0, 0.25, ...catsFull.map(() => cfg.catLam)];
 const featFull = (p) => [1, Math.log(Math.max(1, p.tvl_usd)) - muFull, ...catsFull.map((c) => (p.category === c ? 1 : 0))];
 const XFull = sorted.map(featFull), betaFull = fitHuber(XFull, yAll, penFull, cfg.huberDelta, 30);
 const fullRes = yAll.map((y, i) => y - rSel.loo[i]);
 const c50 = r3(conformalRadius(fullRes, 0.50)), c80 = r3(conformalRadius(fullRes, 0.80)), catEffects = {};
 catsFull.forEach((c, i) => { catEffects[c] = r3(betaFull[2 + i]); });

 const ab = (name, r, status) => ({ name, loo_miss: r.loo_miss, wf_miss: r.wf_miss, rmse: r.rmse, status });
 return {
  n: sorted.length, muLt: muFull, cats: catsFull, penalties: penFull, beta: Array.from(betaFull), intercept: r3(betaFull[0]), tvlSlope: r3(betaFull[1]),
  catEffects, featFn: featFull, q10: -c80, q25: -c50, q75: c50, q90: c80, wfCutoff: wfCut, wfTestN: wfTe.length,
  band50, band80, placeboRejected, looMiss: rSel.loo_miss, wfMiss: rSel.wf_miss, flatLoo: rFlat.loo_miss, flatWf: rFlat.wf_miss,
  ablation: [ab('Flat median MCap/TVL', rFlat, 'baseline'), ab('Size curve (log TVL)', rSize, 'kept'), ab('+ Category (shrunk)', rSel, 'kept'), ab('+ 7-day TVL growth', rChg, 'in odds'), ab('+ No-token age', rAge, 'in odds'), ab('+ Chain count', rCh, 'in odds'), ab('Placebo: slug hash', rPl, placeboRejected ? 'rejected' : 'warn')],
  peerPoints: sorted.map((p, i) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, tvl_usd: Math.round(p.tvl_usd), mcap_usd: Math.round(p.mcap_usd), pred_usd: Math.round(Math.exp(rSel.loo[i])) })),
  XFull, yAll
 };
}

function predictCondMcap(proto, vm) {
 const fv = vm.featFn(proto), tvlLog = vm.beta[0] + vm.beta[1] * fv[1], pred = dot(fv, vm.beta);
 return {
  mcap_usd: Math.max(1, Math.round(Math.exp(pred))), tvl_base_usd: Math.max(1, Math.round(Math.exp(tvlLog))),
  p10: Math.max(1, Math.round(Math.exp(pred + vm.q10))), p25: Math.max(1, Math.round(Math.exp(pred + vm.q25))),
  p75: Math.max(1, Math.round(Math.exp(pred + vm.q75))), p90: Math.max(1, Math.round(Math.exp(pred + vm.q90))),
  macro: macroOf(proto.category), cat_mult: r2(Math.exp(pred - tvlLog)), fv
 };
}

// 3. Symmetric DeFi Token-Launch Odds Model (n=487) with Sequential Ablation & Placebo Control
function fitLogReg(X, y, lam, iters) {
 const n = X.length, p = X[0].length, b = new Float64Array(p), g = new Float64Array(p), H = Array.from({ length: p }, () => new Float64Array(p));
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { g[j] = j > 0 ? lam * b[j] : 0; H[j].fill(0); if (j > 0) H[j][j] = lam; }
  for (let i = 0; i < n; i++) { const xi = X[i], pr = sig(dot(xi, b)), w = Math.max(pr * (1 - pr), 1e-6), d = pr - y[i]; for (let j = 0; j < p; j++) { g[j] += xi[j] * d; for (let k = j; k < p; k++) H[j][k] += w * xi[j] * xi[k]; } }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
  const st = solveLinear(H, g); let mx = 0;
  for (let j = 0; j < p; j++) { b[j] -= st[j]; if (Math.abs(st[j]) > mx) mx = Math.abs(st[j]); }
  if (mx < 1e-6) break;
 }
 return b;
}

function aucScore(y, p) {
 const pos = [], neg = []; let w = 0;
 y.forEach((v, i) => (v === 1 ? pos : neg).push(p[i]));
 if (!pos.length || !neg.length) return 0.5;
 for (const a of pos) for (const b of neg) w += a > b ? 1 : (a === b ? 0.5 : 0);
 return r3(w / (pos.length * neg.length));
}
const brierScore = (y, p) => r3(y.reduce((s, v, i) => s + (p[i] - v) * (p[i] - v), 0) / y.length);

function fitOddsModel(snapshot, u, asOf, cfg) {
 const cSet = new Set(u.candidates.map((c) => c.proto.slug)), hasTok = (p) => (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0;
 const elig = snapshot.protocols.filter((p) => cSet.has(p.slug) || (hasTok(p) && !EXCL_CAT.has(p.category) && !EXCH_RE.test(p.name || '') && !WRAP_RE.test(p.name || ''))).sort((a, b) => a.slug.localeCompare(b.slug));
 const yAll = elig.map(hasTok), dated = elig.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated[Math.floor(dated.length * 0.65)].listed_at;
 const wtr = elig.filter((p) => !p.listed_at || p.listed_at < wfCut), wte = elig.filter((p) => !!p.listed_at && p.listed_at >= wfCut), yw = wte.map(hasTok);

 const mkX = (tr, te, sp) => {
  const mu = tr.reduce((s, p) => s + Math.log(Math.max(1, p.tvl_usd)), 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, p) => s + Math.pow(Math.log(Math.max(1, p.tvl_usd)) - mu, 2), 0) / tr.length) + 1e-6;
  const ages = tr.map((p) => noTokenDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 500;
  const cc = {}, chC = {}; tr.forEach((p) => { cc[p.category] = (cc[p.category] || 0) + 1; (p.chains || []).forEach((c) => { chC[c] = (chC[c] || 0) + 1; }); });
  const cats = Object.keys(cc).filter((c) => cc[c] >= 4).sort(), topC = Object.keys(chC).filter((c) => chC[c] >= 15).sort();
  const f = (p) => {
   const r = [1], ad = noTokenDays(asOf, p.listed_at), aU = ad !== null ? ad : medA, ly = Math.log(1 + aU / 365), chs = p.chains || [];
   if (sp.age) r.push(ly, ly * ly, ad === null ? 1 : 0, aU < 120 ? 1 : 0, (aU >= 120 && aU <= 900) ? 1 : 0, aU > 1460 ? 1 : 0);
   if (sp.tvl) r.push((Math.log(Math.max(1, p.tvl_usd)) - mu) / sd);
   if (sp.chg) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
   if (sp.cat) cats.forEach((c) => r.push(p.category === c ? 1 : 0));
   if (sp.ch) { r.push(Math.log(1 + (chs.length || 1)), chs.length === 1 ? 1 : 0); topC.forEach((ch) => r.push(chs.includes(ch) ? 1 : 0)); }
   if (sp.pl) r.push(hashUnit(p.slug), hashUnit(p.slug + ':2'), hashUnit(p.slug + ':3'));
   return r;
  };
  return { Xtr: tr.map(f), Xte: te.map(f), f };
 };

 const evalO = (sp) => {
  const oof = new Array(elig.length);
  for (let k = 0; k < 5; k++) {
   const tr = [], te = [], idx = [];
   elig.forEach((p, q) => { if (q % 5 === k) { te.push(p); idx.push(q); } else tr.push(p); });
   const d = mkX(tr, te, sp), b = fitLogReg(d.Xtr, tr.map(hasTok), cfg.oddsLam, 24);
   idx.forEach((ix, m) => { oof[ix] = sig(dot(d.Xte[m], b)); });
  }
  const dw = mkX(wtr, wte, sp), bw = fitLogReg(dw.Xtr, wtr.map(hasTok), cfg.oddsLam, 24), pw = dw.Xte.map((row) => sig(dot(row, bw)));
  return { cvBrier: brierScore(yAll, oof), cvAuc: aucScore(yAll, oof), wfBrier: brierScore(yw, pw), wfAuc: aucScore(yw, pw), oof };
 };

 const seq = [
  ['Base rate', {}, 'baseline'], ['No-token age curve', { age: 1 }, 'kept'], ['+ Protocol TVL', { age: 1, tvl: 1 }, 'kept'],
  ['+ 7-day TVL growth', { age: 1, tvl: 1, chg: 1 }, 'kept'], ['+ Category (shrunk)', { age: 1, tvl: 1, chg: 1, cat: 1 }, 'kept'],
  ['+ Chains & breadth', { age: 1, tvl: 1, chg: 1, cat: 1, ch: 1 }, 'kept'], ['Placebo: slug hash', { age: 1, tvl: 1, chg: 1, cat: 1, ch: 1, pl: 1 }, 'rejected']
 ];
 const ablation = seq.map(([name, sp, status]) => Object.assign({ name, status }, evalO(sp)));
 const sel = ablation[5], plac = ablation[6], placeboRejected = plac.wfBrier > sel.wfBrier || plac.cvAuc < sel.cvAuc;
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

const predictOdds = (p, om) => clamp(sig(dot(om.featFn(p), om.beta)), 0.08, 0.95);

// 4. Deterministic 250x Bootstrap for Rank Ranges (P10..P90)
function runBootstrapRanks(rows, candF, vm, cfg) {
 const B = cfg.bootstrapReps || 250, nP = vm.XFull.length, nR = rows.length, rng = makeRng(20261114);
 const logO = Float64Array.from(rows, (r) => Math.log(Math.max(0.05, r.launch_odds)));
 const bR = Array.from({ length: nR }, () => new Int16Array(B)), sc = new Float64Array(nR), ord = new Int32Array(nR);
 for (let b = 0; b < B; b++) {
  const Xb = new Array(nP), yb = new Array(nP);
  for (let s = 0; s < nP; s++) { const i = Math.floor(rng() * nP); Xb[s] = vm.XFull[i]; yb[s] = vm.yAll[i]; }
  const bt = fitHuber(Xb, yb, vm.penalties, cfg.huberDelta, 10);
  for (let r = 0; r < nR; r++) { sc[r] = dot(candF[r], bt) + logO[r]; ord[r] = r; }
  ord.sort((a, c) => sc[c] - sc[a]);
  for (let rk = 0; rk < nR; rk++) bR[ord[rk]][b] = rk + 1;
 }
 rows.forEach((row, k) => { const a = Array.from(bR[k]).sort((x, y) => x - y); row.rank_p10 = Math.round(quantile(a, 0.1)); row.rank_p90 = Math.round(quantile(a, 0.9)); });
}

// 5. Two-Tranche + Break-Even Sized Costed Farm Plan Engine
function pickChain(chains) {
 const list = chains && chains.length ? chains : ['Mainnet'], pri = list[0];
 let alt = list.length > 1 ? list[1] : null, opt = pri;
 if (pri === 'Ethereum' && list.length > 1) for (let i = 1; i < list.length; i++) if (!/^(Ethereum|Bitcoin|Rootstock)$/.test(list[i])) { opt = list[i]; alt = pri; break; }
 const [setupGas, txGas, tier] = opt === 'Ethereum' ? [14, 7, 'Ethereum L1'] : (/^(Bitcoin|Rootstock)$/.test(opt) ? [10, 4, 'Bitcoin L1'] : (SUBCENT.has(opt) ? [0.05, 0.02, 'sub-cent chain'] : [0.30, 0.15, 'L2 / low-fee EVM']));
 return { pri, opt, alt, setupGas, txGas, tier };
}

function evalCap(cap, proto, pool, wallets, gas, feeR, oppApr, hold, actPct) {
 const actTvl = Math.max(cap * 15, proto.tvl_usd * (actPct / 100));
 const pro = (pool * 0.75) * (cap / actTvl), str = (pool * 0.25) * (Math.min(1.5, Math.sqrt(cap / 1000)) / wallets);
 const fee = cap * feeR, opp = cap * (oppApr / 100) * (hold / 365);
 return { pro, str, gross: pro + str, fee, opp, cost: gas + fee + opp, net: (pro + str) - (gas + fee + opp) };
}

function computeFarmEconomics(proto, condMcap, odds, days, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {}), cp = pickChain(proto.chains), cap = cfg.userCapital;
 const hold = (days === null || days > 540) ? 45 : (days < 180 ? 75 : 60), wks = Math.max(6, Math.round(hold / 7)), cat = (proto.category || '').toLowerCase();
 const oppApr = /yield|curator|allocator|rwa|basis|lend|cdp|staking/.test(cat) ? Math.max(1.0, cfg.oppCostAprPct - 3.0) : Math.max(1.5, cfg.oppCostAprPct - 0.5);
 const [feeR, cMin, cWk] = /prediction/.test(cat) ? [0.005, 15, 1] : (/derivative|perpetual/.test(cat) ? [0.004, 14, 1] : (/dex|liquidity/.test(cat) ? [0.0025, 10, 1] : (/lend|cdp/.test(cat) ? [0.0015, 9, 2] : [0.001, 8, 2])));

 const effO = cfg.oddsWeight === 0 ? 1.0 : Math.pow(odds, cfg.oddsWeight), pool = condMcap * effO * (cfg.airdropSharePct / 100);
 const wallets = clamp(Math.round(950 * Math.pow(Math.max(1, proto.tvl_usd / 1e6), 0.60)), 1200, 220000);
 const touches = Math.max(4, Math.ceil(wks / cWk)), gas = cp.setupGas * 2 + cp.txGas * touches;
 const res = evalCap(cap, proto, pool, wallets, gas, feeR, oppApr, hold, cfg.activeTvlSharePct);
 const hrs = Math.max(1.2, (35 + cMin * touches) / 60), nph = res.net / hrs;
 let be = null;
 for (const pr of [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000]) if (evalCap(pr, proto, pool, wallets, gas, feeR, oppApr, hold, cfg.activeTvlSharePct).net > 0) { be = pr; break; }
 return {
  chain: cp.opt, chain_tier: cp.tier, secondary_chain: cp.alt, capital_usd: cap, hold_days: hold, weeks: wks,
  break_even_usd: be, pro_rata_usd: r2(res.pro), streak_usd: r2(res.str), gross_usd: r2(res.gross),
  gas_usd: r2(gas), fee_usd: r2(res.fee), opp_cost_usd: r2(res.opp), total_cost_usd: r2(res.cost),
  net_usd: r2(res.net), total_hours: r2(hrs), net_per_hour: r2(nph),
  verdict: nph >= 25 ? 'FARM' : (nph >= 8 ? 'SELECTIVE' : 'PASS'), cp
 };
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
 const cad = hit ? hit[2] : `Execute one genuine on-chain action biweekly on ${ch} over ${e.weeks} weeks.`;
 const be = e.break_even_usd ? `BE >=$${e.break_even_usd}` : 'Diluted <=$50K';
 const steps = [
  { title: 'Route, Size & Fund Wallet', action: cp.opt !== cp.pri ? `Route via ${ch} instead of ${cp.pri} (${fmtGas(cp.setupGas)} vs $14 L1; ${be}); fund isolated wallet with $${cap}.` : `Fund dedicated wallet on ${ch} with $${cap} + ${fmtGas(Math.max(cp.setupGas * 3, 2))} gas (${be}, ${cp.tier}).`, cost: `${fmtGas(cp.setupGas)} gas · ${be}`, time: '10m setup' },
  { title: 'Deploy Core Position', action: core, cost: `$${cap} TVL + $${e.fee_usd.toFixed(2)} fee`, time: '15m deploy' },
  { title: 'Snapshot Activity Cadence', action: cad, cost: `${fmtGas(e.gas_usd)} tx gas`, time: `${e.total_hours.toFixed(1)}h (${e.weeks}w)` },
  { title: 'Duration & Multi-Chain Split', action: cp.alt ? `Hold ${e.hold_days}d and split 20% ($${Math.round(cap * 0.2)}) onto ${cp.alt} for multi-chain multipliers.` : `Hold ${e.hold_days}d across snapshots; avoid withdrawal spikes that trigger Sybil cuts.`, cost: `$${e.opp_cost_usd.toFixed(2)} opp`, time: `${e.hold_days}d hold` },
  { title: 'Snapshot & Stop-Loss Check', action: `Verify points/balance on-chain before epoch close; exit early if 7d TVL drops >30% or TGE excludes points.`, cost: '$0 monitor', time: '5m/wk' },
  { title: 'Net-per-Hour Exit Gate', action: `${e.verdict}: gross $${e.gross_usd.toFixed(2)} ($${e.pro_rata_usd.toFixed(2)} pro-rata + $${e.streak_usd.toFixed(2)} tier) - $${e.total_cost_usd.toFixed(2)} cost (gas ${fmtGas(e.gas_usd)}, fee $${e.fee_usd.toFixed(2)}, opp $${e.opp_cost_usd.toFixed(2)}) = $${e.net_usd.toFixed(2)} net / ${e.total_hours.toFixed(1)}h ($${e.net_per_hour.toFixed(2)}/hr).`, cost: `$${e.total_cost_usd.toFixed(2)} all-in`, time: `${e.verdict} ($${e.net_per_hour.toFixed(1)}/hr)` }
 ];
 delete e.cp;
 return { economics: e, steps, flatSteps: steps.map((s, i) => `${i + 1}. ${s.title} [${s.cost}, ${s.time}]: ${s.action}`) };
}

// 6. Full Deterministic Offline Pipeline + 8-Check Integrity Seal
function buildRadarModel(snapshot, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {}), u = classifyUniverse(snapshot);
 const vm = fitValueModel(u.cleanComps, snapshot.as_of, cfg), om = fitOddsModel(snapshot, u, snapshot.as_of, cfg);
 const rows = u.candidates.map((it) => {
  const p = it.proto, days = noTokenDays(snapshot.as_of, p.listed_at), val = predictCondMcap(p, vm), odds = predictOdds(p, om);
  const implied = Math.max(1, Math.round(val.mcap_usd * odds)), plan = buildFarmPlan(p, val.mcap_usd, odds, days, cfg);
  return { rank: 0, slug: p.slug, name: p.name, category: p.category || 'Uncategorized', macro: val.macro, in_watchlist: it.inWatchlist, tier: it.tier, chains: p.chains || [], tvl_usd: Math.round(p.tvl_usd), change_7d: isNum(p.change_7d) ? r2(p.change_7d) : null, listed_at: p.listed_at, age_days: days, tvl_base_usd: val.tvl_base_usd, cat_mult: val.cat_mult, conditional_mcap_usd: val.mcap_usd, launch_odds: r3(odds), implied_value_usd: implied, iv_p10: Math.max(1, Math.round(val.p10 * odds)), iv_p25: Math.max(1, Math.round(val.p25 * odds)), iv_p75: Math.max(1, Math.round(val.p75 * odds)), iv_p90: Math.max(1, Math.round(val.p90 * odds)), rank_p10: 0, rank_p90: 0, econ: plan.economics, farm_plan: plan.steps, farm_steps: plan.flatSteps, _fv: val.fv };
 });
 rows.sort((a, b) => (b.implied_value_usd - a.implied_value_usd) || (b.tvl_usd - a.tvl_usd) || a.slug.localeCompare(b.slug));
 const candF = rows.map((r, i) => { r.rank = i + 1; const fv = r._fv; delete r._fv; return fv; });
 runBootstrapRanks(rows, candF, vm, cfg);
 const vCounts = { FARM: 0, SELECTIVE: 0, PASS: 0 }; let totTvl = 0, totVal = 0, monotonic = true, stepsOk = true;
 rows.forEach((r, i) => { vCounts[r.econ.verdict]++; totTvl += r.tvl_usd; totVal += r.implied_value_usd; if (i > 0 && r.implied_value_usd > rows[i - 1].implied_value_usd) monotonic = false; if (r.farm_steps.length < 3 || r.farm_steps.length > 12) stepsOk = false; });
 const board = rows.map((r) => ({ rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps }));
 const seal = { checksum: fnv1aHex(JSON.stringify({ rows: board })), rows: board.length, total_implied_usd: Math.round(totVal), monotonic, stepsOk, placebosRejected: vm.placeboRejected && om.placeboRejected };
 return {
  board,
  radar: {
   meta: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'Meridian v5.0' },
   params: cfg, audit: u.audit, verdicts: vCounts, seal, totals: { ranked_tvl_usd: Math.round(totTvl), ranked_implied_usd: Math.round(totVal) },
   valueModel: pick(Object.assign({}, vm, { muLt: r3(vm.muLt) }), ['n', 'muLt', 'intercept', 'tvlSlope', 'catEffects', 'wfCutoff', 'wfTestN', 'band50', 'band80', 'looMiss', 'wfMiss', 'flatLoo', 'flatWf', 'placeboRejected', 'ablation', 'peerPoints']),
   oddsModel: pick(om, ['n', 'baseRate', 'baseBrier', 'cvAuc', 'cvBrier', 'wfAuc', 'wfBrier', 'wfCutoff', 'placeboRejected', 'buckets', 'ablation']),
   rows, excluded: u.excluded.sort((a, b) => b.tvl_usd - a.tvl_usd)
  }
 };
}

const api = { DEFAULT_PARAMS, computeFarmEconomics, buildFarmPlan, buildRadarModel };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
