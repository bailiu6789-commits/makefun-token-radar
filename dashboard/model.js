// Meridian Token Launch Radar — Valuation, Classification & Farm-Plan Engine
// Shared by Node main.ts and the browser dashboard (zero hardcoded protocol names).
(function (root) {
  'use strict';

  var DAY_MS = 86400000;
  var DEFAULT_PARAMS = {
    priorWeight: 6, winFloor: 0.04, winCap: 1.50,
    minMultiple: 0.08, maxMultiple: 0.75, multipleScale: 1.0,
    growthWeight: 0.45, growthFloor: -50, growthCap: 100,
    maturityFloor: 0.68, maturityPeak: 1.16, maturityLongRun: 0.94, unknownAgeMult: 0.88,
    breadthWeight: 0.06, airdropSharePct: 7.5
  };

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
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function fmtGas(n) { return n >= 1 ? '$' + Math.round(n) : '$' + n.toFixed(2); }

  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var p = (sorted.length - 1) * q, b = Math.floor(p);
    return sorted[b + 1] !== undefined ? sorted[b] + (p - b) * (sorted[b + 1] - sorted[b]) : sorted[b];
  }

  function computeAgeDays(asOf, listedAt) {
    if (!listedAt || !asOf) return null;
    var a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listedAt + 'T00:00:00Z');
    return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
  }

  // Separate live-token protocols, genuine pre-token candidates (covering 100% of watchlist), and derivatives
  function classifyUniverse(snapshot) {
    var wlSet = {}, wl = snapshot.watchlist || [];
    for (var i = 0; i < wl.length; i++) wlSet[wl[i]] = 1;

    var liveTokens = [], liveSlugs = [], untok = [];
    for (var j = 0; j < snapshot.protocols.length; j++) {
      var p = snapshot.protocols[j];
      if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) {
        liveTokens.push(p); liveSlugs.push(p.slug);
      } else untok.push(p);
    }

    var candidates = [], excluded = [], byReason = {};
    for (var k = 0; k < untok.length; k++) {
      var u = untok[k], inWl = !!wlSet[u.slug], reason = null;
      if (!inWl) {
        if (u.category && EXCLUDED_CATS[u.category]) reason = 'derivative_category';
        else if (EXCH_RE.test(u.name)) reason = 'exchange_product';
        else if (WRAP_RE.test(u.name)) reason = 'wrapped_or_staked';
        else if (VER_RE.test(u.name)) reason = 'versioned_product';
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

    return {
      watchlistSet: wlSet, liveTokens: liveTokens, candidates: candidates, excluded: excluded,
      audit: {
        total_snapshot: snapshot.protocols.length, live_tokens: liveTokens.length,
        untokenized_total: untok.length, excluded_derivatives: excluded.length,
        excluded_by_reason: byReason, ranked_pre_token: candidates.length,
        watchlist_count: wl.length, early_count: candidates.length - wl.length
      }
    };
  }

  // Empirical calibration of MCap/TVL multiples via log-space Empirical Bayes shrinkage
  function calibrateMultiples(liveTokens, params) {
    var cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
    var allR = [], groups = {};
    for (var i = 0; i < liveTokens.length; i++) {
      var p = liveTokens[i];
      if (isNum(p.mcap_usd) && p.mcap_usd > 0 && isNum(p.tvl_usd) && p.tvl_usd > 0) {
        var raw = p.mcap_usd / p.tvl_usd, win = clamp(raw, cfg.winFloor, cfg.winCap);
        allR.push(win);
        var cat = p.category || 'Uncategorized';
        if (!groups[cat]) groups[cat] = { ratios: [], comps: [] };
        groups[cat].ratios.push(win);
        groups[cat].comps.push({ slug: p.slug, name: p.name, symbol: p.symbol, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, ratio: r3(raw) });
      }
    }
    allR.sort(function (a, b) { return a - b; });
    var gMed = allR.length ? quantile(allR, 0.5) : 0.22;
    var gP25 = allR.length ? quantile(allR, 0.25) : 0.09;
    var gP75 = allR.length ? quantile(allR, 0.75) : 0.48;
    var k = cfg.priorWeight, lM = Math.log(Math.max(0.02, gMed)), l25 = Math.log(Math.max(0.02, gP25)), l75 = Math.log(Math.max(0.02, gP75));

    var byCategory = {}, names = Object.keys(groups);
    for (var c = 0; c < names.length; c++) {
      var nm = names[c], g = groups[nm], n = g.ratios.length;
      g.ratios.sort(function (a, b) { return a - b; });
      g.comps.sort(function (a, b) { return b.mcap_usd - a.mcap_usd; });
      var rMed = quantile(g.ratios, 0.5), r25 = quantile(g.ratios, 0.25), r75 = quantile(g.ratios, 0.75);
      var sh = clamp(Math.exp((n * Math.log(Math.max(0.02, rMed)) + k * lM) / (n + k)), cfg.minMultiple, cfg.maxMultiple);
      var lo = clamp(Math.exp((n * Math.log(Math.max(0.02, r25)) + k * l25) / (n + k)), cfg.minMultiple * 0.65, sh * 0.85);
      var hi = clamp(Math.exp((n * Math.log(Math.max(0.02, r75)) + k * l75) / (n + k)), sh * 1.15, cfg.maxMultiple * 1.6);
      byCategory[nm] = {
        category: nm, n: n, raw_median: r3(rMed), shrunk_multiple: r3(sh),
        low_multiple: r3(lo), high_multiple: r3(hi), depth: n >= 6 ? 'high' : (n >= 2 ? 'medium' : 'low'),
        comps: g.comps.slice(0, 4)
      };
    }
    var fbM = clamp(gMed, cfg.minMultiple, cfg.maxMultiple);
    return {
      comp_count: allR.length, global_median: r3(gMed), global_p25: r3(gP25), global_p75: r3(gP75),
      byCategory: byCategory,
      fallback: {
        category: 'Market Prior', n: 0, raw_median: r3(gMed), shrunk_multiple: r3(fbM),
        low_multiple: r3(clamp(gP25, cfg.minMultiple * 0.65, fbM)),
        high_multiple: r3(clamp(gP75, fbM, cfg.maxMultiple * 1.6)), depth: 'prior', comps: []
      }
    };
  }

  function maturityMultiplier(ageDays, cfg) {
    if (ageDays === null || ageDays === undefined) return cfg.unknownAgeMult;
    if (ageDays <= 365) return cfg.maturityFloor + (ageDays / 365) * (1.12 - cfg.maturityFloor);
    if (ageDays <= 730) return 1.12 + ((ageDays - 365) / 365) * (cfg.maturityPeak - 1.12);
    return cfg.maturityPeak - Math.min(1, (ageDays - 730) / 1095) * (cfg.maturityPeak - cfg.maturityLongRun);
  }

  function scoreProtocol(proto, cal, asOf, params) {
    var cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
    var cs = (cal.byCategory && cal.byCategory[proto.category || 'Uncategorized']) || cal.fallback;
    var age = computeAgeDays(asOf, proto.listed_at);
    var gPct = clamp(isNum(proto.change_7d) ? proto.change_7d : 0, cfg.growthFloor, cfg.growthCap);
    var gMult = 1 + (gPct / 100) * cfg.growthWeight;
    var mMult = maturityMultiplier(age, cfg);
    var bMult = 1 + Math.min(0.18, cfg.breadthWeight * Math.log(Math.max(1, (proto.chains || []).length)));
    var baseM = cs.shrunk_multiple * cfg.multipleScale;
    var eff = baseM * gMult * mMult * bMult;
    var implied = Math.max(1, Math.round(proto.tvl_usd * eff));
    var low = Math.max(1, Math.round(proto.tvl_usd * cs.low_multiple * cfg.multipleScale * gMult * mMult * bMult));
    var high = Math.max(implied, Math.round(proto.tvl_usd * cs.high_multiple * cfg.multipleScale * gMult * mMult * bMult));
    return {
      age_days: age, implied_value_usd: implied, low_value_usd: low, high_value_usd: high,
      effective_multiple: r3(eff), est_farm_yield_pct: Math.round(cfg.airdropSharePct * eff * 10) / 10,
      factors: {
        cat_multiple: r3(baseM), cat_comp_n: cs.n, cat_depth: cs.depth,
        growth_pct: Math.round(gPct * 100) / 100, growth_mult: r3(gMult),
        maturity_mult: r3(mMult), breadth_mult: r3(bMult)
      }
    };
  }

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

  function buildFarmPlan(proto, score) {
    var cp = pickChainProfile(proto.chains), tvl = proto.tvl_usd, ch = cp.optimal, name = proto.name;
    var cap = tvl >= 5e8 ? 500 : (tvl >= 1.5e8 ? 300 : (tvl >= 5e7 ? 200 : (tvl >= 1.5e7 ? 120 : 75)));
    var age = score.age_days;
    var hold = (age === null || age > 540) ? 45 : (age < 180 ? 90 : 60);
    if (isNum(proto.change_7d) && proto.change_7d > 5) hold += 15;
    var wks = Math.max(6, Math.round(hold / 7)), cat = (proto.category || '').toLowerCase();

    var core, cost2, cad, cadT = '8 min every 2 weeks';
    if (cat.indexOf('curator') >= 0 || cat.indexOf('allocator') >= 0) {
      core = 'Deposit $' + cap + ' USDC or blue-chip collateral into a flagship ' + name + ' vault on ' + ch + ' and keep vault shares in-wallet.';
      cost2 = '$' + cap + ' principal + ' + fmtGas(cp.setupGas) + ' gas (' + cp.tier + ')';
      cad = 'Rotate 15-20% into a second ' + name + ' vault or add $25 biweekly so snapshots log recurring allocator participation.';
    } else if (cat.indexOf('lend') >= 0 || cat.indexOf('cdp') >= 0 || cat.indexOf('collateral') >= 0) {
      core = 'Supply $' + cap + ' USDC or native collateral to ' + name + ' on ' + ch + ', then borrow 35-40% (health factor >2.0) to trigger lender and borrower weight.';
      cost2 = '$' + cap + ' principal + ' + fmtGas(cp.setupGas * 1.4) + ' gas + ~0.2% borrow spread';
      cad = 'Repay and re-borrow $25 every 2 weeks on ' + ch + ' to preserve active utilization across snapshot epochs.';
      cadT = '10 min every 2 weeks';
    } else if (cat.indexOf('dex') >= 0 || cat.indexOf('liquidity') >= 0) {
      core = 'Execute 2-3 swaps totaling $' + cap + ' on ' + name + ' (' + ch + '), then deploy $' + cap + ' into a tight-spread major LP pair for volume + liquidity duration.';
      cost2 = '$' + cap + ' LP capital + ~0.15% swap fees + ' + fmtGas(cp.setupGas * 1.3) + ' gas';
      cad = 'Run one $' + Math.round(cap * 0.4) + ' swap weekly and rebalance out-of-range LP ticks on ' + name + ' for multi-week trader streaks.';
      cadT = '8 min/week';
    } else if (cat.indexOf('derivative') >= 0 || cat.indexOf('perpetual') >= 0) {
      core = 'Deposit $' + cap + ' USDC margin on ' + name + ' (' + ch + ') and trade low-leverage (1-2x) hedged positions to build maker/taker volume safely.';
      cost2 = '$' + cap + ' margin + ~$' + Math.max(2, Math.round(cap * 0.006)) + ' fees + ' + fmtGas(cp.setupGas) + ' gas';
      cad = 'Place 2-3 limit maker orders weekly targeting $' + (cap * 4) + '+ cumulative volume across ' + wks + ' distinct calendar weeks.';
      cadT = '15 min/week';
    } else if (cat.indexOf('rwa') >= 0) {
      core = 'Complete any required allowlist check and mint/buy $' + cap + ' of ' + name + "'s yield-bearing RWA instrument on " + ch + ', holding the receipt on-chain.';
      cost2 = '$' + cap + ' principal + ' + fmtGas(cp.setupGas) + ' gas + 0-0.1% mint spread';
      cad = 'Claim or compound RWA yield monthly and post the receipt in a supported ' + ch + ' money market if eligible for stacked points.';
      cadT = '10 min/month';
    } else if (cat.indexOf('basis') >= 0) {
      core = 'Mint or stake $' + cap + ' into ' + name + "'s basis-yield synthetic vault on " + ch + ' to earn funding APY alongside pre-token campaign weight.';
      cost2 = '$' + cap + ' principal + ' + fmtGas(cp.setupGas) + ' gas';
      cad = 'Review funding rates weekly and restake accrued yield tokens on ' + ch + ' while funding stays positive.';
      cadT = '8 min/week';
    } else if (cat.indexOf('prediction') >= 0) {
      core = 'Fund $' + cap + ' USDC on ' + name + ' (' + ch + ') and place balanced limit orders across 3+ liquid markets to log organic volume.';
      cost2 = '$' + cap + ' capital + ~$' + Math.max(2, Math.round(cap * 0.015)) + ' spread + ' + fmtGas(cp.setupGas) + ' gas';
      cad = 'Place 2-3 resolved market positions per week across distinct categories on ' + name + ' to maximize active-week metrics.';
      cadT = '15 min/week';
    } else if (cat.indexOf('restak') >= 0 || cat.indexOf('staking') >= 0) {
      core = 'Delegate or restake $' + cap + ' of native collateral through ' + name + ' on ' + ch + ', checking operator fees and unbonding window first.';
      cost2 = '$' + cap + ' staked collateral + ' + fmtGas(cp.setupGas) + ' gas';
      cad = 'Claim or re-delegate rewards biweekly and keep delegation active across epoch boundaries on ' + ch + '.';
      cadT = '6 min every 2 weeks';
    } else {
      core = 'Deploy $' + cap + ' into ' + name + "'s highest-TVL audited vault or pool on " + ch + ' and keep an active balance rather than wash-trading.';
      cost2 = '$' + cap + ' principal + ' + fmtGas(cp.setupGas) + ' gas';
      cad = 'Execute one genuine on-chain action (top-up, harvest, or route) every 2 weeks on ' + ch + ' across snapshot windows.';
    }

    var fund = cp.optimal !== cp.primary
      ? 'Route via ' + ch + ' instead of ' + cp.primary + ' to slash gas (' + fmtGas(cp.setupGas) + ' vs $14 L1). Fund a fresh wallet with $' + cap + ' + gas.'
      : 'Fund a dedicated farming wallet on ' + ch + ' with $' + cap + ' principal plus ' + fmtGas(Math.max(cp.setupGas * 4, 2)) + ' native gas buffer.';
    var multi = cp.secondary
      ? 'Hold for ' + hold + ' days and deploy 20% ($' + Math.round(cap * 0.2) + ') on ' + name + "'s secondary chain (" + cp.secondary + ') for multi-chain bonus tiers.'
      : 'Hold continuously for ' + hold + ' days across snapshots; ' + (isNum(proto.change_7d) && proto.change_7d < -10 ? 'monitor 7d outflow (' + proto.change_7d.toFixed(1) + '%) closely.' : 'review exit if weekly TVL drops >30%.');

    var gasTot = cp.setupGas * 2 + cp.txGas * Math.max(4, Math.ceil(wks / 2));
    var steps = [
      { title: 'Isolate & Fund Wallet', action: fund, cost: fmtGas(cp.setupGas) + ' gas + $' + cap + ' capital', time: '10 min setup' },
      { title: 'Deploy Core Position', action: core, cost: cost2, time: '15 min execution' },
      { title: 'Maintain Snapshot Cadence', action: cad, cost: fmtGas(cp.txGas) + '/tx (~' + fmtGas(cp.txGas * Math.ceil(wks / 2)) + ' total)', time: cadT },
      { title: cp.secondary ? 'Multi-Chain Hold & Bonus' : 'Snapshot Hold Discipline', action: multi, cost: cp.secondary ? fmtGas(cp.setupGas) + ' bridge gas; principal stays deployed' : '$0 extra fee', time: hold + ' days (' + wks + ' wks)' },
      { title: 'Audit Yield & Dilution', action: 'Track ' + name + ' TVL ($' + (tvl / 1e6).toFixed(1) + 'M) vs est. ' + score.est_farm_yield_pct.toFixed(1) + '% campaign yield; cap exposure <=5% of portfolio.', cost: '$0 monitoring', time: '5 min/week' },
      { title: 'Verify TGE & Unwind Safely', action: 'Confirm official launch docs (DefiLlama records no token, not proof of none), claim only from verified contracts, and unwind.', cost: fmtGas(cp.setupGas) + ' exit/claim gas', time: '10 min at TGE' }
    ];
    var formatted = steps.map(function (st) {
      var s = st.title + ': ' + st.action + ' [Cost: ' + st.cost + ' | Time: ' + st.time + ']';
      return s.length > 590 ? s.slice(0, 586) + '...' : s;
    });

    return {
      summary: {
        min_capital_usd: cap, est_gas_usd: gasTot >= 1 ? Math.round(gasTot) : Math.round(gasTot * 100) / 100,
        setup_minutes: 25, weekly_minutes: 10, hold_days: hold, optimal_chain: ch, gas_tier: cp.tier
      },
      steps_detail: steps, farm_steps: formatted
    };
  }

  function buildRadarModel(snapshot, params) {
    var cfg = Object.assign({}, DEFAULT_PARAMS, params || {});
    var cls = classifyUniverse(snapshot), cal = calibrateMultiples(cls.liveTokens, cfg);
    var scored = cls.candidates.map(function (it) {
      var sc = scoreProtocol(it.proto, cal, snapshot.as_of, cfg);
      return { proto: it.proto, in_watchlist: it.inWatchlist, score: sc, farm: buildFarmPlan(it.proto, sc) };
    });
    scored.sort(function (a, b) {
      return (b.score.implied_value_usd - a.score.implied_value_usd) || (b.proto.tvl_usd - a.proto.tvl_usd) || (a.proto.slug < b.proto.slug ? -1 : 1);
    });

    var board = [], rows = [];
    for (var i = 0; i < scored.length; i++) {
      var x = scored[i], p = x.proto, s = x.score, rank = i + 1;
      var baseObj = {
        rank: rank, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, in_watchlist: x.in_watchlist,
        age_days: s.age_days, implied_value_usd: s.implied_value_usd, low_value_usd: s.low_value_usd,
        high_value_usd: s.high_value_usd, effective_multiple: s.effective_multiple,
        est_farm_yield_pct: s.est_farm_yield_pct, factors: s.factors, farm_summary: x.farm.summary
      };
      rows.push(baseObj);
      board.push(Object.assign({}, baseObj, { mcap_usd: p.mcap_usd, gecko_id: p.gecko_id, symbol: p.symbol, token_status: 'pre-token', farm_steps: x.farm.farm_steps }));
    }

    var live = cls.liveTokens.filter(function (p) { return isNum(p.mcap_usd) && p.mcap_usd > 0; })
      .sort(function (a, b) { return b.mcap_usd - a.mcap_usd; }).slice(0, 40)
      .map(function (p) {
        return { slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, ratio: p.tvl_usd > 0 ? r3(p.mcap_usd / p.tvl_usd) : null };
      });

    return {
      board: board,
      radar: {
        as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
        model_version: 'empirical-comps-v1', params: cfg, audit: cls.audit, calibration: cal,
        rows: rows, live: live,
        excluded_sample: cls.excluded.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }).slice(0, 20)
      }
    };
  }

  var api = { DEFAULT_PARAMS: DEFAULT_PARAMS, computeAgeDays: computeAgeDays, classifyUniverse: classifyUniverse, calibrateMultiples: calibrateMultiples, scoreProtocol: scoreProtocol, buildFarmPlan: buildFarmPlan, buildRadarModel: buildRadarModel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TOKEN_RADAR_MODEL = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
