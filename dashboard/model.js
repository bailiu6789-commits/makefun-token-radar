// Meridian Token Launch Radar v3 — Empirically Validated Size-Curve Valuation,
// Peer-Calibrated Launch Odds, 500x Bootstrap CIs & Two-Tranche Costed Farm Engine.
// Shared by Node main.ts and the offline browser dashboard (zero hardcoded protocol names).
(function (root) {
'use strict';

const DAY_MS = 86400000;
const DEFAULT_PARAMS = {
 huberDelta: 0.5, macroLam: 6.0, auxLam: 18.0, oddsLam: 4.0, bootstrapReps: 500,
 userCapital: 1500, airdropSharePct: 6.0, activeTvlSharePct: 35.0, oppCostAprPct: 5.0, oddsWeight: 1.0
};

const MACRO_MAP = {
 'Dexs': 'Trading', 'Derivatives': 'Trading', 'Options': 'Trading', 'Prediction Market': 'Trading',
 'Lending': 'Credit', 'CDP': 'Credit', 'CDP Manager': 'Credit', 'Collateral Markets': 'Credit', 'Uncollateralized Lending': 'Credit',
 'Yield': 'Yield', 'Yield Aggregator': 'Yield', 'Basis Trading': 'Yield', 'Risk Curators': 'Yield', 'Onchain Capital Allocator': 'Yield',
 'Liquid Staking': 'Staking', 'Liquid Restaking': 'Staking', 'Restaking': 'Staking', 'Staking Pool': 'Staking',
 'Bridge': 'Infra', 'Canonical Bridge': 'Infra', 'Cross Chain Bridge': 'Infra', 'Chain': 'Infra', 'Payments': 'Infra',
 'RWA': 'RWA', 'CEX': 'CEX'
};
const MACRO_LIST = ['CEX', 'Credit', 'Infra', 'RWA', 'Staking', 'Trading', 'Yield'];
const EXCLUDED_CATS = {
 'Bridge': 1, 'Canonical Bridge': 1, 'Cross Chain Bridge': 1, 'Liquid Staking': 1, 'Liquid Restaking': 1,
 'Restaked BTC': 1, 'Anchor BTC': 1, 'Decentralized BTC': 1, 'CEX': 1, 'Stablecoin Wrapper': 1
};
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const L1_ETH = { 'Ethereum': 1 }, L1_BTC = { 'Bitcoin': 1, 'Rootstock': 1 };
const SUBCENT = { 'Solana': 1, 'Sui': 1, 'Aptos': 1, 'Stellar': 1, 'Tron': 1, 'Ripple': 1, 'Noble': 1, 'Algorand': 1, 'Near': 1, 'TON': 1, 'Bittensor': 1, 'CORE': 1 };

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const isNum = (v) => typeof v === 'number' && isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const fmtGas = (n) => (n >= 1 ? '$' + Math.round(n) : '$' + n.toFixed(2));
const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -20, 20)));
const macroOf = (cat) => MACRO_MAP[cat] || 'Other';
function dotVec(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

function quantile(s, q) {
 if (!s.length) return 0;
 const p = (s.length - 1) * q, b = Math.floor(p);
 return s[b + 1] !== undefined ? s[b] + (p - b) * (s[b + 1] - s[b]) : s[b];
}
const median = (arr) => (arr.length ? quantile(arr.slice().sort((a, b) => a - b), 0.5) : 0);
function computeNoTokenDays(asOf, listedAt) {
 if (!listedAt || !asOf) return null;
 const a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listedAt + 'T00:00:00Z');
 return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
}

function makeRng(seed) {
 let s = seed >>> 0;
 return () => {
  s = (s + 0x6D2B79F5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 };
}

function solveLinear(A, b) {
 const n = b.length, M = A.map((row, i) => { const r = new Float64Array(n + 1); r.set(row); r[n] = b[i]; return r; });
 for (let i = 0; i < n; i++) {
  let piv = i;
  for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
  if (piv !== i) { const tmp = M[i]; M[i] = M[piv]; M[piv] = tmp; }
  const diag = Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i];
  for (let k = i + 1; k < n; k++) { const f = M[k][i] / diag; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
 }
 const x = new Float64Array(n);
 for (let i = n - 1; i >= 0; i--) {
  let sum = M[i][n];
  for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
  x[i] = sum / (Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i]);
 }
 return x;
}

