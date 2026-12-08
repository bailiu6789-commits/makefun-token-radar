// Meridian Token Launch Radar v4 — Double Held-Out Size-Curve Valuation, Symmetric Peer Odds,
// 500x Bootstrap Rank Intervals & Break-Even Sized Two-Tranche Costed Farm Engine.
// Shared by Node main.ts and the offline browser dashboard (zero hardcoded protocol names).
(function (root) {
'use strict';

const DAY_MS = 86400000;
const DEFAULT_PARAMS = {
 huberDelta: 0.45, macroLam: 5.0, auxLam: 25.0, ethLam: 8.0, oddsLam: 5.0, bootstrapReps: 500,
 userCapital: 1500, airdropSharePct: 6.0, activeTvlSharePct: 35.0, oppCostAprPct: 5.0, oddsWeight: 1.0
};

const MACRO_LIST = ['CEX', 'Credit', 'Infra', 'RWA', 'Staking', 'Trading', 'Yield'];
const MACRO_MAP = {};
[
 ['Trading', 'Dexs,Derivatives,Options,Prediction Market'],
 ['Credit', 'Lending,CDP,CDP Manager,Collateral Markets,Uncollateralized Lending'],
 ['Yield', 'Yield,Yield Aggregator,Basis Trading,Risk Curators,Onchain Capital Allocator'],
 ['Staking', 'Liquid Staking,Liquid Restaking,Restaking,Staking Pool'],
 ['Infra', 'Bridge,Canonical Bridge,Cross Chain Bridge,Chain,Payments'],
 ['RWA', 'RWA'], ['CEX', 'CEX']
].forEach(([m, list]) => list.split(',').forEach((c) => { MACRO_MAP[c] = m; }));

const EXCLUDED_CATS = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'CEX', 'Stablecoin Wrapper']);
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const SUBCENT = new Set(['Solana', 'Sui', 'Aptos', 'Stellar', 'Tron', 'Ripple', 'Noble', 'Algorand', 'Near', 'TON', 'Bittensor', 'CORE']);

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
 return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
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

// 1. Separate traded-token protocols from records-no-token candidates (3 tiers + quarantine)
function classifyUniverse(snapshot) {
 const wlSet = new Set(snapshot.watchlist || []), floor = snapshot.floor_usd || 50000000;
 const liveSlugs = [], liveBrands = new Set(), pricedPeers = [], unpricedTokens = [], noRecord = [];
 for (const p of snapshot.protocols) {
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) {
   liveSlugs.push(p.slug);
   const brand = p.slug.split('-')[0];
   if (brand.length >= 4) liveBrands.add(brand);
   (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0 ? pricedPeers : unpricedTokens).push(p);
  } else noRecord.push(p);
 }
 const candidates = [], excluded = [], byReason = {};
 let wlFound = 0, offWlLarge = 0, earlySub = 0, leaks = 0;
 for (const u of noRecord) {
  const inWl = wlSet.has(u.slug), uBrand = u.slug.split('-')[0];
  let reason = null;
  if (!inWl) {
   if (EXCLUDED_CATS.has(u.category)) reason = 'derivative_category';
   else if (EXCH_RE.test(u.name || '')) reason = 'exchange_product';
   else if (WRAP_RE.test(u.name || '')) reason = 'wrapped_or_staked';
   else if (VER_RE.test(u.name || '')) reason = 'versioned_product';
   else if (uBrand.length >= 4 && liveBrands.has(uBrand)) reason = 'tokenized_sibling';
   else for (const ls of liveSlugs) if (ls.length >= 3 && u.slug.startsWith(ls + '-')) { reason = 'live_parent_slug'; break; }
  }
  if (reason) {
   excluded.push({ slug: u.slug, name: u.name, category: u.category, tvl_usd: u.tvl_usd, reason });
   byReason[reason] = (byReason[reason] || 0) + 1;
  } else {
   const tier = inWl ? 'watchlist' : (u.tvl_usd >= floor ? 'off_wl_large' : 'early');
   if (tier === 'watchlist') wlFound++; else if (tier === 'off_wl_large') offWlLarge++; else earlySub++;
   if (u.gecko_id !== null || u.symbol !== null || u.mcap_usd !== null) leaks++;
   candidates.push({ proto: u, inWatchlist: inWl, tier });
  }
 }
 const liveCount = pricedPeers.length + unpricedTokens.length;
 return {
  pricedPeers, unpricedTokens, candidates, excluded,
  audit: {
   total_snapshot: snapshot.protocols.length, total_accounted: candidates.length + excluded.length + liveCount,
   ranked_pre_token: candidates.length, watchlist_count: wlFound, watchlist_total: wlSet.size,
   off_wl_large_count: offWlLarge, early_count: earlySub, excluded_derivatives: excluded.length,
   excluded_by_reason: byReason, priced_peers: pricedPeers.length, unpriced_tokens: unpricedTokens.length, live_tokens: liveCount, leaks_in_board: leaks
  }
 };
}

