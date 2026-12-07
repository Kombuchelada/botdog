# Click power scales with production

The `click_from_pps` upgrade line (Hands-On Management → The Glizzy Touch) adds
a share of the player's own per-second production to every click, 10% of /s in
total. The share sits outside the click multipliers and inside golden click
buffs.

## Context

The game is named after clicking, and past the mid-game clicking had stopped
being part of it. Every `click_mult` and `click_per_building` upgrade multiplies
a base of 1: a fixed number racing an exponential one. A player deep enough to
own a Dyson Grill had a click worth a rounding error against their own /s, and
the whole click ladder read as a trap (`56b2b12`).

## Decision

- Four upgrades add a share of `perSecond` to each click, totalling 10% of /s.
  The number is tuned, not round: a human mashing ~10 clicks/s roughly doubles
  their income while playing and gains nothing while idle. The anti-cheat
  ceiling is 25 clicks/s, so an autoclicker gets at most ~2.5× production.
  Clicking supplements idle play; it must not replace it.
- **Outside the click multipliers.** Stacking the ×1.3M click ladder on "10% of
  your production" would make one tap worth days.
- **Inside golden click buffs.** Those are the only mash-right-now rewards, and
  without this DEMON DOG would be the one buff that gets weaker the richer you
  are ([0016](0016-golden-reward-table.md)).
- A golden buff also multiplies the `click_per_building` term, the same rule
  stated once.
- The client's `computeRatesFor` mirrors it. Production now has to be known
  before click power.

## Alternatives rejected

- **Bigger click multipliers.** Still a fixed base racing an exponential; they
  only move the point where clicking stops mattering.
- **Inside the click multipliers.** One tap worth days of production.
- **Outside golden buffs too.** DEMON DOG fades into a decoration for exactly
  the players this line exists for.

## Consequences

- A new player with no buildings has no share to multiply, so the early game is
  unchanged.
- Production multipliers can't erode clicking's edge, because a click pays a
  fixed share of /s. That's why new upgrades are free to multiply production
  ([0018](0018-upgrade-prices-come-from-simulation.md)).
- Pinned by `test/glizzy-click.test.js`: the share is exact, additive across
  rungs, outside the click multipliers, inside a golden buff, and absent from a
  save that owns none of the line.
- Three new 32×32 emoji icons came with it (🖐️ 🧑‍🍳 🤲); the fourth rung reuses ✨.
