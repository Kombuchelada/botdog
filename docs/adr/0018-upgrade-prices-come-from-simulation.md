# Upgrade prices come from a simulation of real players, not a guess

GlizzyClicker's second hundred upgrades (`BEYOND_UPGRADES`) are priced by
`scripts/glizzy-pacing.mjs`, which replays a real saved state forward under four
bots. New upgrades don't touch golden-glizzy frequency, duration or payout. The
math is in [docs/glizzy-pacing.md](../glizzy-pacing.md).

## Context

The first 99 upgrades were priced on a guess that nobody would ever own all of
them. One player owned 98 within two months, with an autoclicker at the
anti-cheat ceiling and a script that buys everything the moment it's
affordable. Both are allowed
([#28](https://github.com/Kombuchelada/botdog/pull/28), `ff1304e`).

Once upgrades run out, income barely grows. Buildings cost ×1.15 per unit and
add a fixed amount, so production grows roughly like `log t`. **The upgrade list
is the growth curve.** For a ladder that doesn't run away, costs must rise
faster per step than the multipliers they hand out: when they don't, each
purchase pays for the next one faster than the last. A draft with +20% globals
at ×1.12 per step was emptied in months.

Golden glizzies are most of the top player's income: ~49× base production,
measured from the half-hourly backups. That multiplier (K) is steeply sensitive
to claim cadence: 32 at a claim every 271 s, 235 at the server floor.

## Decision

- `BEYOND_UPGRADES` cost `10^(20 + 0.045·i)`, plus a steep tail of
  `0.05·(i−88)²` decades from upgrade index 88 (zero-based) on. The
  main ladder is tuned to the observed player; the tail exists because the worst
  allowed bot out-earns it ~450× by 2031.
- Tuned so the observed bot buys one every couple of weeks through 2030, and
  the worst bot the rules allow can't finish before 2040.
- **No new golden frequency or duration upgrades.** K is super-linear in both.
- **No new golden payout upgrades.** Instant grants pay idlers as much as
  clickers; three ×1.5 payout upgrades cut a 6-clicks/s human's edge over idling
  from +48% to +22%.
- Production multipliers are fine: a click pays a fixed share of /s
  ([0017](0017-click-power-scales-with-production.md)), so they scale clicking
  and idling equally.

## Alternatives rejected

- **Price by feel, like the first 99.** Emptied in two months.
- **Cheaper steps with smaller multipliers.** Any ladder whose cost ratio
  doesn't beat its multiplier ratio runs away, whatever the absolute numbers.
- **Golden upgrades, the obvious lever.** Either blows up K or erodes clicking.

## Consequences

- Re-run `scripts/glizzy-pacing.mjs` against a fresh backup before retuning any
  price, the golden table or the click line.
- `test/glizzy-beyond.test.js` pins the catalog shape, art for every icon, the
  effect-type allowlist, the click ratio, the K calibration (changing the
  golden table makes it say to re-run the pacing), and both pacing bounds.