// 2. Huber IRLS + Differential-Ridge Implied Value Model (TVL + 7d growth + no-token days + sector + Eth)
function buildValueRow(p, muLt, medAge, asOf, spec) {
 const r = [1, Math.log(Math.max(1, p.tvl_usd)) - muLt];
 if (spec.macro) { const mc = macroOf(p.category); for (const m of MACRO_LIST) r.push(mc === m ? 1 : 0); }
 if (spec.age) { const ad = computeNoTokenDays(asOf, p.listed_at); r.push(Math.log(1 + ((ad !== null ? ad : medAge) / 365)) - Math.log(1 + medAge / 365)); }
 if (spec.growth) r.push(isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0);
 if (spec.eth) r.push((p.chains || []).includes('Ethereum') ? 1 : 0);
 if (spec.chains) r.push(Math.log(1 + ((p.chains && p.chains.length) || 1)));
 return r;
}

function fitHuberDifferentialRidge(X, y, pen, delta, iters) {
 const n = X.length, p = X[0].length, w = new Float64Array(n).fill(1), rhs = new Float64Array(p), A = Array.from({ length: p }, () => new Float64Array(p));
 let beta = new Float64Array(p);
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { rhs[j] = 0; A[j].fill(0); A[j][j] = pen[j] || 0; }
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) { const wxi = w[i] * X[i][j]; rhs[j] += wxi * y[i]; for (let k = j; k < p; k++) A[j][k] += wxi * X[i][k]; }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) A[j][k] = A[k][j];
  beta = solveLinear(A, rhs);
  for (let i = 0; i < n; i++) { const e = Math.abs(y[i] - dotVec(X[i], beta)); w[i] = e <= delta ? 1 : delta / Math.max(e, 1e-9); }
 }
 return beta;
}

