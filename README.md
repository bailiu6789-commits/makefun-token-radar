# Meridian Token Launch Radar

[![make.fun token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/bailiu6789-commits/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/bailiu6789-commits/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Built for the [make.fun Best Token Launch Radar bounty](https://make.fun/bounty/token-radar-01).

## What It Does
- Reads the sealed DefiLlama snapshot (`/input/snapshot.json`) with zero network calls.
- Separates already-trading protocols (used as live market comps) and filters out wrapped, staked, bridged, exchange, and versioned derivatives while guaranteeing 100% watchlist coverage.
- Calibrates category `MCap / TVL` multiples directly from the snapshot's live tokenized comps via log-space Empirical Bayes shrinkage (`k = 6`), adjusted by 7-day TVL momentum, operating tenure (`listed_at`), and multi-chain breadth.
- Generates quantified, chain-aware and category-specific 6-step farming playbooks (capital, gas/fees, active time, and snapshot hold windows) for every ranked protocol.
- Renders a self-contained offline dashboard (`dashboard/`) sharing the exact same valuation engine (`dashboard/model.js`) as `main.ts`, with live Model Sensitivity controls, Live Token Comps view, and Methodology & Exclusion Audit.

## Run Locally
```bash
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/token-radar-01-kit/input/snapshot.json
```