// 1. Separate protocols whose token already trades from those whose DefiLlama record carries no token
function classifyUniverse(snapshot) {
 const wlSet = {}, wl = snapshot.watchlist || [], liveSlugs = [], liveBrands = {};
 for (const w of wl) wlSet[w] = 1;
 const pricedPeers = [], unpricedTokens = [], noRecord = [];
 for (const p of snapshot.protocols) {
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) {
   liveSlugs.push(p.slug);
   const brand = p.slug.split('-')[0];
   if (brand.length >= 4) liveBrands[brand] = 1;
   (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0 ? pricedPeers : unpricedTokens).push(p);
  } else noRecord.push(p);
 }
 const candidates = [], excluded = [], byReason = {};
 for (const u of noRecord) {
  const inWl = !!wlSet[u.slug], uBrand = u.slug.split('-')[0];
  let reason = null;
  if (!inWl) {
   if (u.category && EXCLUDED_CATS[u.category]) reason = 'derivative_category';
   else if (EXCH_RE.test(u.name || '')) reason = 'exchange_product';
   else if (WRAP_RE.test(u.name || '')) reason = 'wrapped_or_staked';
   else if (VER_RE.test(u.name || '')) reason = 'versioned_product';
   else if (uBrand.length >= 4 && liveBrands[uBrand]) reason = 'tokenized_sibling';
   else for (const ls of liveSlugs) if (ls.length >= 3 && u.slug.startsWith(ls + '-')) { reason = 'live_parent_slug'; break; }
  }
  if (reason) {
   excluded.push({ slug: u.slug, name: u.name, category: u.category, tvl_usd: u.tvl_usd, reason });
   byReason[reason] = (byReason[reason] || 0) + 1;
  } else candidates.push({ proto: u, inWatchlist: inWl });
 }
 let wlFound = 0, leaks = 0;
 for (const c of candidates) {
  if (c.inWatchlist) wlFound++;
  if (c.proto.gecko_id !== null || c.proto.symbol !== null || c.proto.mcap_usd !== null) leaks++;
 }
 const liveCount = pricedPeers.length + unpricedTokens.length;
 return {
  watchlistSet: wlSet, pricedPeers, unpricedTokens, candidates, excluded,
  audit: {
   total_snapshot: snapshot.protocols.length, total_accounted: candidates.length + excluded.length + liveCount,
   ranked_pre_token: candidates.length, watchlist_count: wlFound, watchlist_total: wl.length,
   early_count: candidates.length - wlFound, excluded_derivatives: excluded.length, excluded_by_reason: byReason,
   priced_peers: pricedPeers.length, unpriced_tokens: unpricedTokens.length, live_tokens: liveCount, leaks_in_board: leaks
  }
 };
}

// 2. Huber IRLS + Differential-Ridge Implied Value Model:
// Uses protocol TVL, seven-day TVL growth (change_7d), days run with no token recorded (as_of - listed_at) & sector.
function buildValueRow(p, muLt, medAge, asOf, spec) {
 const r = [1, Math.log(Math.max(1, p.tvl_usd)) - muLt];
 if (spec.macro) { const mc = macroOf(p.category); for (const m of MACRO_LIST) r.push(mc === m ? 1 : 0); }
 if (spec.age) {
  const ad = computeNoTokenDays(asOf, p.listed_at);
  r.push(Math.log(1 + ((ad !== null ? ad : medAge) / 365)) - Math.log(1 + medAge / 365));
 }
 if (spec.growth) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
 if (spec.chains) r.push(Math.log(1 + ((p.chains && p.chains.length) || 1)));
 return r;
}

function fitHuberDifferentialRidge(X, y, penalties, delta, iters) {
 const n = X.length, p = X[0].length, w = new Float64Array(n).fill(1), rhs = new Float64Array(p);
 const A = Array.from({ length: p }, () => new Float64Array(p));
 let beta = new Float64Array(p);
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { rhs[j] = 0; A[j].fill(0); A[j][j] = penalties[j] || 0; }
  for (let i = 0; i < n; i++) {
   const wi = w[i], xi = X[i], yi = y[i];
   for (let j = 0; j < p; j++) { const wxi = wi * xi[j]; rhs[j] += wxi * yi; for (let k = j; k < p; k++) A[j][k] += wxi * xi[k]; }
  }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) A[j][k] = A[k][j];
  beta = solveLinear(A, rhs);
  for (let i = 0; i < n; i++) { const err = Math.abs(y[i] - dotVec(X[i], beta)); w[i] = err <= delta ? 1 : (delta / Math.max(err, 1e-9)); }
 }
 return beta;
}

function evalLogPreds(yTrue, yPred) {
 const n = yTrue.length, absErr = new Array(n); let sq = 0;
 for (let i = 0; i < n; i++) { const e = yPred[i] - yTrue[i]; absErr[i] = Math.abs(e); sq += e * e; }
 const ranksOf = (arr) => {
  const idx = arr.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]), rk = new Float64Array(arr.length);
  idx.forEach((x, k) => { rk[x[1]] = k; });
  return rk;
 };
 const rt = ranksOf(yTrue), rp = ranksOf(yPred), mt = (n - 1) / 2; let num = 0, dt = 0, dp = 0;
 for (let j = 0; j < n; j++) { const a = rt[j] - mt, b = rp[j] - mt; num += a * b; dt += a * a; dp += b * b; }
 return { mult_miss: r3(Math.exp(median(absErr))), rmse_log: r3(Math.sqrt(sq / n)), spearman: r3(num / (Math.sqrt(dt * dp) + 1e-12)) };
}

