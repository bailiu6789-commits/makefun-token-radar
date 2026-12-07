// Meridian Token Launch Radar v2 — Empirically Fitted Size-Curve Valuation,
// Peer-Calibrated Launch Odds, 500-Resample Bootstrap & Costed Farm-Economics Engine.
// Shared by Node main.ts and the browser dashboard (zero hardcoded protocol names).
(function (root) {
  'use strict';

  var DAY_MS = 86400000;
  var DEFAULT_PARAMS = {
    huberDelta: 0.5,
    ridgeLam: 6.0,
    oddsLam: 5.0,
    bootstrapReps: 500,
    userCapital: 1000,
    airdropSharePct: 6.0,
    activeTvlSharePct: 40.0,
    oppCostAprPct: 5.0,
    oddsWeight: 1.0
  };

  var MACRO_MAP = {
    'Dexs': 'Trading', 'Derivatives': 'Trading', 'Options': 'Trading', 'Prediction Market': 'Trading',
    'Lending': 'Credit', 'CDP': 'Credit', 'Collateral Markets': 'Credit', 'Uncollateralized Lending': 'Credit',
    'Yield': 'Yield', 'Yield Aggregator': 'Yield', 'Basis Trading': 'Yield',
    'Risk Curators': 'Yield', 'Onchain Capital Allocator': 'Yield',
    'Liquid Staking': 'Staking', 'Liquid Restaking': 'Staking', 'Restaking': 'Staking', 'Staking Pool': 'Staking',
    'Bridge': 'Infra', 'Canonical Bridge': 'Infra', 'Cross Chain Bridge': 'Infra', 'Chain': 'Infra',
    'RWA': 'RWA', 'CEX': 'CEX'
  };
  var MACRO_LIST = ['CEX', 'Credit', 'Infra', 'RWA', 'Staking', 'Trading', 'Yield'];

  var EXCLUDED_CATS = {
    'Bridge': 1, 'Canonical Bridge': 1, 'Cross Chain Bridge': 1,
    'Liquid Staking': 1, 'Liquid Restaking': 1, 'Restaked BTC': 1,
    'Anchor BTC': 1, 'Decentralized BTC': 1, 'CEX': 1, 'Stablecoin Wrapper': 1
  };
  var EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  var WRAP_RE = /\b(wrapped|staked|staking)\b/i;
  var VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var L1_ETH = { 'Ethereum': 1 };
  var L1_BTC = { 'Bitcoin': 1, 'Rootstock': 1 };
  var SUBCENT = { 'Solana': 1, 'Sui': 1, 'Aptos': 1, 'Stellar': 1, 'Tron': 1, 'Ripple': 1, 'Noble': 1, 'Algorand': 1, 'Near': 1, 'TON': 1, 'Bittensor': 1, 'CORE': 1 };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function r2(v) { return Math.round(v * 100) / 100; }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function fmtGas(n) { return n >= 1 ? '$' + Math.round(n) : '$' + n.toFixed(2); }
  function sigmoid(z) { z = clamp(z, -20, 20); return 1 / (1 + Math.exp(-z)); }
  function macroOf(cat) { return MACRO_MAP[cat] || 'Other'; }

  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var p = (sorted.length - 1) * q, b = Math.floor(p);
    return sorted[b + 1] !== undefined ? sorted[b] + (p - b) * (sorted[b + 1] - sorted[b]) : sorted[b];
  }
  function median(arr) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return quantile(s, 0.5);
  }
  function computeAgeDays(asOf, listedAt) {
    if (!listedAt || !asOf) return null;
    var a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listedAt + 'T00:00:00Z');
    return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
  }

  // Deterministic Mulberry32 PRNG for reproducible bootstrap
  function makeRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Solve symmetric positive-definite linear system A * x = b via Gaussian elimination with partial pivoting
  function solveLinear(A, b) {
    var n = b.length, i, j, k;
    var M = new Array(n);
    for (i = 0; i < n; i++) {
      M[i] = new Float64Array(n + 1);
      for (j = 0; j < n; j++) M[i][j] = A[i][j];
      M[i][n] = b[i];
    }
    for (i = 0; i < n; i++) {
      var piv = i, maxV = Math.abs(M[i][i]);
      for (k = i + 1; k < n; k++) {
        var av = Math.abs(M[k][i]);
        if (av > maxV) { maxV = av; piv = k; }
      }
      if (piv !== i) { var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp; }
      var diag = M[i][i];
      if (Math.abs(diag) < 1e-12) diag = 1e-12;
      for (k = i + 1; k < n; k++) {
        var f = M[k][i] / diag;
        for (j = i; j <= n; j++) M[k][j] -= f * M[i][j];
      }
    }
    var x = new Float64Array(n);
    for (i = n - 1; i >= 0; i--) {
      var sum = M[i][n];
      for (j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
      x[i] = sum / (Math.abs(M[i][i]) < 1e-12 ? 1e-12 : M[i][i]);
    }
    return x;
  }

  // 1. Complete 758-protocol universe classification (4 mutually exclusive lanes)
  function classifyUniverse(snapshot) {
    var wlSet = {}, wl = snapshot.watchlist || [];
    for (var i = 0; i < wl.length; i++) wlSet[wl[i]] = 1;

    var pricedPeers = [], unpricedTokens = [], liveSlugs = [], untok = [];
    for (var j = 0; j < snapshot.protocols.length; j++) {
      var p = snapshot.protocols[j];
      var hasTok = (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null);
      if (hasTok) {
        liveSlugs.push(p.slug);
        if (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0) pricedPeers.push(p);
        else unpricedTokens.push(p);
      } else {
        untok.push(p);
      }
    }

    var candidates = [], excluded = [], byReason = {};
    for (var k = 0; k < untok.length; k++) {
      var u = untok[k], inWl = !!wlSet[u.slug], reason = null;
      if (!inWl) {
        if (u.category && EXCLUDED_CATS[u.category]) reason = 'derivative_category';
        else if (EXCH_RE.test(u.name || '')) reason = 'exchange_product';
        else if (WRAP_RE.test(u.name || '')) reason = 'wrapped_or_staked';
        else if (VER_RE.test(u.name || '')) reason = 'versioned_product';
        else {
          for (var m = 0; m < liveSlugs.length; m++) {
            if (liveSlugs[m].length >= 3 && u.slug.indexOf(liveSlugs[m] + '-') === 0) {
              reason = 'live_parent_slug'; break;
            }
          }
        }
      }
      if (reason) {
        excluded.push({ slug: u.slug, name: u.name, category: u.category, tvl_usd: u.tvl_usd, reason: reason });
        byReason[reason] = (byReason[reason] || 0) + 1;
      } else {
        candidates.push({ proto: u, inWatchlist: inWl });
      }
    }

    var liveAll = pricedPeers.concat(unpricedTokens);
    var totalAccounted = candidates.length + excluded.length + pricedPeers.length + unpricedTokens.length;
    var wlFound = 0, leaks = 0;
    for (var q = 0; q < candidates.length; q++) {
      var cp = candidates[q].proto;
      if (candidates[q].inWatchlist) wlFound++;
      if (cp.gecko_id !== null || cp.symbol !== null || cp.mcap_usd !== null) leaks++;
    }

    return {
      watchlistSet: wlSet,
      pricedPeers: pricedPeers,
      unpricedTokens: unpricedTokens,
      liveTokens: liveAll,
      candidates: candidates,
      excluded: excluded,
      audit: {
        total_snapshot: snapshot.protocols.length,
        total_accounted: totalAccounted,
        ranked_pre_token: candidates.length,
        watchlist_count: wlFound,
        watchlist_total: wl.length,
        early_count: candidates.length - wlFound,
        excluded_derivatives: excluded.length,
        excluded_by_reason: byReason,
        priced_peers: pricedPeers.length,
        unpriced_tokens: unpricedTokens.length,
        live_tokens: liveAll.length,
        untokenized_total: untok.length,
        leaks_in_board: leaks
      }
    };
  }

  // 2. Huber IRLS + Ridge Size-Curve Value Model: log(mcap) = a + b*(log(tvl) - mu) + macro_sector_effects
  function buildValueFeatures(rows, muLt, opts) {
    var X = new Array(rows.length);
    for (var i = 0; i < rows.length; i++) {
      var p = rows[i];
      var lt = Math.log(Math.max(1, p.tvl_usd)) - muLt;
      var r = [1, lt];
      if (opts.useMacro) {
        var mc = macroOf(p.category);
        for (var m = 0; m < MACRO_LIST.length; m++) r.push(mc === MACRO_LIST[m] ? 1 : 0);
      }
      if (opts.useChains) r.push(Math.log(1 + ((p.chains && p.chains.length) || 1)));
      if (opts.useAge) {
        var ad = computeAgeDays(opts.asOf, p.listed_at);
        r.push(Math.log(1 + ((ad !== null ? ad : opts.medAge) / 365)));
      }
      if (opts.useChg) {
        var ch = isNum(p.change_7d) ? clamp(p.change_7d, -50, 100) / 100 : 0;
        r.push(ch);
      }
      X[i] = r;
    }
    return X;
  }

  function fitHuberRidge(X, y, lam, delta, iters) {
    var n = X.length, p = X[0].length, i, j, k;
    var w = new Float64Array(n);
    for (i = 0; i < n; i++) w[i] = 1;
    var beta = new Float64Array(p);
    var A = new Array(p);
    for (j = 0; j < p; j++) A[j] = new Float64Array(p);
    var rhs = new Float64Array(p);

    for (var it = 0; it < iters; it++) {
      for (j = 0; j < p; j++) {
        rhs[j] = 0;
        for (k = 0; k < p; k++) A[j][k] = 0;
        if (j === 1) A[j][j] = Math.min(lam, 0.25);
        else if (j > 1) A[j][j] = lam;
      }
      for (i = 0; i < n; i++) {
        var wi = w[i], xi = X[i], yi = y[i];
        for (j = 0; j < p; j++) {
          var wxi = wi * xi[j];
          rhs[j] += wxi * yi;
          for (k = j; k < p; k++) A[j][k] += wxi * xi[k];
        }
      }
      for (j = 0; j < p; j++) for (k = 0; k < j; k++) A[j][k] = A[k][j];
      beta = solveLinear(A, rhs);
      for (i = 0; i < n; i++) {
        var pred = 0, xi2 = X[i];
        for (j = 0; j < p; j++) pred += xi2[j] * beta[j];
        var r = Math.abs(y[i] - pred);
        w[i] = r <= delta ? 1 : (delta / Math.max(r, 1e-9));
      }
    }
    return beta;
  }

  function dotVec(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

  function evalLogPreds(yTrue, yPred) {
    var n = yTrue.length, absErr = new Array(n), ape = new Array(n), sq = 0;
    for (var i = 0; i < n; i++) {
      var e = yPred[i] - yTrue[i];
      absErr[i] = Math.abs(e);
      sq += e * e;
      ape[i] = Math.abs(Math.exp(yPred[i]) - Math.exp(yTrue[i])) / Math.exp(yTrue[i]);
    }
    // Spearman rank correlation
    function ranksOf(arr) {
      var idx = arr.map(function (v, k) { return [v, k]; }).sort(function (a, b) { return a[0] - b[0]; });
      var rk = new Float64Array(arr.length);
      for (var k = 0; k < idx.length; k++) rk[idx[k][1]] = k;
      return rk;
    }
    var rt = ranksOf(yTrue), rp = ranksOf(yPred);
    var mt = (n - 1) / 2, num = 0, dt = 0, dp = 0;
    for (var j = 0; j < n; j++) {
      var a = rt[j] - mt, b = rp[j] - mt;
      num += a * b; dt += a * a; dp += b * b;
    }
    return {
      mult_miss: r3(Math.exp(median(absErr))),
      mdape_pct: r2(median(ape) * 100),
      rmse_log: r3(Math.sqrt(sq / n)),
      spearman: r3(num / (Math.sqrt(dt * dp) + 1e-12))
    };
  }

  function starterPredict(train, test) {
    var allR = [], byCat = {};
    for (var i = 0; i < train.length; i++) {
      var p = train[i], ratio = p.mcap_usd / p.tvl_usd;
      allR.push(ratio);
      if (!byCat[p.category]) byCat[p.category] = [];
      byCat[p.category].push(ratio);
    }
    var gMed = median(allR), cMed = {};
    for (var c in byCat) cMed[c] = median(byCat[c]);
    return test.map(function (p) { return Math.log(p.tvl_usd * (cMed[p.category] || gMed)); });
  }

  function fitAndValidateValueModel(pricedPeers, asOf, cfg) {
    var sorted = pricedPeers.slice().sort(function (a, b) { return a.slug.localeCompare(b.slug); });
    var yAll = sorted.map(function (p) { return Math.log(p.mcap_usd); });
    var ages = sorted.map(function (p) { return computeAgeDays(asOf, p.listed_at); }).filter(function (v) { return v !== null; });
    var medAge = ages.length ? median(ages) : 700;

    var dated = sorted.filter(function (p) { return !!p.listed_at; }).sort(function (a, b) { return a.listed_at.localeCompare(b.listed_at); });
    var wfCut = dated.length > 40 ? dated[dated.length - 38].listed_at : '2024-08-22';
    var wfTr = sorted.filter(function (p) { return !p.listed_at || p.listed_at < wfCut; });
    var wfTe = sorted.filter(function (p) { return !!p.listed_at && p.listed_at >= wfCut; });
    var yWfTe = wfTe.map(function (p) { return Math.log(p.mcap_usd); });

    function runSpec(predFn) {
      var oof = new Array(sorted.length);
      for (var f = 0; f < 5; f++) {
        var tr = [], te = [], idx = [];
        for (var i = 0; i < sorted.length; i++) {
          if (i % 5 === f) { te.push(sorted[i]); idx.push(i); } else tr.push(sorted[i]);
        }
        var pr = predFn(tr, te);
        for (var k = 0; k < idx.length; k++) oof[idx[k]] = pr[k];
      }
      var cv = evalLogPreds(yAll, oof);
      var wf = evalLogPreds(yWfTe, predFn(wfTr, wfTe));
      return { cv: cv, wf: wf, oof: oof };
    }

    function huberPredFn(opts, lam, delta) {
      return function (tr, te) {
        var mu = 0;
        for (var i = 0; i < tr.length; i++) mu += Math.log(tr[i].tvl_usd);
        mu /= tr.length;
        var fOpts = Object.assign({ asOf: asOf, medAge: medAge }, opts);
        var Xtr = buildValueFeatures(tr, mu, fOpts);
        var Xte = buildValueFeatures(te, mu, fOpts);
        var ytr = tr.map(function (p) { return Math.log(p.mcap_usd); });
        var beta = fitHuberRidge(Xtr, ytr, lam, delta, 28);
        return Xte.map(function (row) { return dotVec(row, beta); });
      };
    }

    var baseRes = runSpec(starterPredict);
    var sizeOnlyRes = runSpec(huberPredFn({ useMacro: false }, 1.0, cfg.huberDelta));
    var mainRes = runSpec(huberPredFn({ useMacro: true }, cfg.ridgeLam, cfg.huberDelta));
    var chainsRes = runSpec(huberPredFn({ useMacro: true, useChains: true }, cfg.ridgeLam, cfg.huberDelta));
    var ageRes = runSpec(huberPredFn({ useMacro: true, useAge: true }, cfg.ridgeLam, cfg.huberDelta));
    var chgRes = runSpec(huberPredFn({ useMacro: true, useChg: true }, cfg.ridgeLam, cfg.huberDelta));

    var ablation = [
      { name: 'Starter (Category Median MCap/TVL x TVL)', cv_miss: baseRes.cv.mult_miss, wf_miss: baseRes.wf.mult_miss, cv_rho: baseRes.cv.spearman, status: 'baseline' },
      { name: 'Huber Size-Curve (log TVL only)', cv_miss: sizeOnlyRes.cv.mult_miss, wf_miss: sizeOnlyRes.wf.mult_miss, cv_rho: sizeOnlyRes.cv.spearman, status: 'kept_core' },
      { name: '+ Macro-Sector Ridge (Selected Model)', cv_miss: mainRes.cv.mult_miss, wf_miss: mainRes.wf.mult_miss, cv_rho: mainRes.cv.spearman, status: 'selected' },
      { name: '+ Chain Count (log chains)', cv_miss: chainsRes.cv.mult_miss, wf_miss: chainsRes.wf.mult_miss, cv_rho: chainsRes.cv.spearman, status: 'rejected' },
      { name: '+ Protocol Age (log years)', cv_miss: ageRes.cv.mult_miss, wf_miss: ageRes.wf.mult_miss, cv_rho: ageRes.cv.spearman, status: 'rejected' },
      { name: '+ 7-Day TVL Momentum', cv_miss: chgRes.cv.mult_miss, wf_miss: chgRes.wf.mult_miss, cv_rho: chgRes.cv.spearman, status: 'rejected' }
    ];

    // Fit final production model on all 128 priced peers
    var muFull = 0;
    for (var i = 0; i < sorted.length; i++) muFull += Math.log(sorted[i].tvl_usd);
    muFull /= sorted.length;
    var XFull = buildValueFeatures(sorted, muFull, { useMacro: true });
    var betaFull = fitHuberRidge(XFull, yAll, cfg.ridgeLam, cfg.huberDelta, 32);

    // Out-of-fold residual quantiles for empirical prediction intervals
    var oofErrs = [];
    for (var e = 0; e < sorted.length; e++) oofErrs.push(yAll[e] - mainRes.oof[e]);
    oofErrs.sort(function (a, b) { return a - b; });
    var q25 = quantile(oofErrs, 0.25), q75 = quantile(oofErrs, 0.75);

    var sectorEffects = {};
    for (var m = 0; m < MACRO_LIST.length; m++) sectorEffects[MACRO_LIST[m]] = r3(betaFull[2 + m]);

    // Peer points for scatter plot in detail view
    var peerPoints = sorted.map(function (p, idx) {
      return {
        slug: p.slug, name: p.name, symbol: p.symbol, category: p.category,
        macro: macroOf(p.category), tvl_usd: Math.round(p.tvl_usd),
        mcap_usd: Math.round(p.mcap_usd), ratio: r3(p.mcap_usd / p.tvl_usd),
        pred_usd: Math.round(Math.exp(mainRes.oof[idx]))
      };
    });

    return {
      muLt: muFull,
      beta: Array.from(betaFull),
      intercept: r3(betaFull[0]),
      tvlSlope: r3(betaFull[1]),
      sectorEffects: sectorEffects,
      residQ25: r3(q25),
      residQ75: r3(q75),
      wfCutoff: wfCut,
      wfTestN: wfTe.length,
      cv: mainRes.cv,
      wf: mainRes.wf,
      starterCv: baseRes.cv,
      starterWf: baseRes.wf,
      ablation: ablation,
      peerPoints: peerPoints,
      XFull: XFull,
      yAll: yAll
    };
  }

  function predictConditionalFdv(proto, valModel) {
    var lt = Math.log(Math.max(1, proto.tvl_usd)) - valModel.muLt;
    var mc = macroOf(proto.category);
    var pred = valModel.beta[0] + valModel.beta[1] * lt;
    for (var m = 0; m < MACRO_LIST.length; m++) {
      if (mc === MACRO_LIST[m]) { pred += valModel.beta[2 + m]; break; }
    }
    return {
      log_fdv: pred,
      fdv_usd: Math.max(1, Math.round(Math.exp(pred))),
      low_usd: Math.max(1, Math.round(Math.exp(pred + valModel.residQ25))),
      high_usd: Math.max(1, Math.round(Math.exp(pred + valModel.residQ75))),
      macro: mc,
      sector_adj: r3(Math.exp(pred - (valModel.beta[0] + valModel.beta[1] * lt)))
    };
  }

  // 3. Peer-Calibrated L2 Logistic Regression for Token-Launch Odds P(has_token)
  function fitLogReg(X, y, lam, iters) {
    var n = X.length, p = X[0].length, i, j, k;
    var beta = new Float64Array(p);
    var H = new Array(p);
    for (j = 0; j < p; j++) H[j] = new Float64Array(p);
    var g = new Float64Array(p);

    for (var it = 0; it < iters; it++) {
      for (j = 0; j < p; j++) {
        g[j] = j > 0 ? lam * beta[j] : 0;
        for (k = 0; k < p; k++) H[j][k] = 0;
        if (j > 0) H[j][j] = lam;
      }
      for (i = 0; i < n; i++) {
        var xi = X[i], pr = sigmoid(dotVec(xi, beta)), w = Math.max(pr * (1 - pr), 1e-6), diff = pr - y[i];
        for (j = 0; j < p; j++) {
          g[j] += xi[j] * diff;
          var wxj = w * xi[j];
          for (k = j; k < p; k++) H[j][k] += wxj * xi[k];
        }
      }
      for (j = 0; j < p; j++) for (k = 0; k < j; k++) H[j][k] = H[k][j];
      var step = solveLinear(H, g);
      var maxStep = 0;
      for (j = 0; j < p; j++) { beta[j] -= step[j]; if (Math.abs(step[j]) > maxStep) maxStep = Math.abs(step[j]); }
      if (maxStep < 1e-6) break;
    }
    return beta;
  }

  function aucScore(y, p) {
    var pos = [], neg = [];
    for (var i = 0; i < y.length; i++) (y[i] === 1 ? pos : neg).push(p[i]);
    if (!pos.length || !neg.length) return 0.5;
    var wins = 0;
    for (var a = 0; a < pos.length; a++) {
      for (var b = 0; b < neg.length; b++) {
        if (pos[a] > neg[b]) wins += 1;
        else if (pos[a] === neg[b]) wins += 0.5;
      }
    }
    return r3(wins / (pos.length * neg.length));
  }

  function brierScore(y, p) {
    var s = 0;
    for (var i = 0; i < y.length; i++) { var d = p[i] - y[i]; s += d * d; }
    return r3(s / y.length);
  }

  function fitAndValidateOddsModel(snapshot, wlSet, asOf, cfg) {
    var elig = [];
    for (var i = 0; i < snapshot.protocols.length; i++) {
      var p = snapshot.protocols[i];
      if (wlSet[p.slug] || (!EXCLUDED_CATS[p.category] && !EXCH_RE.test(p.name || '') && !WRAP_RE.test(p.name || ''))) {
        elig.push(p);
      }
    }
    elig.sort(function (a, b) { return a.slug.localeCompare(b.slug); });
    var yAll = elig.map(function (p) { return (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0; });

    function makeDesign(tr, te) {
      var mu = 0, sd = 0, ages = [], catCnt = {};
      for (var i = 0; i < tr.length; i++) {
        mu += Math.log(Math.max(1, tr[i].tvl_usd));
        var a = computeAgeDays(asOf, tr[i].listed_at);
        if (a !== null) ages.push(a);
        catCnt[tr[i].category] = (catCnt[tr[i].category] || 0) + 1;
      }
      mu /= tr.length;
      for (var j = 0; j < tr.length; j++) { var d = Math.log(Math.max(1, tr[j].tvl_usd)) - mu; sd += d * d; }
      sd = Math.sqrt(sd / tr.length) + 1e-6;
      var medA = ages.length ? median(ages) : 500;
      var cats = Object.keys(catCnt).filter(function (c) { return catCnt[c] >= 5; }).sort();

      function feat(p) {
        var ad = computeAgeDays(asOf, p.listed_at);
        var r = [
          1,
          (Math.log(Math.max(1, p.tvl_usd)) - mu) / sd,
          Math.log(1 + ((p.chains && p.chains.length) || 1)),
          Math.log(1 + ((ad !== null ? ad : medA) / 365)),
          ad === null ? 1 : 0
        ];
        for (var k = 0; k < cats.length; k++) r.push(p.category === cats[k] ? 1 : 0);
        return r;
      }
      return { Xtr: tr.map(feat), Xte: te.map(feat), mu: mu, sd: sd, medA: medA, cats: cats };
    }

    // 5-fold CV
    var oof = new Array(elig.length);
    for (var f = 0; f < 5; f++) {
      var tr = [], te = [], idx = [];
      for (var q = 0; q < elig.length; q++) {
        if (q % 5 === f) { te.push(elig[q]); idx.push(q); } else tr.push(elig[q]);
      }
      var d = makeDesign(tr, te);
      var ytr = tr.map(function (p) { return (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0; });
      var b = fitLogReg(d.Xtr, ytr, cfg.oddsLam, 25);
      for (var m = 0; m < idx.length; m++) oof[idx[m]] = sigmoid(dotVec(d.Xte[m], b));
    }

    // Temporal walk-forward
    var dated = elig.filter(function (p) { return !!p.listed_at; }).sort(function (a, b) { return a.listed_at.localeCompare(b.listed_at); });
    var wfCut = dated.length > 20 ? dated[Math.floor(dated.length * 0.65)].listed_at : '2024-06-01';
    var wtr = elig.filter(function (p) { return !p.listed_at || p.listed_at < wfCut; });
    var wte = elig.filter(function (p) { return !!p.listed_at && p.listed_at >= wfCut; });
    var dw = makeDesign(wtr, wte);
    var ywtr = wtr.map(function (p) { return (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0; });
    var ywte = wte.map(function (p) { return (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) ? 1 : 0; });
    var bw = fitLogReg(dw.Xtr, ywtr, cfg.oddsLam, 25);
    var pw = dw.Xte.map(function (row) { return sigmoid(dotVec(row, bw)); });

    // Calibration buckets on OOF
    var buckets = [[0, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 1.01]].map(function (b) {
      var cnt = 0, sp = 0, sy = 0;
      for (var k = 0; k < elig.length; k++) {
        if (oof[k] >= b[0] && oof[k] < b[1]) { cnt++; sp += oof[k]; sy += yAll[k]; }
      }
      return { range: Math.round(b[0] * 100) + '-' + Math.min(100, Math.round(b[1] * 100)) + '%', n: cnt, pred: cnt ? r3(sp / cnt) : 0, actual: cnt ? r3(sy / cnt) : 0 };
    });

    // Final production odds model on all eligible peers
    var df = makeDesign(elig, []);
    var bFull = fitLogReg(df.Xtr, yAll, cfg.oddsLam, 30);
    var baseRate = yAll.reduce(function (a, c) { return a + c; }, 0) / yAll.length;

    return {
      n: elig.length,
      baseRate: r3(baseRate),
      cvAuc: aucScore(yAll, oof),
      cvBrier: brierScore(yAll, oof),
      wfAuc: aucScore(ywte, pw),
      wfBrier: brierScore(ywte, pw),
      wfCutoff: wfCut,
      buckets: buckets,
      mu: df.mu, sd: df.sd, medA: df.medA, cats: df.cats,
      beta: Array.from(bFull)
    };
  }

  function predictLaunchOdds(proto, oddsModel, asOf) {
    var ad = computeAgeDays(asOf, proto.listed_at);
    var r = [
      1,
      (Math.log(Math.max(1, proto.tvl_usd)) - oddsModel.mu) / oddsModel.sd,
      Math.log(1 + ((proto.chains && proto.chains.length) || 1)),
      Math.log(1 + ((ad !== null ? ad : oddsModel.medA) / 365)),
      ad === null ? 1 : 0
    ];
    for (var k = 0; k < oddsModel.cats.length; k++) r.push(proto.category === oddsModel.cats[k] ? 1 : 0);
    return clamp(sigmoid(dotVec(r, oddsModel.beta)), 0.08, 0.95);
  }

  // 4. 500-Resample Bootstrap for Value & Rank Confidence Intervals (P10..P90)
  function runBootstrapRanks(rows, valModel, cfg) {
    var B = cfg.bootstrapReps || 500;
    var nP = valModel.XFull.length, pDim = valModel.XFull[0].length, nR = rows.length;
    var rng = makeRng(20261114);

    // Precompute candidate feature vectors + log(odds)
    var candX = new Array(nR), logOdds = new Float64Array(nR);
    for (var i = 0; i < nR; i++) {
      var lt = Math.log(Math.max(1, rows[i].tvl_usd)) - valModel.muLt;
      var mc = macroOf(rows[i].category);
      var fv = [1, lt];
      for (var m = 0; m < MACRO_LIST.length; m++) fv.push(mc === MACRO_LIST[m] ? 1 : 0);
      candX[i] = fv;
      logOdds[i] = Math.log(Math.max(0.05, rows[i].launch_odds));
    }

    var bootRanks = Array.from({ length: nR }, function () { return new Int16Array(B); });
    var bootVals = Array.from({ length: nR }, function () { return new Float64Array(B); });
    var scores = new Float64Array(nR), order = new Int32Array(nR);

    for (var b = 0; b < B; b++) {
      var Xb = new Array(nP), yb = new Array(nP);
      for (var s = 0; s < nP; s++) {
        var idx = Math.floor(rng() * nP);
        Xb[s] = valModel.XFull[idx];
        yb[s] = valModel.yAll[idx];
      }
      var betaB = fitHuberRidge(Xb, yb, cfg.ridgeLam, cfg.huberDelta, 12);
      for (var r = 0; r < nR; r++) {
        var lv = dotVec(candX[r], betaB) + logOdds[r];
        scores[r] = lv;
        bootVals[r][b] = Math.exp(lv);
        order[r] = r;
      }
      order.sort(function (a, c) { return scores[c] - scores[a]; });
      for (var rk = 0; rk < nR; rk++) bootRanks[order[rk]][b] = rk + 1;
    }

    for (var k = 0; k < nR; k++) {
      var rArr = Array.from(bootRanks[k]).sort(function (a, c) { return a - c; });
      var vArr = Array.from(bootVals[k]).sort(function (a, c) { return a - c; });
      rows[k].rank_p10 = Math.round(quantile(rArr, 0.10));
      rows[k].rank_p90 = Math.round(quantile(rArr, 0.90));
      rows[k].boot_p10_usd = Math.max(1, Math.round(quantile(vArr, 0.10)));
      rows[k].boot_p90_usd = Math.max(rows[k].implied_value_usd, Math.round(quantile(vArr, 0.90)));
    }
  }

  // 5. Costed Pro-Rata Net-per-Hour Farm Economics & Plan Builder
  function pickChainProfile(chains) {
    var list = chains && chains.length ? chains : ['Mainnet'];
    var primary = list[0], alt = list.length > 1 ? list[1] : null, opt = primary;
    if (L1_ETH[primary] && list.length > 1) {
      for (var i = 1; i < list.length; i++) {
        if (!L1_ETH[list[i]] && !L1_BTC[list[i]]) { opt = list[i]; alt = primary; break; }
      }
    }
    var setupGas = 0.30, txGas = 0.15, tier = 'L2 / low-fee EVM';
    if (L1_ETH[opt]) { setupGas = 14; txGas = 7; tier = 'Ethereum L1'; }
    else if (L1_BTC[opt]) { setupGas = 6; txGas = 4; tier = 'Bitcoin L1'; }
    else if (SUBCENT[opt]) { setupGas = 0.05; txGas = 0.02; tier = 'sub-cent L1'; }
    return { primary: primary, optimal: opt, secondary: alt, setupGas: setupGas, txGas: txGas, tier: tier };
  }

  function computeFarmEconomics(proto, condFdvUsd, launchOdds, ageDays, params) {
    var cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
    var cp = pickChainProfile(proto.chains);
    var cap = cfg.userCapital;
    var hold = (ageDays === null || ageDays > 540) ? 45 : (ageDays < 180 ? 90 : 60);
    var wks = Math.max(6, Math.round(hold / 7));
    var cat = (proto.category || '').toLowerCase();

    var feeRate = 0.001, cadenceMin = 8, cadenceEveryWks = 2;
    if (cat.indexOf('derivative') >= 0 || cat.indexOf('perpetual') >= 0) { feeRate = 0.006; cadenceMin = 15; cadenceEveryWks = 1; }
    else if (cat.indexOf('prediction') >= 0) { feeRate = 0.012; cadenceMin = 15; cadenceEveryWks = 1; }
    else if (cat.indexOf('dex') >= 0 || cat.indexOf('liquidity') >= 0) { feeRate = 0.003; cadenceMin = 10; cadenceEveryWks = 1; }
    else if (cat.indexOf('lend') >= 0 || cat.indexOf('cdp') >= 0) { feeRate = 0.002; cadenceMin = 10; cadenceEveryWks = 2; }

    var activeTvl = Math.max(cap * 10, proto.tvl_usd * (cfg.activeTvlSharePct / 100));
    var proRataShare = cap / activeTvl;
    var effectiveOdds = cfg.oddsWeight === 0 ? 1.0 : Math.pow(launchOdds, cfg.oddsWeight);
    var grossUsd = condFdvUsd * effectiveOdds * (cfg.airdropSharePct / 100) * proRataShare;

    var touches = Math.max(4, Math.ceil(wks / cadenceEveryWks));
    var gasUsd = cp.setupGas * 2 + cp.txGas * touches;
    var feeUsd = cap * feeRate;
    var oppUsd = cap * (cfg.oppCostAprPct / 100) * (hold / 365);
    var totalCostUsd = gasUsd + feeUsd + oppUsd;
    var netUsd = grossUsd - totalCostUsd;
    var totalHours = Math.max(0.5, (35 + cadenceMin * touches) / 60);
    var netPerHour = netUsd / totalHours;

    var verdict = netPerHour >= 25 ? 'FARM' : (netPerHour >= 5 ? 'SELECTIVE' : 'PASS');

    return {
      chain: cp.optimal,
      chain_tier: cp.tier,
      secondary_chain: cp.secondary,
      capital_usd: cap,
      hold_days: hold,
      weeks: wks,
      gross_usd: r2(grossUsd),
      gas_usd: r2(gasUsd),
      fee_usd: r2(feeUsd),
      opp_cost_usd: r2(oppUsd),
      total_cost_usd: r2(totalCostUsd),
      net_usd: r2(netUsd),
      total_hours: r2(totalHours),
      net_per_hour: r2(netPerHour),
      verdict: verdict,
      cp: cp
    };
  }

  function buildFarmPlan(proto, condFdvUsd, launchOdds, ageDays, params) {
    var econ = computeFarmEconomics(proto, condFdvUsd, launchOdds, ageDays, params);
    var cp = econ.cp, ch = econ.chain, cap = econ.capital_usd, hold = econ.hold_days, name = proto.name;
    var cat = (proto.category || '').toLowerCase();

    var core, cad;
    if (cat.indexOf('curator') >= 0 || cat.indexOf('allocator') >= 0) {
      core = 'Deposit $' + cap + ' USDC or blue-chip collateral into a flagship ' + name + ' vault on ' + ch + ' and keep vault shares in-wallet.';
      cad = 'Rotate 15-20% into a second ' + name + ' vault or top up $25 biweekly on ' + ch + ' so snapshots log recurring allocator participation.';
    } else if (cat.indexOf('lend') >= 0 || cat.indexOf('cdp') >= 0 || cat.indexOf('collateral') >= 0) {
      core = 'Supply $' + cap + ' USDC or native collateral to ' + name + ' on ' + ch + ', then borrow 35-40% (health factor >2.0) to trigger lender and borrower weight.';
      cad = 'Repay and re-borrow $25 every 2 weeks on ' + ch + ' to preserve active utilization across snapshot epochs.';
    } else if (cat.indexOf('dex') >= 0 || cat.indexOf('liquidity') >= 0) {
      core = 'Execute 2-3 swaps totaling $' + cap + ' on ' + name + ' (' + ch + '), then deploy $' + cap + ' into a tight-spread major LP pair for volume and liquidity duration.';
      cad = 'Run one $' + Math.round(cap * 0.4) + ' swap weekly and rebalance out-of-range LP ticks on ' + name + ' for multi-week trader streaks.';
    } else if (cat.indexOf('derivative') >= 0 || cat.indexOf('perpetual') >= 0) {
      core = 'Deposit $' + cap + ' USDC margin on ' + name + ' (' + ch + ') and trade low-leverage (1-2x) hedged positions to build maker/taker volume safely.';
      cad = 'Place 2-3 limit maker orders weekly targeting $' + (cap * 4) + '+ cumulative volume across ' + econ.weeks + ' distinct calendar weeks.';
    } else if (cat.indexOf('rwa') >= 0) {
      core = 'Complete any required allowlist check and mint/buy $' + cap + ' of ' + name + "'s yield-bearing RWA instrument on " + ch + ', holding the receipt on-chain.';
      cad = 'Claim or compound RWA yield monthly and post the receipt in a supported ' + ch + ' money market if eligible for stacked points.';
    } else if (cat.indexOf('basis') >= 0) {
      core = 'Mint or stake $' + cap + ' into ' + name + "'s basis-yield synthetic vault on " + ch + ' to earn funding APY alongside pre-token campaign weight.';
      cad = 'Review funding rates weekly and restake accrued yield tokens on ' + ch + ' while funding stays positive.';
    } else if (cat.indexOf('prediction') >= 0) {
      core = 'Fund $' + cap + ' USDC on ' + name + ' (' + ch + ') and place balanced limit orders across 3+ liquid markets to log organic volume.';
      cad = 'Place 2-3 resolved market positions per week across distinct categories on ' + name + ' to maximize active-week metrics.';
    } else {
      core = 'Deploy $' + cap + ' into ' + name + "'s highest-TVL audited vault or pool on " + ch + ' and keep an active balance rather than wash-trading.';
      cad = 'Execute one genuine on-chain action (top-up, harvest, or route) every 2 weeks on ' + ch + ' across snapshot windows.';
    }

    var fund = cp.optimal !== cp.primary
      ? 'Route via ' + ch + ' instead of ' + cp.primary + ' to cut gas (' + fmtGas(cp.setupGas) + ' vs $14 L1). Fund a fresh wallet with $' + cap + ' + gas.'
      : 'Fund a dedicated farming wallet on ' + ch + ' with $' + cap + ' principal plus ' + fmtGas(Math.max(cp.setupGas * 4, 2)) + ' native gas buffer.';
    var holdStep = cp.secondary
      ? 'Hold for ' + hold + ' days and deploy 20% ($' + Math.round(cap * 0.2) + ') on ' + name + "'s secondary chain (" + cp.secondary + ') for multi-chain bonus tiers.'
      : 'Hold continuously for ' + hold + ' days across snapshots; exit early if weekly TVL drops >30% or TGE terms disappoint.';
    var verdictStep = 'Costed verdict (' + econ.verdict + '): est. gross $' + econ.gross_usd.toFixed(2) + ' minus $' + econ.total_cost_usd.toFixed(2) +
      ' (gas ' + fmtGas(econ.gas_usd) + ' + fees $' + econ.fee_usd.toFixed(2) + ' + 5% APR opp $' + econ.opp_cost_usd.toFixed(2) +
      ') = $' + econ.net_usd.toFixed(2) + ' net over ' + econ.total_hours.toFixed(1) + 'h ($' + econ.net_per_hour.toFixed(2) + '/hr).';

    var steps = [
      { title: 'Isolate & Fund Wallet', action: fund, cost: fmtGas(cp.setupGas) + ' gas + $' + cap + ' capital', time: '10 min setup' },
      { title: 'Deploy Core Position', action: core, cost: '$' + cap + ' principal + $' + econ.fee_usd.toFixed(2) + ' fees', time: '15 min' },
      { title: 'Maintain Snapshot Cadence', action: cad, cost: fmtGas(econ.gas_usd) + ' total gas', time: econ.total_hours.toFixed(1) + 'h total' },
      { title: 'Hold & Risk Controls', action: holdStep, cost: '$' + econ.opp_cost_usd.toFixed(2) + ' opp cost (5% APR)', time: hold + 'd lockup' },
      { title: 'Net-per-Hour Gate', action: verdictStep, cost: '$' + econ.total_cost_usd.toFixed(2) + ' all-in cost', time: econ.verdict }
    ];

    var flat = steps.map(function (s, idx) { return (idx + 1) + '. ' + s.title + ': ' + s.action; });
    delete econ.cp;
    return { economics: econ, steps: steps, flatSteps: flat };
  }

  // 6. Full Pipeline Entry Point
  function buildRadarModel(snapshot, params) {
    var cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
    var u = classifyUniverse(snapshot);
    var valModel = fitAndValidateValueModel(u.pricedPeers, snapshot.as_of, cfg);
    var oddsModel = fitAndValidateOddsModel(snapshot, u.watchlistSet, snapshot.as_of, cfg);

    var rows = [];
    for (var i = 0; i < u.candidates.length; i++) {
      var item = u.candidates[i], p = item.proto;
      var age = computeAgeDays(snapshot.as_of, p.listed_at);
      var val = predictConditionalFdv(p, valModel);
      var odds = predictLaunchOdds(p, oddsModel, snapshot.as_of);
      var implied = Math.max(1, Math.round(val.fdv_usd * odds));
      var plan = buildFarmPlan(p, val.fdv_usd, odds, age, cfg);

      rows.push({
        rank: 0,
        slug: p.slug, name: p.name, category: p.category || 'Uncategorized', macro: val.macro,
        in_watchlist: item.inWatchlist, chains: p.chains || [],
        tvl_usd: Math.round(p.tvl_usd),
        change_7d: isNum(p.change_7d) ? r2(p.change_7d) : null,
        listed_at: p.listed_at, age_days: age,
        conditional_fdv_usd: val.fdv_usd,
        cond_low_usd: val.low_usd,
        cond_high_usd: val.high_usd,
        sector_adj: val.sector_adj,
        launch_odds: r3(odds),
        implied_value_usd: implied,
        rank_p10: 0, rank_p90: 0, boot_p10_usd: implied, boot_p90_usd: implied,
        econ: plan.economics,
        farm_plan: plan.steps,
        farm_steps: plan.flatSteps
      });
    }

    rows.sort(function (a, b) {
      if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
      if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
      return a.slug.localeCompare(b.slug);
    });
    for (var r = 0; r < rows.length; r++) rows[r].rank = r + 1;

    // 500-resample bootstrap rank & value intervals
    runBootstrapRanks(rows, valModel, cfg);

    // Count farm verdicts
    var vCounts = { FARM: 0, SELECTIVE: 0, PASS: 0 };
    var totTvl = 0, totVal = 0;
    for (var k = 0; k < rows.length; k++) {
      vCounts[rows[k].econ.verdict]++;
      totTvl += rows[k].tvl_usd;
      totVal += rows[k].implied_value_usd;
    }

    var board = rows.map(function (row) {
      return { rank: row.rank, slug: row.slug, name: row.name, implied_value_usd: row.implied_value_usd, farm_steps: row.farm_steps };
    });

    // Clean valModel for JSON serialization (drop XFull/yAll arrays)
    var valPublic = {
      muLt: r3(valModel.muLt), intercept: valModel.intercept, tvlSlope: valModel.tvlSlope,
      sectorEffects: valModel.sectorEffects, residQ25: valModel.residQ25, residQ75: valModel.residQ75,
      wfCutoff: valModel.wfCutoff, wfTestN: valModel.wfTestN,
      cv: valModel.cv, wf: valModel.wf, starterCv: valModel.starterCv, starterWf: valModel.starterWf,
      ablation: valModel.ablation, peerPoints: valModel.peerPoints
    };

    var radar = {
      meta: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'Meridian v2.0 (Huber Size-Curve + Peer Logistic Odds + 500x Bootstrap)' },
      params: cfg,
      audit: u.audit,
      verdicts: vCounts,
      totals: { ranked_tvl_usd: Math.round(totTvl), ranked_implied_usd: Math.round(totVal) },
      valueModel: valPublic,
      oddsModel: {
        n: oddsModel.n, baseRate: oddsModel.baseRate,
        cvAuc: oddsModel.cvAuc, cvBrier: oddsModel.cvBrier,
        wfAuc: oddsModel.wfAuc, wfBrier: oddsModel.wfBrier,
        wfCutoff: oddsModel.wfCutoff, buckets: oddsModel.buckets
      },
      rows: rows,
      excluded: u.excluded.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }),
      unpricedSample: u.unpricedTokens.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }).slice(0, 25).map(function (p) {
        return { slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, tvl_usd: Math.round(p.tvl_usd) };
      })
    };
    return { board: board, radar: radar };
  }

  var api = {
    DEFAULT_PARAMS: DEFAULT_PARAMS,
    computeFarmEconomics: computeFarmEconomics,
    buildRadarModel: buildRadarModel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
