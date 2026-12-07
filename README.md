# makefun-token-radar-20261207

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/arifhidayat65/makefun-token-radar-20261207/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/arifhidayat65/makefun-token-radar-20261207/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A comps-calibrated token launch radar. It reads the sealed DefiLlama snapshot, finds every protocol that records no token and is not a wrapped, staked, bridged or CEX product (198 protocols, including all 40 watchlist members), and prices each one from the snapshot's own token-recording protocols: category market-cap/TVL multiples, winsorized and shrunk toward the global median, applied to TVL with a 0.94 exponent and adjusted for 7-day momentum, time tracked without a token, and chain breadth. Each row carries a comp-spread value range, a 0–100 radar score, and a six-step farm plan with test size, core size, cadence, cost and exit rule. The dashboard renders offline with search, category/tier/TVL/watchlist filters, sortable columns, a log–log value map, category calibration, and a detail view with the full valuation bridge for every protocol.

Implied value is a model estimate of what a launch could be worth if the record stayed as it is — not a prediction that a token will launch, and not financial advice.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

Writes `out/board.json` (198 ranked rows), `out/dashboard/` (static page plus generated `data.js`), `out/screenshots/`, and `out/dossier.json` via `vendor/makefun-board.ts`. Node 22.18+ standard library only; no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