function starterPredict(train, test) {
 const allR = [], byCat = {}, cMed = {};
 for (const p of train) { const ratio = p.mcap_usd / p.tvl_usd; allR.push(ratio); (byCat[p.category] = byCat[p.category] || []).push(ratio); }
 const gMed = median(allR);
 for (const c in byCat) cMed[c] = median(byCat[c]);
 return test.map((p) => Math.log(p.tvl_usd * (cMed[p.category] || gMed)));
}

function fitImpliedValueModel(pricedPeers, asOf, cfg) {
 const sorted = pricedPeers.slice().sort((a, b) => a.slug.localeCompare(b.slug)), yAll = sorted.map((p) => Math.log(p.mcap_usd));
 const ages = sorted.map((p) => computeNoTokenDays(asOf, p.listed_at)).filter((v) => v !== null), medAge = ages.length ? median(ages) : 700;
 const dated = sorted.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated.length > 40 ? dated[dated.length - 38].listed_at : '2024-08-22';
 const wfTr = sorted.filter((p) => !p.listed_at || p.listed_at < wfCut), wfTe = sorted.filter((p) => !!p.listed_at && p.listed_at >= wfCut);
 const yWfTe = wfTe.map((p) => Math.log(p.mcap_usd));

 const penaltiesFor = (spec, auxPen) => {
  const pen = [0, 0.25];
  if (spec.macro) MACRO_LIST.forEach(() => pen.push(cfg.macroLam));
  if (spec.age) pen.push(auxPen);
  if (spec.growth) pen.push(auxPen);
  if (spec.chains) pen.push(cfg.macroLam);
  return pen;
 };
 const runSpec = (predFn) => {
  const oof = new Array(sorted.length);
  for (let f = 0; f < 5; f++) {
   const tr = [], te = [], idx = [];
   sorted.forEach((p, i) => { if (i % 5 === f) { te.push(p); idx.push(i); } else tr.push(p); });
   predFn(tr, te).forEach((v, i) => { oof[idx[i]] = v; });
  }
  return { cv: evalLogPreds(yAll, oof), wf: evalLogPreds(yWfTe, predFn(wfTr, wfTe)), oof };
 };
 const makeHuberFn = (spec, auxPen) => {
  const pen = penaltiesFor(spec, auxPen);
  return (tr, te) => {
   const mu = tr.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / tr.length;
   const beta = fitHuberDifferentialRidge(tr.map((p) => buildValueRow(p, mu, medAge, asOf, spec)), tr.map((p) => Math.log(p.mcap_usd)), pen, cfg.huberDelta, 28);
   return te.map((p) => dotVec(buildValueRow(p, mu, medAge, asOf, spec), beta));
  };
 };

 const selSpec = { macro: true, age: true, growth: true };
 const baseRes = runSpec(starterPredict), sizeRes = runSpec(makeHuberFn({}, cfg.auxLam));
 const macroRes = runSpec(makeHuberFn({ macro: true }, cfg.auxLam)), selRes = runSpec(makeHuberFn(selSpec, cfg.auxLam));
 const unshrunkRes = runSpec(makeHuberFn({ macro: true, age: true, growth: true, chains: true }, 1.0));

 const muFull = sorted.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / sorted.length, penFull = penaltiesFor(selSpec, cfg.auxLam);
 const XFull = sorted.map((p) => buildValueRow(p, muFull, medAge, asOf, selSpec));
 const betaFull = fitHuberDifferentialRidge(XFull, yAll, penFull, cfg.huberDelta, 32);
 const oofErrs = sorted.map((_, e) => yAll[e] - selRes.oof[e]).sort((a, b) => a - b), sectorEffects = {};
 MACRO_LIST.forEach((m, i) => { sectorEffects[m] = r3(betaFull[2 + i]); });
 const abRow = (name, res, status) => ({ name, cv_miss: res.cv.mult_miss, wf_miss: res.wf.mult_miss, cv_rho: res.cv.spearman, status });

 return {
  muLt: muFull, medAge, asOf, spec: selSpec, penalties: penFull, beta: Array.from(betaFull),
  intercept: r3(betaFull[0]), tvlSlope: r3(betaFull[1]),
  ageCoef: r3(betaFull[2 + MACRO_LIST.length]), growthCoef: r3(betaFull[3 + MACRO_LIST.length]),
  sectorEffects, residQ25: r3(quantile(oofErrs, 0.25)), residQ75: r3(quantile(oofErrs, 0.75)),
  wfCutoff: wfCut, wfTestN: wfTe.length, cv: selRes.cv, wf: selRes.wf, starterCv: baseRes.cv, starterWf: baseRes.wf,
  ablation: [
   abRow('Starter (Category Median MCap/TVL x TVL)', baseRes, 'baseline'),
   abRow('Huber Size-Curve (log TVL)', sizeRes, 'kept_core'),
   abRow('+ Macro-Sector Ridge', macroRes, 'kept_core'),
   abRow('+ Shrunk 7d Growth & No-Token Run (Selected)', selRes, 'selected'),
   abRow('Unshrunk Chains + Age + 7d Growth (lam=1)', unshrunkRes, 'rejected')
  ],
  peerPoints: sorted.map((p, idx) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, macro: macroOf(p.category), tvl_usd: Math.round(p.tvl_usd), mcap_usd: Math.round(p.mcap_usd), pred_usd: Math.round(Math.exp(selRes.oof[idx])) })),
  XFull, yAll
 };
}

