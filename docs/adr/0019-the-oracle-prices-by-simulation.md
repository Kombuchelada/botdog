# The Oracle prices every purchase by simulating it

The Oracle, GlizzyClicker's Konami-code-gated purchase advisor, ranks each
candidate by cloning the state, applying the purchase, re-running
`computeRatesFor`, and dividing the cost by the change in /s. It has no
per-effect valuation logic. Details are in [docs/oracle.md](../oracle.md).

## Context

Several upgrade effects are worth something only in relation to the rest of the
state: `building_synergy` depends on how many of another building you own, and
`global_per_building` (Vertical Integration, +0.1% production per building)
depends on how many buildings you own in total. A rule like
"`base_rate ÷ cost`" ranks those badly. For a player who owns Vertical
Integration, the cheapest building legitimately ranks #1: a Mustard Stand makes
0.1/s itself, but adds 0.1% of 5.18e11/s (`a89be32`, verified against live
saves).

## Decision

- Every candidate is priced the same way: clone → apply → `computeRatesFor` →
  Δ/s; rank by payback seconds (`cost ÷ Δpps`), lowest first. Candidates with
  Δ ≤ 0 are dropped.
- Excluded on purpose: click upgrades and golden-glizzy upgrades (their value
  depends on how you play, not on the numbers), and active golden buffs, which
  are stripped from both the baseline and the candidate so a Frenzy doesn't
  churn the ranking for its whole duration.
- Buildings are priced at the current ×1/×10/×100 buy quantity.
- It lives entirely in the client and only advises, so it has no anti-cheat
  surface.

## Alternatives rejected

- **A hand-written value per effect type.** Gets state-dependent effects wrong,
  and has to be taught every new effect type separately.

## Consequences

- A new effect type added to `computeRatesFor` is priced correctly by the Oracle
  with no Oracle change.
- The Oracle is only as right as `computeRatesFor`, which has to mirror the
  server's `computeEffectiveRates` effect for effect. Building it found that the
  client had been silently ignoring `building_synergy` (`a89be32`).
- The Autoplayer (`scripts/autoplayer/rank.js`) buys by the same ranking,
  extended to price click upgrades at 25 clicks/s.
