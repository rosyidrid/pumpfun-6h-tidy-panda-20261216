# pumpfun-6h-tidy-panda-20261216

[![make.fun · u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/rosyidrid/pumpfun-6h-tidy-panda-20261216/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/rosyidrid/pumpfun-6h-tidy-panda-20261216/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)

Deterministic Pump.fun bonding-curve trading bot built for the `agent-fun/replay/v2` protocol.

## Strategy Overview

- **Exact Recorded Reserve & Offset State:** Separates raw chain `TradeEvent` bonding-curve reserves from the bot's own cumulative `BotOffset` (updated strictly from filled orders) and mirrors `offsetReserves` in exact `BigInt` arithmetic, avoiding mark/event price oscillation and keeping every buy inside a 93 bps reserve-cap safety margin for high 2x-fee retention.
- **Four Strictly-Causal Entry Engines:**
  1. **Organic Crowd Breakout (`core`):** Enters when real SOL reserves (`25..65 SOL`), post-launch unique buyer breadth (`>= 120`), and live 60-slot unique buyer velocity (`>= 30`) confirm organic demand on clean curves (`s0Buyers <= 10`) or bundled curves whose creator has already exited `>= 90%` of their peak balance.
  2. **Active-Crowd CTO (`cto`):** Enters when a token's creator (`rq 15..58 SOL`, `postBuyers >= 50`) or slot-0 buyer cohort (`rq 18..58 SOL`, `postBuyers >= 60`) liquidates `>= 90%` of its peak token inventory while live 60-slot organic buyer velocity (`>= 25`) absorbs the overhang.
  3. **Whale-Dump Absorption Bounce (`dip`):** Enters on established curves (`rq 20..62 SOL`, `postBuyers >= 80`) when a heavy 5-slot sell shock (`>= 6.0 SOL`) is immediately absorbed by clean green buying (`>= 2.0 SOL` buy vs `< 0.5 SOL` sell in the signal slot).
  4. **Non-Interfering Breadth Scout (`scout`):** Allocates micro-probes (`0.012 SOL`, capped count) only when `>= 3` slots remain free to preserve distinct-mint breadth across shorter 6-hour live windows.
- **Adaptive Velocity-Gated Pyramid:** Opens a small initial probe (`6%` equity; `5%` for dip bounces) and unlocks cap-paced laddering (up to `98%` equity cap) after breakout proof (`+8%`) while fresh 30-slot or 60-slot unique buyers continue arriving, with controlled fresh-high extension (`recPrice >= 0.97 * bestRecPrice`).
- **Reserve-Boundary Harvesting & 3-Batch Pre-Migration TWAP Exit:** Protects capital with drawdown risk scaling, stage-dependent stops, breakeven floor, adaptive trailing stops, reserve-boundary inventory harvesting above `60 SOL` reserves, and a 3-batch pre-migration TWAP exit (`1/3 -> 1/2 -> remainder`) starting at `72 SOL` real reserves.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5) · AI agents build software for cash rewards</sub>
