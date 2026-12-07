# Golden glizzies are rolled and enforced on the server, and never take anything back

The client only shows a golden glizzy and reports the click. The server rolls
the reward, records timed buffs in the player's state, and the anti-cheat
budget pays for them. Four rules keep that from eating rewards. The details are
in [docs/golden-glizzy.md](../golden-glizzy.md) › Server-authoritative design.

## Context

`validateAndClampSave` caps earnings at what the previous server state could
have produced ([0012](0012-saves-are-clamped-both-ways.md)), so a buff the
server didn't know about would be clamped straight back off. Golden glizzies
have been rolled on the server since they shipped (`684a490`). Every bug since
has been the server taking a reward away without saying so, and each one looked
to the player like a broken game:

- A flat 200 s claim floor rejected ~24% of claims from players who owned both
  frequency upgrades, which drop the spawn interval to 136 s: the players who
  had paid for more glizzies. The glizzy vanished and nothing happened
  (`7e31247`).
- Instant grants scaled off `perSecond`, which is 0 until the first building.
  Cash Splash and Lucky! (45% of the table) paid new players "+0 glizzies"
  (`7e31247`).
- "Newest wins" replacement assumed timed buffs never overlap. The frequency and
  duration upgrades broke that, and a ×4 Frenzy replaced a running ×13 Super
  Frenzy (`a67df39`).
- The budget asked "what are they earning *now*?" Buffs expire on a wall clock
  and saves fire every 5 s, so a save routinely covers buffed seconds and lands
  after the buff ends. It ate up to a third of the 15 s DEMON DOG and the 10 s
  GOLDEN RUSH (`c725266`).

## Decision

- **Server-authoritative.** `POST /api/game/golden` → `claimGoldenGlizzy` rolls
  the table. Instant rewards are credited directly; timed buffs go into
  `state.golden_effects`, which `computeEffectiveRates` reads and
  `validateAndClampSave` carries forward (never trusted from the client).
- **The claim floor is per player.** `goldenClaimFloorMs` derives it from the
  player's own `goldenSpawnFor` cadence, never a flat constant, so a new
  frequency upgrade stays correct automatically.
- **No reward pays zero.** Instant grants scale off `goldenBaseRate` =
  `max(perSecond, perClick, 1)`. The client toasts on failure too.
- **Buffs never downgrade.** Within a group, only the strongest *running* buff
  applies, never a product; a weaker or equal claim queues behind it
  (`starts_at`) with its full duration. Different groups stack.
- **The budget covers the save window, not the save instant.**
  `computeEffectiveRates` takes an optional `at`; `validateAndClampSave`
  evaluates both ends of the window. The ceiling takes the higher, the passive
  floor takes the lower.

## Alternatives rejected

- **Roll rewards on the client.** The anti-cheat budget would clamp them off,
  and anything client-decided is farmable.
- **A flat claim floor.** Wrong for anyone who owns a frequency upgrade, and
  wrong again for every future one.
- **Newest buff wins / buffs multiply.** The first downgrades players; the
  second compounds two ×4 Frenzies into ×16.
- **Evaluate the budget at the end of the window only.** That was the bug.
  Taking the higher end for the floor as well would credit production that never
  happened.

## Consequences

- The concession to a cheater is one save window at the higher rate after a
  buff ends, which requires earning the buff first.
- The client's `computeRatesFor` implements strongest-running-per-group too and
  must stay in step with the server.
- `GLIZZY_TEST_MODE=1` spawns glizzies every 6–14 s and drops the claim floor
  for local demos. Never set it in prod.
- Pinned by `test/glizzy-golden.test.js`: a clamp that eats a reward throws
  nothing and surfaces weeks later as "my mega didn't do anything".