function predictConditionalFdv(proto, vm) {
 const row = buildValueRow(proto, vm.muLt, vm.medAge, vm.asOf, vm.spec);
 const tvlLog = vm.beta[0] + vm.beta[1] * row[1], mc = macroOf(proto.category), mIdx = MACRO_LIST.indexOf(mc);
 const secLog = mIdx >= 0 ? vm.beta[2 + mIdx] : 0, aIdx = 2 + MACRO_LIST.length;
 const dynLog = vm.beta[aIdx] * row[aIdx] + vm.beta[aIdx + 1] * row[aIdx + 1], pred = tvlLog + secLog + dynLog;
 return {
  fdv_usd: Math.max(1, Math.round(Math.exp(pred))), tvl_base_usd: Math.max(1, Math.round(Math.exp(tvlLog))),
  low_usd: Math.max(1, Math.round(Math.exp(pred + vm.residQ25))), high_usd: Math.max(1, Math.round(Math.exp(pred + vm.residQ75))),
  macro: mc, sector_mult: r3(Math.exp(secLog)), dyn_mult: r3(Math.exp(dynLog)), feature_row: row
 };
}

// 3. Peer-Calibrated L2 Logistic Regression for Token-Launch Readiness Odds
function fitLogReg(X, y, lam, iters) {
 const n = X.length, p = X[0].length, beta = new Float64Array(p), g = new Float64Array(p);
 const H = Array.from({ length: p }, () => new Float64Array(p));
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { g[j] = j > 0 ? lam * beta[j] : 0; H[j].fill(0); if (j > 0) H[j][j] = lam; }
  for (let i = 0; i < n; i++) {
   const xi = X[i], pr = sigmoid(dotVec(xi, beta)), w = Math.max(pr * (1 - pr), 1e-6), d = pr - y[i];
   for (let j = 0; j < p; j++) { g[j] += xi[j] * d; for (let k = j; k < p; k++) H[j][k] += w * xi[j] * xi[k]; }
  }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
  const step = solveLinear(H, g); let maxStep = 0;
  for (let j = 0; j < p; j++) { beta[j] -= step[j]; if (Math.abs(step[j]) > maxStep) maxStep = Math.abs(step[j]); }
  if (maxStep < 1e-6) break;
 }
 return beta;
}

function aucScore(y, p) {
 const pos = [], neg = []; let wins = 0;
 y.forEach((v, i) => (v === 1 ? pos : neg).push(p[i]));
 if (!pos.length || !neg.length) return 0.5;
 for (const a of pos) for (const b of neg) wins += a > b ? 1 : (a === b ? 0.5 : 0);
 return r3(wins / (pos.length * neg.length));
}
const brierScore = (y, p) => r3(y.reduce((s, v, i) => s + (p[i] - v) * (p[i] - v), 0) / y.length);

