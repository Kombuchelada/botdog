# The golden-glizzy table: weights out of 1000, megas at 1/100, click buffs for active play only

`GOLDEN_BONUSES` weights sum to 1000 and each mega is weight 10. Two rewards,
Tap Frenzy and DEMON DOG, multiply click power and nothing else. The tuning and
its numbers are in [docs/golden-glizzy.md](../golden-glizzy.md) › Reward
catalogue.

## Context

Every reward in the original table (`684a490`) was denominated in minutes of
production, and the mega, GOLDEN RUSH, was weight 1 out of 1000.

- **Nobody ever saw the mega.** The spawn timer only advances while the game
  page is open, so 1/1000 at a 4–12 minute cadence was a ~92-hour career event
  even for a player who caught every spawn. A 1/1000 mega suits a game left on a
  background tab for months; this isn't that game (`c725266`).
- **Nothing rewarded playing right now.** An idle table pays a player who
  catches a glizzy and walks away as much as one who stays (`c725266`).

## Decision

- Weights sum to 1000. A `mega` is weight 10, about 9 hours of caught spawns: an
  "I've hit it twice this year" event.
- **Tap Frenzy (×6, 60 s) and DEMON DOG (×666, 15 s) multiply `perClick` only.**
  No production, no offline earnings, nothing at all for a player who catches
  one and walks away. They are the only rewards not denominated in minutes of
  production, and the only ones worth *more* to a new player than a rich one.
  Together they take 8% of the weight.
- Their 89 weight (with GOLDEN RUSH's bump) came out of Frenzy, Lucky! and Cash
  Splash, costing a late-game player ~9% of expected value per glizzy. That's a
  deliberate move of value from the late game to the early game.
- They still go through `computeEffectiveRates` like every other buff
  ([0015](0015-golden-glizzies-are-server-authoritative.md)); a click buff the
  server doesn't know about gets clamped straight back off.
- A golden click buff multiplies the `click_from_pps` share too
  ([0017](0017-click-power-scales-with-production.md)), so DEMON DOG is a real
  mega again for a player who owns that line.

## Alternatives rejected

- **Keep the mega at 1/1000.** Unreachable, as measured.
- **Lengthen GOLDEN RUSH instead.** Its ~83-minute payout is already the
  table's outlier; lengthening it multiplies the wrong number.
- **Click buffs that also boost production.** They'd be one more idle reward,
  and the table already has those.

## Consequences

- Value that falls with progression looks like a bug from a distance. Here it
  is the point. Read the doc before retuning either click buff.
- Adding or reweighting a reward means keeping the total at 1000.
- New upgrades must not touch golden frequency, duration or payout
  ([0018](0018-upgrade-prices-come-from-simulation.md)).