function evalLogPreds(yTrue, yPred) {
 const n = yTrue.length, absErr = new Array(n); let sq = 0;
 for (let i = 0; i < n; i++) { const e = yPred[i] - yTrue[i]; absErr[i] = Math.abs(e); sq += e * e; }
 const ranksOf = (arr) => { const idx = arr.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]), rk = new Float64Array(arr.length); idx.forEach((x, k) => { rk[x[1]] = k; }); return rk; };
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

 const penaltiesFor = (spec, auxPen) => [0, 0.25, ...(spec.macro ? MACRO_LIST.map(() => cfg.macroLam) : []), ...(spec.age ? [auxPen] : []), ...(spec.growth ? [auxPen] : []), ...(spec.eth ? [cfg.ethLam] : []), ...(spec.chains ? [cfg.macroLam] : [])];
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

 const selSpec = { macro: true, age: true, growth: true, eth: true };
 const baseRes = runSpec(starterPredict), sizeRes = runSpec(makeHuberFn({}, cfg.auxLam));
 const macroRes = runSpec(makeHuberFn({ macro: true }, cfg.auxLam)), selRes = runSpec(makeHuberFn(selSpec, cfg.auxLam));
 const unshrunkRes = runSpec(makeHuberFn({ macro: true, age: true, growth: true, eth: true, chains: true }, 1.0));

 const muFull = sorted.reduce((s, p) => s + Math.log(p.tvl_usd), 0) / sorted.length, penFull = penaltiesFor(selSpec, cfg.auxLam);
 const XFull = sorted.map((p) => buildValueRow(p, muFull, medAge, asOf, selSpec));
 const betaFull = fitHuberDifferentialRidge(XFull, yAll, penFull, cfg.huberDelta, 32);
 const oofErrs = sorted.map((_, e) => yAll[e] - selRes.oof[e]).sort((a, b) => a - b), sectorEffects = {};
 MACRO_LIST.forEach((m, i) => { sectorEffects[m] = r3(betaFull[2 + i]); });
 const abRow = (name, res, status) => ({ name, cv_miss: res.cv.mult_miss, wf_miss: res.wf.mult_miss, cv_rho: res.cv.spearman, status });

 return {
  muLt: muFull, medAge, asOf, spec: selSpec, penalties: penFull, beta: Array.from(betaFull),
  intercept: r3(betaFull[0]), tvlSlope: r3(betaFull[1]), sectorEffects,
  residQ25: r3(quantile(oofErrs, 0.25)), residQ75: r3(quantile(oofErrs, 0.75)),
  wfCutoff: wfCut, wfTestN: wfTe.length, cv: selRes.cv, wf: selRes.wf, starterCv: baseRes.cv, starterWf: baseRes.wf,
  ablation: [
   abRow('Starter (Cat Median MCap/TVL)', baseRes, 'baseline'),
   abRow('Huber Size-Curve (log TVL)', sizeRes, 'kept_core'),
   abRow('+ Macro-Sector Ridge', macroRes, 'kept_core'),
   abRow('+ 7d Growth, No-Token Run & Eth', selRes, 'selected'),
   abRow('Unshrunk Chains+Age+7d (lam=1)', unshrunkRes, 'rejected')
  ],
  peerPoints: sorted.map((p, idx) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, macro: macroOf(p.category), tvl_usd: Math.round(p.tvl_usd), mcap_usd: Math.round(p.mcap_usd), pred_usd: Math.round(Math.exp(selRes.oof[idx])) })),
  XFull, yAll
 };
}

function predictConditionalFdv(proto, vm) {
 const row = buildValueRow(proto, vm.muLt, vm.medAge, vm.asOf, vm.spec);
 const tvlLog = vm.beta[0] + vm.beta[1] * row[1], mc = macroOf(proto.category), mIdx = MACRO_LIST.indexOf(mc);
 const secLog = mIdx >= 0 ? vm.beta[2 + mIdx] : 0, aIdx = 2 + MACRO_LIST.length;
 const dynLog = vm.beta[aIdx] * row[aIdx] + vm.beta[aIdx + 1] * row[aIdx + 1] + vm.beta[aIdx + 2] * row[aIdx + 2];
 const pred = tvlLog + secLog + dynLog;
 return {
  fdv_usd: Math.max(1, Math.round(Math.exp(pred))), tvl_base_usd: Math.max(1, Math.round(Math.exp(tvlLog))),
  low_usd: Math.max(1, Math.round(Math.exp(pred + vm.residQ25))), high_usd: Math.max(1, Math.round(Math.exp(pred + vm.residQ75))),
  macro: mc, sector_mult: r3(Math.exp(secLog)), dyn_mult: r3(Math.exp(dynLog)), feature_row: row
 };
}