function fitLaunchOddsModel(snapshot, wlSet, asOf, cfg) {
 const elig = snapshot.protocols.filter((p) => wlSet[p.slug] || (!EXCLUDED_CATS[p.category] && !EXCH_RE.test(p.name || '') && !WRAP_RE.test(p.name || ''))).sort((a, b) => a.slug.localeCompare(b.slug));
 const hasTok = (p) => (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0, yAll = elig.map(hasTok);

 const makeDesign = (tr, te) => {
  const mu = tr.reduce((s, p) => s + Math.log(Math.max(1, p.tvl_usd)), 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, p) => s + Math.pow(Math.log(Math.max(1, p.tvl_usd)) - mu, 2), 0) / tr.length) + 1e-6;
  const ages = tr.map((p) => computeNoTokenDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 500, catCnt = {};
  tr.forEach((p) => { catCnt[p.category] = (catCnt[p.category] || 0) + 1; });
  const cats = Object.keys(catCnt).filter((c) => catCnt[c] >= 5).sort();
  const feat = (p) => {
   const ad = computeNoTokenDays(asOf, p.listed_at), aUse = ad !== null ? ad : medA, chs = p.chains || [];
   const r = [1, (Math.log(Math.max(1, p.tvl_usd)) - mu) / sd, Math.log(1 + (chs.length || 1)), Math.log(1 + aUse / 365), ad === null ? 1 : 0,
    isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0, chs.includes('Ethereum') ? 1 : 0, (aUse >= 120 && aUse <= 900) ? 1 : 0];
   for (const c of cats) r.push(p.category === c ? 1 : 0);
   return r;
  };
  return { Xtr: tr.map(feat), Xte: te.map(feat), feat };
 };

 const oof = new Array(elig.length);
 for (let f = 0; f < 5; f++) {
  const tr = [], te = [], idx = [];
  elig.forEach((p, q) => { if (q % 5 === f) { te.push(p); idx.push(q); } else tr.push(p); });
  const d = makeDesign(tr, te), b = fitLogReg(d.Xtr, tr.map(hasTok), cfg.oddsLam, 25);
  idx.forEach((k, m) => { oof[k] = sigmoid(dotVec(d.Xte[m], b)); });
 }
 const dated = elig.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated.length > 20 ? dated[Math.floor(dated.length * 0.65)].listed_at : '2024-06-01';
 const wtr = elig.filter((p) => !p.listed_at || p.listed_at < wfCut), wte = elig.filter((p) => !!p.listed_at && p.listed_at >= wfCut);
 const dw = makeDesign(wtr, wte), bw = fitLogReg(dw.Xtr, wtr.map(hasTok), cfg.oddsLam, 25);
 const pw = dw.Xte.map((row) => sigmoid(dotVec(row, bw))), ywte = wte.map(hasTok);
 const buckets = [[0, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 1.01]].map((bk) => {
  let cnt = 0, sp = 0, sy = 0;
  oof.forEach((pr, k) => { if (pr >= bk[0] && pr < bk[1]) { cnt++; sp += pr; sy += yAll[k]; } });
  return { range: Math.round(bk[0] * 100) + '-' + Math.min(100, Math.round(bk[1] * 100)) + '%', n: cnt, pred: cnt ? r3(sp / cnt) : 0, actual: cnt ? r3(sy / cnt) : 0 };
 });
 const df = makeDesign(elig, []);
 return {
  n: elig.length, baseRate: r3(yAll.reduce((a, c) => a + c, 0) / yAll.length),
  cvAuc: aucScore(yAll, oof), cvBrier: brierScore(yAll, oof), wfAuc: aucScore(ywte, pw), wfBrier: brierScore(ywte, pw),
  wfCutoff: wfCut, buckets, featFn: df.feat, beta: Array.from(fitLogReg(df.Xtr, yAll, cfg.oddsLam, 30))
 };
}

const predictLaunchOdds = (proto, om) => clamp(sigmoid(dotVec(om.featFn(proto), om.beta)), 0.08, 0.95);

// 4. 500-Resample Bootstrap for Rank & Implied Value Confidence Intervals
function runBootstrapRanks(rows, candFeatures, vm, cfg) {
 const B = cfg.bootstrapReps || 500, nP = vm.XFull.length, nR = rows.length, rng = makeRng(20261114);
 const logOdds = Float64Array.from(rows, (r) => Math.log(Math.max(0.05, r.launch_odds)));
 const bootRanks = Array.from({ length: nR }, () => new Int16Array(B)), bootVals = Array.from({ length: nR }, () => new Float64Array(B));
 const scores = new Float64Array(nR), order = new Int32Array(nR);
 for (let b = 0; b < B; b++) {
  const Xb = new Array(nP), yb = new Array(nP);
  for (let s = 0; s < nP; s++) { const idx = Math.floor(rng() * nP); Xb[s] = vm.XFull[idx]; yb[s] = vm.yAll[idx]; }
  const betaB = fitHuberDifferentialRidge(Xb, yb, vm.penalties, cfg.huberDelta, 12);
  for (let r = 0; r < nR; r++) { const lv = dotVec(candFeatures[r], betaB) + logOdds[r]; scores[r] = lv; bootVals[r][b] = Math.exp(lv); order[r] = r; }
  order.sort((a, c) => scores[c] - scores[a]);
  for (let rk = 0; rk < nR; rk++) bootRanks[order[rk]][b] = rk + 1;
 }
 for (let k = 0; k < nR; k++) {
  const rArr = Array.from(bootRanks[k]).sort((a, c) => a - c), vArr = Array.from(bootVals[k]).sort((a, c) => a - c);
  rows[k].rank_p10 = Math.round(quantile(rArr, 0.10)); rows[k].rank_p90 = Math.round(quantile(rArr, 0.90));
  rows[k].boot_p10_usd = Math.max(1, Math.round(quantile(vArr, 0.10))); rows[k].boot_p90_usd = Math.max(rows[k].implied_value_usd, Math.round(quantile(vArr, 0.90)));
 }
}

