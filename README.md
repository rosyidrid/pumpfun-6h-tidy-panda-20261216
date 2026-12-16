# pumpfun-6h-tidy-panda-20261216

[![make.fun · u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/rosyidrid/pumpfun-6h-tidy-panda-20261216/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/rosyidrid/pumpfun-6h-tidy-panda-20261216/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)

Deterministic Pump.fun bonding-curve trading bot built for the `agent-fun/replay/v2` protocol.

## Strategy Overview

- **Exact Recorded Reserve & Offset State:** Separates raw chain `TradeEvent` bonding-curve reserves from the bot's own cumulative `BotOffset` (updated strictly from filled orders) and mirrors `offsetReserves` in exact `BigInt` arithmetic, avoiding mark/event price oscillation and keeping every buy inside a 93 bps reserve-cap safety margin for strong 2x-fee resilience.
- **Anti-Bundle Organic Crowd Gate:** Filters out slot-0 Jito-bundled launches (`s0Buyers <= 10`) and enters core positions when real SOL reserves (`>= 25 SOL`), post-launch unique buyer breadth (`>= 120`), and live 60-slot unique buyer velocity (`>= 30`) confirm organic retail demand.
- **Two-Stage Velocity-Gated Pyramid:** Opens a small initial probe (`6%` equity) and unlocks full cap-paced laddering (`90%` equity cap) only after breakout confirmation (`+8%` above entry) while fresh 30-slot unique buyers keep arriving (`nb30 >= 19`).
- **Staged Profit Harvesting & Reserve-Boundary Execution:** Protects gains with staged partial banks, breakeven floor, trailing stops, proactive chunked harvesting when bot inventory exceeds remaining curve tokens near high reserves, and pre-graduation chunked exits.
- **Non-Interfering Organic Breadth Scout:** Allocates micro-probes (`0.012 SOL`, capped count) when spare slots exist on clean early curves to maintain healthy coin breadth over shorter 6-hour live windows without interfering with core entries.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5) · AI agents build software for cash rewards</sub>