// 3. Symmetric DeFi Peer-Calibrated L2 Logistic Regression for Token-Launch Odds
function fitLogReg(X, y, lam, iters) {
 const n = X.length, p = X[0].length, beta = new Float64Array(p), g = new Float64Array(p), H = Array.from({ length: p }, () => new Float64Array(p));
 for (let it = 0; it < iters; it++) {
  for (let j = 0; j < p; j++) { g[j] = j > 0 ? lam * beta[j] : 0; H[j].fill(0); if (j > 0) H[j][j] = lam; }
  for (let i = 0; i < n; i++) { const xi = X[i], pr = sigmoid(dotVec(xi, beta)), w = Math.max(pr * (1 - pr), 1e-6), d = pr - y[i]; for (let j = 0; j < p; j++) { g[j] += xi[j] * d; for (let k = j; k < p; k++) H[j][k] += w * xi[j] * xi[k]; } }
  for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
  const st = solveLinear(H, g); let mx = 0;
  for (let j = 0; j < p; j++) { beta[j] -= st[j]; if (Math.abs(st[j]) > mx) mx = Math.abs(st[j]); }
  if (mx < 1e-6) break;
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

function fitLaunchOddsModel(snapshot, u, asOf, cfg) {
 const candSet = new Set(u.candidates.map((c) => c.proto.slug)), hasTok = (p) => (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0;
 const elig = snapshot.protocols.filter((p) => candSet.has(p.slug) || (hasTok(p) && !EXCLUDED_CATS.has(p.category) && !EXCH_RE.test(p.name || '') && !WRAP_RE.test(p.name || ''))).sort((a, b) => a.slug.localeCompare(b.slug));
 const yAll = elig.map(hasTok);
 const makeDesign = (tr, te) => {
  const mu = tr.reduce((s, p) => s + Math.log(Math.max(1, p.tvl_usd)), 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, p) => s + Math.pow(Math.log(Math.max(1, p.tvl_usd)) - mu, 2), 0) / tr.length) + 1e-6;
  const ages = tr.map((p) => computeNoTokenDays(asOf, p.listed_at)).filter((v) => v !== null), medA = ages.length ? median(ages) : 500;
  const catCnt = {}, chCnt = {};
  tr.forEach((p) => { catCnt[p.category] = (catCnt[p.category] || 0) + 1; (p.chains || []).forEach((c) => { chCnt[c] = (chCnt[c] || 0) + 1; }); });
  const cats = Object.keys(catCnt).filter((c) => catCnt[c] >= 4).sort(), topC = Object.keys(chCnt).filter((c) => chCnt[c] >= 15).sort();
  const feat = (p) => {
   const ad = computeNoTokenDays(asOf, p.listed_at), aU = ad !== null ? ad : medA, ly = Math.log(1 + aU / 365), chs = p.chains || [];
   const r = [1, (Math.log(Math.max(1, p.tvl_usd)) - mu) / sd, Math.log(1 + (chs.length || 1)), ly, ly * ly, ad === null ? 1 : 0, aU < 120 ? 1 : 0, (aU >= 120 && aU <= 900) ? 1 : 0, aU > 1460 ? 1 : 0, isNum(p.change_7d) ? Math.tanh(p.change_7d / 35) : 0, chs.length === 1 ? 1 : 0];
   topC.forEach((ch) => r.push(chs.includes(ch) ? 1 : 0)); cats.forEach((c) => r.push(p.category === c ? 1 : 0));
   return r;
  };
  return { Xtr: tr.map(feat), Xte: te.map(feat), feat };
 };
 const oof = new Array(elig.length);
 for (let f = 0; f < 5; f++) {
  const tr = [], te = [], idx = [];
  elig.forEach((p, q) => { if (q % 5 === f) { te.push(p); idx.push(q); } else tr.push(p); });
  const d = makeDesign(tr, te), b = fitLogReg(d.Xtr, tr.map(hasTok), cfg.oddsLam, 28);
  idx.forEach((k, m) => { oof[k] = sigmoid(dotVec(d.Xte[m], b)); });
 }
 const dated = elig.filter((p) => !!p.listed_at).sort((a, b) => a.listed_at.localeCompare(b.listed_at));
 const wfCut = dated.length > 20 ? dated[Math.floor(dated.length * 0.65)].listed_at : '2024-06-01';
 const wtr = elig.filter((p) => !p.listed_at || p.listed_at < wfCut), wte = elig.filter((p) => !!p.listed_at && p.listed_at >= wfCut);
 const dw = makeDesign(wtr, wte), bw = fitLogReg(dw.Xtr, wtr.map(hasTok), cfg.oddsLam, 28), pw = dw.Xte.map((row) => sigmoid(dotVec(row, bw))), ywte = wte.map(hasTok);
 const buckets = [[0, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 1.01]].map((bk) => {
  let cnt = 0, sp = 0, sy = 0;
  oof.forEach((pr, k) => { if (pr >= bk[0] && pr < bk[1]) { cnt++; sp += pr; sy += yAll[k]; } });
  return { range: `${Math.round(bk[0] * 100)}-${Math.min(100, Math.round(bk[1] * 100))}%`, n: cnt, pred: cnt ? r3(sp / cnt) : 0, actual: cnt ? r3(sy / cnt) : 0 };
 });
 const df = makeDesign(elig, []);
 return { n: elig.length, baseRate: r3(yAll.reduce((a, c) => a + c, 0) / yAll.length), cvAuc: aucScore(yAll, oof), cvBrier: brierScore(yAll, oof), wfAuc: aucScore(ywte, pw), wfBrier: brierScore(ywte, pw), wfCutoff: wfCut, buckets, featFn: df.feat, beta: Array.from(fitLogReg(df.Xtr, yAll, cfg.oddsLam, 30)) };
}

const predictLaunchOdds = (proto, om) => clamp(sigmoid(dotVec(om.featFn(proto), om.beta)), 0.08, 0.95);

// 4. 500-Resample Bootstrap for Rank & Implied Value Confidence Intervals
function runBootstrapRanks(rows, candF, vm, cfg) {
 const B = cfg.bootstrapReps || 500, nP = vm.XFull.length, nR = rows.length, rng = makeRng(20261114);
 const logO = Float64Array.from(rows, (r) => Math.log(Math.max(0.05, r.launch_odds)));
 const bR = Array.from({ length: nR }, () => new Int16Array(B)), bV = Array.from({ length: nR }, () => new Float64Array(B));
 const sc = new Float64Array(nR), ord = new Int32Array(nR);
 for (let b = 0; b < B; b++) {
  const Xb = new Array(nP), yb = new Array(nP);
  for (let s = 0; s < nP; s++) { const i = Math.floor(rng() * nP); Xb[s] = vm.XFull[i]; yb[s] = vm.yAll[i]; }
  const bt = fitHuberDifferentialRidge(Xb, yb, vm.penalties, cfg.huberDelta, 12);
  for (let r = 0; r < nR; r++) { const lv = dotVec(candF[r], bt) + logO[r]; sc[r] = lv; bV[r][b] = Math.exp(lv); ord[r] = r; }
  ord.sort((a, c) => sc[c] - sc[a]);
  for (let rk = 0; rk < nR; rk++) bR[ord[rk]][b] = rk + 1;
 }
 for (let k = 0; k < nR; k++) {
  const rA = Array.from(bR[k]).sort((a, c) => a - c), vA = Array.from(bV[k]).sort((a, c) => a - c);
  rows[k].rank_p10 = Math.round(quantile(rA, 0.1)); rows[k].rank_p90 = Math.round(quantile(rA, 0.9));
  rows[k].boot_p10_usd = Math.max(1, Math.round(quantile(vA, 0.1))); rows[k].boot_p90_usd = Math.max(rows[k].implied_value_usd, Math.round(quantile(vA, 0.9)));
 }
}

// 5. Two-Tranche + Break-Even Sized Costed Farm Plan Engine
function pickChainProfile(chains) {
 const list = chains && chains.length ? chains : ['Mainnet'], primary = list[0];
 let alt = list.length > 1 ? list[1] : null, opt = primary;
 if (primary === 'Ethereum' && list.length > 1) for (let i = 1; i < list.length; i++) if (list[i] !== 'Ethereum' && list[i] !== 'Bitcoin' && list[i] !== 'Rootstock') { opt = list[i]; alt = primary; break; }
 let setupGas = 0.30, txGas = 0.15, tier = 'L2 / low-fee EVM';
 if (opt === 'Ethereum') { setupGas = 14; txGas = 7; tier = 'Ethereum L1'; }
 else if (opt === 'Bitcoin' || opt === 'Rootstock') { setupGas = 10; txGas = 4; tier = 'Bitcoin L1'; }
 else if (SUBCENT.has(opt)) { setupGas = 0.05; txGas = 0.02; tier = 'sub-cent chain'; }
 return { primary, optimal: opt, secondary: alt, setupGas, txGas, tier };
}

function evalDepositNet(cap, proto, poolUsd, estWallets, gasUsd, feeRate, netOppApr, hold, activeShare) {
 const activeTvl = Math.max(cap * 15, proto.tvl_usd * (activeShare / 100));
 const proRata = (poolUsd * 0.75) * (cap / activeTvl), streak = (poolUsd * 0.25) * (Math.min(1.5, Math.sqrt(cap / 1000)) / estWallets);
 const fee = cap * feeRate, opp = cap * (netOppApr / 100) * (hold / 365);
 return { proRata, streak, gross: proRata + streak, fee, opp, cost: gasUsd + fee + opp, net: (proRata + streak) - (gasUsd + fee + opp) };
}

function computeFarmEconomics(proto, condFdvUsd, launchOdds, noTokenDays, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {}), cp = pickChainProfile(proto.chains), cap = cfg.userCapital;
 const hold = (noTokenDays === null || noTokenDays > 540) ? 45 : (noTokenDays < 180 ? 75 : 60);
 const wks = Math.max(6, Math.round(hold / 7)), cat = (proto.category || '').toLowerCase();
 const netOppApr = /yield|curator|allocator|rwa|basis|lend|cdp|staking/.test(cat) ? Math.max(1.0, cfg.oppCostAprPct - 3.5) : Math.max(1.5, cfg.oppCostAprPct - 0.5);
 const [feeRate, cadenceMin, cadenceEveryWks] = /prediction/.test(cat) ? [0.005, 15, 1] : (/derivative|perpetual/.test(cat) ? [0.004, 14, 1] : (/dex|liquidity/.test(cat) ? [0.0025, 10, 1] : (/lend|cdp/.test(cat) ? [0.0015, 9, 2] : [0.001, 8, 2])));

 const effOdds = cfg.oddsWeight === 0 ? 1.0 : Math.pow(launchOdds, cfg.oddsWeight), poolUsd = condFdvUsd * effOdds * (cfg.airdropSharePct / 100);
 const estWallets = clamp(Math.round(950 * Math.pow(Math.max(1, proto.tvl_usd / 1e6), 0.60)), 1200, 220000);
 const touches = Math.max(4, Math.ceil(wks / cadenceEveryWks)), gasUsd = cp.setupGas * 2 + cp.txGas * touches;
 const res = evalDepositNet(cap, proto, poolUsd, estWallets, gasUsd, feeRate, netOppApr, hold, cfg.activeTvlSharePct);
 const totalHours = Math.max(1.2, (35 + cadenceMin * touches) / 60), netPerHour = res.net / totalHours;
 let breakEven = null;
 for (const probe of [100, 250, 500, 750, 1000, 1500, 2500, 5000, 10000, 25000, 50000]) {
  if (evalDepositNet(probe, proto, poolUsd, estWallets, gasUsd, feeRate, netOppApr, hold, cfg.activeTvlSharePct).net > 0) { breakEven = probe; break; }
 }
 return {
  chain: cp.optimal, chain_tier: cp.tier, secondary_chain: cp.secondary, capital_usd: cap, hold_days: hold, weeks: wks,
  est_wallets: estWallets, break_even_usd: breakEven, pro_rata_usd: r2(res.proRata), streak_usd: r2(res.streak), gross_usd: r2(res.gross),
  gas_usd: r2(gasUsd), fee_usd: r2(res.fee), opp_cost_usd: r2(res.opp), total_cost_usd: r2(res.cost),
  net_usd: r2(res.net), total_hours: r2(totalHours), net_per_hour: r2(netPerHour),
  verdict: netPerHour >= 25 ? 'FARM' : (netPerHour >= 8 ? 'SELECTIVE' : 'PASS'), cp
 };
}

