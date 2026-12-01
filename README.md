# btc-race-4h-20261201

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/chnasa/btc-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/chnasa/btc-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A dip-and-grind swing bot for make.fun's BTC scalp race on 1-minute bars: it trades Coinbase Wrapped BTC (cbBTC) against USDC with $1,000 of paper money, one $100 slice per bar at most. It buys real dips (3-bar return below −16 bps) and builds into steady grind-ups (new 60-bar high while the 60-bar return is above +80 bps), sells one slice per bar at a defined +50 bps take-profit, and stops buying — and sells out — when the 60-bar return falls below −150 bps (crash brake). When its trade pace lags the 20-trades-per-240-bars schedule it loosens entries and exits (dip −11 bps, grind +60 bps, take-profit +25 bps, time stop 90 bars) while the 60-bar return stays above −100 bps, so a quiet race window still reaches the 20-trade guardrail. Full design, sweep, and checklist in BUILD.md.

## Run it

```sh
node main.ts
```

## Verified results

Measured with the kit's official harness (`node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process`), on the exact `main.ts` in this commit (SHA-256 `dd62cab2302aedbf0a3929bd1d774197c90ddc8220e39957fcf66180c10aacd6`):

| Window | Net PnL | Trades | $/trade | Max DD | PnL at 2x fees | Rejected |
|---|---:|---:|---:|---:|---:|---:|
| Dev, 1,440 bars, 30 Nov 10:00 UTC → 1 Dec 10:00 UTC (BTC +2.90%) | **+$18.663** | 138 | +$0.135 | 0.904% | +$12.927 (69% of base) | 0 |
| Falling slice, 240 bars idx 378 (BTC −2.06%) | −$7.521 | 21 | −$0.358 | 0.752% | −$8.554 | 0 |
| Best slice, 240 bars idx 581 (BTC +2.88%) | +$6.405 | 32 | +$0.200 | 0.345% | +$5.038 | 0 |

Buy-and-hold loses about −$20.60 on the falling slice, so the bot loses far less there by sitting mostly in cash (exposure 21%). Dev guardrails met (138 trades ≥ 20, drawdown ≤ 25%). Determinism: two separate `grade-local` runs give the identical action log (`a2bcf8caa6555ffc7b0f79bf7406c1d247634acc4a34154f256fa58d3d4571ea`) and result hash; each grade itself runs the bot twice with byte-identical logs.

Trade-count guardrail, stated plainly: across all rolling 240-bar windows of the dev data, 77.7% reach the 20-trade guardrail (median 22 trades, median PnL +$0.29) — up from ~30% (median 15) before the pace-aware rework; see BUILD.md §9 for the sweep and the rejected variants. The remaining risk is the single realisation of the live 4h window: about 22% of rolling windows still fall under 20 trades.

---

<sub>Entered on [make.fun](https://make.fun/?ref=gtbx7haj&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