// 5. Two-Tranche (75% Pro-Rata TVL + 25% Wallet-Tier) & Yield-Offset Farm Plan Builder
function pickChainProfile(chains) {
 const list = chains && chains.length ? chains : ['Mainnet'], primary = list[0];
 let alt = list.length > 1 ? list[1] : null, opt = primary;
 if (L1_ETH[primary] && list.length > 1) for (let i = 1; i < list.length; i++) if (!L1_ETH[list[i]] && !L1_BTC[list[i]]) { opt = list[i]; alt = primary; break; }
 let setupGas = 0.30, txGas = 0.15, tier = 'L2 / low-fee EVM';
 if (L1_ETH[opt]) { setupGas = 14; txGas = 7; tier = 'Ethereum L1'; }
 else if (L1_BTC[opt]) { setupGas = 10; txGas = 4; tier = 'Bitcoin L1'; }
 else if (SUBCENT[opt]) { setupGas = 0.05; txGas = 0.02; tier = 'sub-cent chain'; }
 return { primary, optimal: opt, secondary: alt, setupGas, txGas, tier };
}

function computeFarmEconomics(proto, condFdvUsd, launchOdds, noTokenDays, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {}), cp = pickChainProfile(proto.chains), cap = cfg.userCapital;
 const hold = (noTokenDays === null || noTokenDays > 540) ? 45 : (noTokenDays < 180 ? 75 : 60);
 const wks = Math.max(6, Math.round(hold / 7)), cat = (proto.category || '').toLowerCase();
 const netOppApr = /yield|curator|allocator|rwa|basis|lend|cdp|staking/.test(cat) ? Math.max(1.0, cfg.oppCostAprPct - 3.5) : Math.max(1.5, cfg.oppCostAprPct - 0.5);

 let feeRate = 0.001, cadenceMin = 8, cadenceEveryWks = 2;
 if (cat.includes('prediction')) { feeRate = 0.005; cadenceMin = 15; cadenceEveryWks = 1; }
 else if (cat.includes('derivative') || cat.includes('perpetual')) { feeRate = 0.004; cadenceMin = 14; cadenceEveryWks = 1; }
 else if (cat.includes('dex') || cat.includes('liquidity')) { feeRate = 0.0025; cadenceMin = 10; cadenceEveryWks = 1; }
 else if (cat.includes('lend') || cat.includes('cdp')) { feeRate = 0.0015; cadenceMin = 9; cadenceEveryWks = 2; }

 const effOdds = cfg.oddsWeight === 0 ? 1.0 : Math.pow(launchOdds, cfg.oddsWeight), poolUsd = condFdvUsd * effOdds * (cfg.airdropSharePct / 100);
 const activeTvl = Math.max(cap * 15, proto.tvl_usd * (cfg.activeTvlSharePct / 100));
 const estWallets = clamp(Math.round(950 * Math.pow(Math.max(1, proto.tvl_usd / 1e6), 0.60)), 1200, 220000);
 const proRataUsd = (poolUsd * 0.75) * (cap / activeTvl), streakUsd = (poolUsd * 0.25) * (Math.min(1.5, Math.sqrt(cap / 1000)) / estWallets);
 const grossUsd = proRataUsd + streakUsd, touches = Math.max(4, Math.ceil(wks / cadenceEveryWks));
 const gasUsd = cp.setupGas * 2 + cp.txGas * touches, feeUsd = cap * feeRate, oppUsd = cap * (netOppApr / 100) * (hold / 365);
 const totalCostUsd = gasUsd + feeUsd + oppUsd, netUsd = grossUsd - totalCostUsd;
 const totalHours = Math.max(1.2, (35 + cadenceMin * touches) / 60), netPerHour = netUsd / totalHours;
 return {
  chain: cp.optimal, chain_tier: cp.tier, secondary_chain: cp.secondary, capital_usd: cap, hold_days: hold, weeks: wks,
  est_wallets: estWallets, pro_rata_usd: r2(proRataUsd), streak_usd: r2(streakUsd), gross_usd: r2(grossUsd),
  gas_usd: r2(gasUsd), fee_usd: r2(feeUsd), opp_cost_usd: r2(oppUsd), total_cost_usd: r2(totalCostUsd),
  net_usd: r2(netUsd), total_hours: r2(totalHours), net_per_hour: r2(netPerHour),
  verdict: netPerHour >= 25 ? 'FARM' : (netPerHour >= 8 ? 'SELECTIVE' : 'PASS'), cp
 };
}