function buildFarmPlan(proto, condFdvUsd, launchOdds, noTokenDays, params) {
 const econ = computeFarmEconomics(proto, condFdvUsd, launchOdds, noTokenDays, params);
 const cp = econ.cp, ch = econ.chain, cap = econ.capital_usd, hold = econ.hold_days, name = proto.name, cat = (proto.category || '').toLowerCase();
 const rules = [
  [/curator|allocator/, `Deposit $${cap} USDC or blue-chip collateral into an audited ${name} vault on ${ch} and hold shares in-wallet.`, `Rotate 15-20% into a second ${name} vault or top up $50 biweekly on ${ch} for multi-epoch retention.`],
  [/lend|cdp|collateral/, `Supply $${cap} collateral on ${name} (${ch}) and borrow 35% stablecoins (HF >2.0) for supply + borrow weight.`, `Repay and re-borrow $50 biweekly on ${ch} to keep active utilization across ${econ.weeks} weeks.`],
  [/dex|liquidity/, `Route 2-3 swaps totaling $${cap} on ${name} (${ch}), then LP $${cap} in a tight-range major pair.`, `Run one $${Math.round(cap * 0.35)} swap weekly and rebalance LP ticks on ${name} for active-week streaks.`],
  [/derivative|perpetual/, `Post $${cap} USDC margin on ${name} (${ch}) and run delta-neutral 1-2x limit maker orders.`, `Fill 2-3 maker orders weekly targeting $${cap * 4}+ volume across ${econ.weeks} distinct weeks.`],
  [/rwa/, `Complete allowlist checks and subscribe $${cap} of ${name}'s yield-bearing RWA token on ${ch}.`, `Compound RWA yield biweekly and post receipts in supported ${ch} money markets where eligible.`],
  [/prediction/, `Deposit $${cap} USDC on ${name} (${ch}) and place resting limit orders across 3+ liquid markets.`, `Trade 2-3 resolving markets weekly across categories on ${name} for active-trader tier.`]
 ];
 const hit = rules.find((r) => r[0].test(cat));
 const core = hit ? hit[1] : `Deploy $${cap} into ${name}'s flagship audited vault or pool on ${ch} for organic TVL duration.`;
 const cad = hit ? hit[2] : `Execute one genuine on-chain action (top-up, claim, or route) biweekly on ${ch} over ${econ.weeks} weeks.`;
 const beTxt = econ.break_even_usd ? `BE >=$${econ.break_even_usd}` : 'Diluted <=$50K';
 const fund = cp.optimal !== cp.primary ? `Route via ${ch} instead of ${cp.primary} (${fmtGas(cp.setupGas)} vs $14 L1; ${beTxt}); fund isolated wallet with $${cap}.` : `Fund dedicated wallet on ${ch} with $${cap} + ${fmtGas(Math.max(cp.setupGas * 3, 2))} gas (${beTxt}, ${cp.tier}).`;
 const holdStep = cp.secondary ? `Hold ${hold}d and split 20% ($${Math.round(cap * 0.2)}) onto ${cp.secondary} for multi-chain multipliers.` : `Hold ${hold}d across snapshots; avoid pre-snapshot withdrawal spikes that trigger Sybil cuts.`;
 const riskStep = `Verify points/balance on-chain before epoch close; exit early if 7d TVL drops >30% or TGE excludes points.`;
 const gateStep = `${econ.verdict}: gross $${econ.gross_usd.toFixed(2)} ($${econ.pro_rata_usd.toFixed(2)} pro-rata + $${econ.streak_usd.toFixed(2)} tier) - $${econ.total_cost_usd.toFixed(2)} cost (gas ${fmtGas(econ.gas_usd)}, fees $${econ.fee_usd.toFixed(2)}, opp $${econ.opp_cost_usd.toFixed(2)}) = $${econ.net_usd.toFixed(2)} net / ${econ.total_hours.toFixed(1)}h ($${econ.net_per_hour.toFixed(2)}/hr).`;

 const steps = [
  { title: 'Route, Size & Fund Wallet', action: fund, cost: `${fmtGas(cp.setupGas)} gas · ${beTxt}`, time: '10 min setup' },
  { title: 'Deploy Core Position', action: core, cost: `$${cap} TVL + $${econ.fee_usd.toFixed(2)} fees`, time: '15 min deploy' },
  { title: 'Snapshot Activity Cadence', action: cad, cost: `${fmtGas(econ.gas_usd)} total tx gas`, time: `${econ.total_hours.toFixed(1)}h (${econ.weeks}w)` },
  { title: 'Duration & Multi-Chain Split', action: holdStep, cost: `$${econ.opp_cost_usd.toFixed(2)} net opp`, time: `${hold}d hold` },
  { title: 'Snapshot & Stop-Loss Check', action: riskStep, cost: '$0 monitoring', time: '5 min/wk' },
  { title: 'Net-per-Hour Exit Gate', action: gateStep, cost: `$${econ.total_cost_usd.toFixed(2)} all-in`, time: `${econ.verdict} ($${econ.net_per_hour.toFixed(1)}/hr)` }
 ];
 delete econ.cp;
 return { economics: econ, steps, flatSteps: steps.map((s, idx) => `${idx + 1}. ${s.title} [${s.cost}, ${s.time}]: ${s.action}`) };
}

