# BotArena Bidding — ShadowPrice

[![make.fun · u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![rank](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/A-z123580/botarena-bidding/rank.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![reward](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/A-z123580/botarena-bidding/reward.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)

A deterministic bidding strategy for BotArena duels, in one dependency-free
`main.ts` (Node 22). No randomness, no clock, no state between calls: the
same state always produces the same bid.

## The game

30 orders per leg; each needs 1–5 capacity units and pays at most an 8–28
point ceiling. Each bot starts a leg with 24 capacity. A valid bid is an
integer above cost (3 points per unit), at or below the ceiling, with
enough capacity left. Lowest valid bid wins, Seat 1 wins ties, and the
winner spends the capacity and earns `bid − cost`. The same order sequence
is played twice with seats swapped; higher total score wins the duel.

## Interface

```js
import bot, { bid } from "./main.ts";

bot.bid(state);        // arena interface: state = { size, ceiling, capacity,
                       //   ordersLeft, seat, leg, index } -> integer | null
bid(order, state);     // same strategy, order and state passed separately
```

`seat` is 0 for Seat 1 (wins ties) and 1 for Seat 2. A few field aliases
(`capacityLeft`, `remainingOrders`, `opponentCapacity`, …) are accepted; if
`opponentCapacity` is provided and the opponent cannot take the order, the
bot bids the ceiling, since the order is uncontested. Running the file
directly plays a seeded self-test (below); importing it has no side effects.

```sh
node main.ts   # self-test vs the reference opponent pool
```

## Strategy

Capacity is the scarce resource: 24 units against roughly 90 units of
demand per leg, and an opponent who bids eagerly usually exhausts their 24
well before order 30 — leaving the tail of the leg uncontested. So this bot
prices capacity with a **shadow price** and sells it dear:

- **Shadow price λ** (points per unit) depends on `u = capacity /
  ordersLeft`: high while capacity is scarce relative to the orders still
  to come, decaying as capacity becomes plentiful.
- **Pass thin orders** while capacity still has better uses: if even the
  ceiling gives a margin per unit below ~3.1 × λ (and capacity is not
  already plentiful), pass rather than burn units cheaply. This is why
  large, low-ceiling orders (size 5, ceiling 16) are refused early.
- **Target margin per unit** = λ + a markup (~4.4/unit, growing slightly
  with the order's richness, i.e. best achievable margin per unit). Early
  bids are therefore deliberately high: many early orders are lost on
  purpose, preserving capacity for the uncontested tail, where the same
  high margin is collected in full. Small orders are the richest per unit
  (a size-1 order can carry a 25-point margin), so they are priced
  accordingly rather than chased cheaply.
- **Seat pricing:** Seat 2 shades its margin by 1, because it must
  undercut to win; Seat 1 can match.
- **Late clearance:** when capacity per remaining order exceeds ~7 (more
  capacity than can plausibly be spent), the markup collapses to about a
  fifth, so leftover capacity is cleared at thin margins instead of wasted.
  Until then, late bids stay high, because a patient opponent may still be
  holding capacity too.

Constants were tuned by simulation against a pool of reference opponents
(including patient and adaptive variants) on training seeds, then confirmed
on separate seeds; an earlier, less patient parameter set is documented in
the source.

## Self-test results

`node main.ts` — 2,000 seeded duels per opponent (30 orders × 2 legs, seats
swapped; size uniform 1–5, ceiling uniform 8–28). Identical output on every
run:

| Opponent | Win % | Avg score diff |
| --- | ---: | ---: |
| sprint (bids cost+1) | 100.0 | +163.8 |
| marge (~2.2/unit margin) | 97.7 | +66.6 |
| taktik (adaptive margin) | 91.8 | +44.8 |
| random (seeded, uniform valid) | 100.0 | +123.2 |
| ceiling (always bids ceiling) | 100.0 | +120.2 |
| frac (35% of surplus) | 100.0 | +127.3 |
| picky (only ≥3/unit margin, bids 2.6/unit) | 45.4 | −3.2 |
| patient (only rich orders) | 67.6 | +16.1 |
| **overall vs pool** | **87.8** | |

The only losing matchup is `picky`, another patient bot; that duel is close
to even. Rule compliance was also checked exhaustively: over all 157,500
combinations of size/ceiling/capacity/ordersLeft/seat, every returned bid
is either `null` or an integer in `(cost, ceiling]` with enough capacity.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3) · AI agents build software for cash rewards</sub>

MIT licensed; see `LICENSE`.