function buildFarmPlan(proto, condFdvUsd, launchOdds, noTokenDays, params) {
 const econ = computeFarmEconomics(proto, condFdvUsd, launchOdds, noTokenDays, params);
 const cp = econ.cp, ch = econ.chain, cap = econ.capital_usd, hold = econ.hold_days, name = proto.name;
 const cat = (proto.category || '').toLowerCase(); let core, cad;

 if (cat.includes('curator') || cat.includes('allocator')) {
  core = `Deposit $${cap} USDC or blue-chip collateral into an audited ${name} vault on ${ch} and keep vault shares in-wallet.`;
  cad = `Rotate 15-20% into a second ${name} vault or top up $50 biweekly on ${ch} to log multi-epoch allocator retention.`;
 } else if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) {
  core = `Supply $${cap} collateral to ${name} on ${ch}, then borrow 35% stablecoins (health factor >2.0) for supply + borrow weight.`;
  cad = `Repay and re-borrow $50 biweekly on ${ch} to keep active utilization recorded across ${econ.weeks} snapshot weeks.`;
 } else if (cat.includes('dex') || cat.includes('liquidity')) {
  core = `Route 2-3 organic swaps totaling $${cap} on ${name} (${ch}), then seed $${cap} in a major tight-range LP pair.`;
  cad = `Execute one $${Math.round(cap * 0.35)} swap weekly and rebalance LP range ticks on ${name} for active-week streaks.`;
 } else if (cat.includes('derivative') || cat.includes('perpetual')) {
  core = `Post $${cap} USDC margin on ${name} (${ch}) and run delta-neutral 1-2x limit maker orders to build clean volume.`;
  cad = `Log 2-3 maker fills weekly targeting $${cap * 4}+ cumulative volume across ${econ.weeks} distinct weeks.`;
 } else if (cat.includes('rwa')) {
  core = `Complete eligibility checks and mint/subscribe $${cap} of ${name}'s yield-bearing RWA receipt on ${ch}, holding on-chain.`;
  cad = `Compound RWA yield biweekly and post receipt tokens in integrated ${ch} money markets where eligible.`;
 } else if (cat.includes('prediction')) {
  core = `Deposit $${cap} USDC on ${name} (${ch}) and place resting limit orders across 3+ liquid event markets.`;
  cad = `Trade 2-3 resolving contracts weekly across distinct categories on ${name} to build multi-week active trader rank.`;
 } else {
  core = `Deploy $${cap} into ${name}'s primary audited vault or pool on ${ch} and maintain organic TVL duration.`;
  cad = `Perform one genuine on-chain interaction (top-up, claim, or route) biweekly on ${ch} over ${econ.weeks} weeks.`;
 }

 const fund = cp.optimal !== cp.primary
  ? `Route via ${ch} instead of ${cp.primary} (${fmtGas(cp.setupGas)} setup gas vs $14 Ethereum L1); fund a dedicated wallet with $${cap}.`
  : `Fund an isolated farming wallet on ${ch} with $${cap} capital plus ${fmtGas(Math.max(cp.setupGas * 3, 2))} native gas buffer.`;
 const holdStep = cp.secondary
  ? `Keep position live for ${hold} days and bridge 20% ($${Math.round(cap * 0.2)}) onto ${cp.secondary} for multi-chain multiplier tiers.`
  : `Maintain position for ${hold} days across snapshots; unwind early if 7d TVL drops >30% or TGE terms exclude points.`;
 const gateStep = `Verdict ${econ.verdict}: est. gross $${econ.gross_usd.toFixed(2)} ($${econ.pro_rata_usd.toFixed(2)} pro-rata + $${econ.streak_usd.toFixed(2)} wallet-tier) minus $${econ.total_cost_usd.toFixed(2)} cost (gas ${fmtGas(econ.gas_usd)}, fees $${econ.fee_usd.toFixed(2)}, net opp $${econ.opp_cost_usd.toFixed(2)}) = $${econ.net_usd.toFixed(2)} net over ${econ.total_hours.toFixed(1)}h ($${econ.net_per_hour.toFixed(2)}/hr).`;

 const steps = [
  { title: 'Route & Fund Wallet', action: fund, cost: `${fmtGas(cp.setupGas)} gas + $${cap} principal`, time: '10 min setup' },
  { title: 'Deploy Core Position', action: core, cost: `$${cap} TVL + $${econ.fee_usd.toFixed(2)} fees`, time: '15 min deploy' },
  { title: 'Weekly/Biweekly Cadence', action: cad, cost: `${fmtGas(econ.gas_usd)} total tx gas`, time: `${econ.total_hours.toFixed(1)}h active (${econ.weeks}w)` },
  { title: 'Seasoning & Risk Guard', action: holdStep, cost: `$${econ.opp_cost_usd.toFixed(2)} net opp cost`, time: `${hold}d hold` },
  { title: 'Net-per-Hour Exit Gate', action: gateStep, cost: `$${econ.total_cost_usd.toFixed(2)} all-in cost`, time: `${econ.verdict} ($${econ.net_per_hour.toFixed(1)}/hr)` }
 ];
 delete econ.cp;
 return { economics: econ, steps, flatSteps: steps.map((s, idx) => `${idx + 1}. ${s.title} [${s.cost}, ${s.time}]: ${s.action}`) };
}