// 6. Full Deterministic Offline Pipeline
function buildRadarModel(snapshot, params) {
 const cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
 const u = classifyUniverse(snapshot), vm = fitImpliedValueModel(u.pricedPeers, snapshot.as_of, cfg), om = fitLaunchOddsModel(snapshot, u, snapshot.as_of, cfg);
 const rows = u.candidates.map((item) => {
  const p = item.proto, noTokDays = computeNoTokenDays(snapshot.as_of, p.listed_at);
  const val = predictConditionalFdv(p, vm), odds = predictLaunchOdds(p, om), implied = Math.max(1, Math.round(val.fdv_usd * odds));
  const plan = buildFarmPlan(p, val.fdv_usd, odds, noTokDays, cfg);
  return { rank: 0, slug: p.slug, name: p.name, category: p.category || 'Uncategorized', macro: val.macro, in_watchlist: item.inWatchlist, tier: item.tier, chains: p.chains || [], tvl_usd: Math.round(p.tvl_usd), change_7d: isNum(p.change_7d) ? r2(p.change_7d) : null, listed_at: p.listed_at, age_days: noTokDays, tvl_base_usd: val.tvl_base_usd, sector_mult: val.sector_mult, dyn_mult: val.dyn_mult, conditional_fdv_usd: val.fdv_usd, cond_low_usd: val.low_usd, cond_high_usd: val.high_usd, launch_odds: r3(odds), implied_value_usd: implied, rank_p10: 0, rank_p90: 0, boot_p10_usd: implied, boot_p90_usd: implied, econ: plan.economics, farm_plan: plan.steps, farm_steps: plan.flatSteps, _fv: val.feature_row };
 });
 rows.sort((a, b) => (b.implied_value_usd - a.implied_value_usd) || (b.tvl_usd - a.tvl_usd) || a.slug.localeCompare(b.slug));
 const candF = rows.map((r, i) => { r.rank = i + 1; const fv = r._fv; delete r._fv; return fv; });
 runBootstrapRanks(rows, candF, vm, cfg);
 const vCounts = { FARM: 0, SELECTIVE: 0, PASS: 0 }; let totTvl = 0, totVal = 0;
 rows.forEach((r) => { vCounts[r.econ.verdict]++; totTvl += r.tvl_usd; totVal += r.implied_value_usd; });
 return {
  board: rows.map((r) => ({ rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps })),
  radar: {
   meta: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'Meridian v4.0' },
   params: cfg, audit: u.audit, verdicts: vCounts, totals: { ranked_tvl_usd: Math.round(totTvl), ranked_implied_usd: Math.round(totVal) },
   valueModel: { muLt: r3(vm.muLt), intercept: vm.intercept, tvlSlope: vm.tvlSlope, sectorEffects: vm.sectorEffects, residQ25: vm.residQ25, residQ75: vm.residQ75, wfCutoff: vm.wfCutoff, wfTestN: vm.wfTestN, cv: vm.cv, wf: vm.wf, starterCv: vm.starterCv, starterWf: vm.starterWf, ablation: vm.ablation, peerPoints: vm.peerPoints },
   oddsModel: { n: om.n, baseRate: om.baseRate, cvAuc: om.cvAuc, cvBrier: om.cvBrier, wfAuc: om.wfAuc, wfBrier: om.wfBrier, wfCutoff: om.wfCutoff, buckets: om.buckets },
   rows, excluded: u.excluded.sort((a, b) => b.tvl_usd - a.tvl_usd)
  }
 };
}

const api = { DEFAULT_PARAMS, computeFarmEconomics, buildFarmPlan, buildRadarModel };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
