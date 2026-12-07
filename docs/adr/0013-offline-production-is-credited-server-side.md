# Offline production is credited by the server on load, with no cap

When a player opens GlizzyClicker, `loadGameForUser` credits everything their
buildings produced since `last_seen_at`, however long that was. The
welcome-back modal only displays the amount.

## Context

Two separate bugs, found months apart.

- **The client added the credit itself** (`7e31247`). The welcome-back modal
  added the offline amount to the bank when dismissed. A phone that suspended
  the tab and later flushed a save built on the pre-suspend snapshot lost the
  whole idle window, because the credit only ever existed in a client that had
  gone stale.
- **A 4-hour cap shipped with the game, unnoticed** (`7f92a12`,
  [#27](https://github.com/Kombuchelada/botdog/pull/27)). A week away paid
  exactly what an afternoon did. The only symptom was a player noticing that two
  welcome-back modals showed the same number. The cap was also applied to both
  ends of the save clamp ([0012](0012-saves-are-clamped-both-ways.md)).

## Decision

- `loadGameForUser` computes the offline amount from the stored state's rates,
  adds it to the bank and lifetime, stamps `last_seen_at`, and writes, all
  server-side. `offlineEarned` comes back only for the modal.
- There is no idle cap, in the load-time credit or in the save clamp's ceiling
  and floor.

## Alternatives rejected

- **Credit on the client.** That was the first bug: a stale client loses it.
- **Keep a cap, just a longer one.** Any cap is a number a player eventually
  hits without being told, and the game has no reason to punish being away. An
  idle game left alone is still being played.

## Consequences

- Adding the offline amount anywhere on the client too would double-credit it.
- A player who returns after months gets months of production. That's intended,
  and it's part of why upgrade prices are set by simulation
  ([0018](0018-upgrade-prices-come-from-simulation.md)).
- Pinned by `test/glizzy-offline.test.js`.