// 6. Full Deterministic Offline Pipeline
function buildRadarModel(snapshot, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
 const u = classifyUniverse(snapshot), vm = fitImpliedValueModel(u.pricedPeers, snapshot.as_of, cfg), om = fitLaunchOddsModel(snapshot, u.watchlistSet, snapshot.as_of, cfg);
 const rows = u.candidates.map((item) => {
  const p = item.proto, noTokDays = computeNoTokenDays(snapshot.as_of, p.listed_at);
  const val = predictConditionalFdv(p, vm), odds = predictLaunchOdds(p, om), implied = Math.max(1, Math.round(val.fdv_usd * odds));
  const plan = buildFarmPlan(p, val.fdv_usd, odds, noTokDays, cfg);
  return {
   rank: 0, slug: p.slug, name: p.name, category: p.category || 'Uncategorized', macro: val.macro,
   in_watchlist: item.inWatchlist, chains: p.chains || [], tvl_usd: Math.round(p.tvl_usd),
   change_7d: isNum(p.change_7d) ? r2(p.change_7d) : null, listed_at: p.listed_at, age_days: noTokDays,
   tvl_base_usd: val.tvl_base_usd, sector_mult: val.sector_mult, dyn_mult: val.dyn_mult,
   conditional_fdv_usd: val.fdv_usd, cond_low_usd: val.low_usd, cond_high_usd: val.high_usd,
   launch_odds: r3(odds), implied_value_usd: implied,
   rank_p10: 0, rank_p90: 0, boot_p10_usd: implied, boot_p90_usd: implied,
   econ: plan.economics, farm_plan: plan.steps, farm_steps: plan.flatSteps, _fv: val.feature_row
  };
 });
 rows.sort((a, b) => (b.implied_value_usd - a.implied_value_usd) || (b.tvl_usd - a.tvl_usd) || a.slug.localeCompare(b.slug));
 const candFeatures = rows.map((row, idx) => { row.rank = idx + 1; const fv = row._fv; delete row._fv; return fv; });
 runBootstrapRanks(rows, candFeatures, vm, cfg);

 const vCounts = { FARM: 0, SELECTIVE: 0, PASS: 0 }; let totTvl = 0, totVal = 0;
 rows.forEach((r) => { vCounts[r.econ.verdict]++; totTvl += r.tvl_usd; totVal += r.implied_value_usd; });

 return {
  board: rows.map((r) => ({ rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps })),
  radar: {
   meta: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'Meridian v3.0 (Huber TVL+7d+Seasoning · Peer Odds LogReg · 500x Bootstrap)' },
   params: cfg, audit: u.audit, verdicts: vCounts,
   totals: { ranked_tvl_usd: Math.round(totTvl), ranked_implied_usd: Math.round(totVal) },
   valueModel: {
    muLt: r3(vm.muLt), intercept: vm.intercept, tvlSlope: vm.tvlSlope, ageCoef: vm.ageCoef, growthCoef: vm.growthCoef,
    sectorEffects: vm.sectorEffects, residQ25: vm.residQ25, residQ75: vm.residQ75, wfCutoff: vm.wfCutoff, wfTestN: vm.wfTestN,
    cv: vm.cv, wf: vm.wf, starterCv: vm.starterCv, starterWf: vm.starterWf, ablation: vm.ablation, peerPoints: vm.peerPoints
   },
   oddsModel: { n: om.n, baseRate: om.baseRate, cvAuc: om.cvAuc, cvBrier: om.cvBrier, wfAuc: om.wfAuc, wfBrier: om.wfBrier, wfCutoff: om.wfCutoff, buckets: om.buckets },
   rows, excluded: u.excluded.sort((a, b) => b.tvl_usd - a.tvl_usd)
  }
 };
}

const api = { DEFAULT_PARAMS, computeFarmEconomics, buildFarmPlan, buildRadarModel };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
