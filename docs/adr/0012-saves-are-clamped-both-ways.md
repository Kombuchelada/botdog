# GlizzyClicker saves are clamped from above and below, and stale ones are dropped

The server is the authority on a player's bank. `validateAndClampSave` caps a
save at what the previous state could have earned, raises it to at least what
the buildings passively produced, and drops a save built on an older snapshot
(`save_seq`).

## Context

The client runs the game loop and saves every 5 seconds, plus a `sendBeacon`
on hide and unload. The server can't trust what it receives in either
direction:

- **Too much.** A cheater can claim any bank or any number of buildings. The
  anti-cheat ceiling came with the game: earnings are capped by a budget of
  clicks (at most 25 per second, `MAX_CLICKS_PER_SECOND`) plus production over
  the elapsed time.
- **Too little.** Players were losing progress (`7e31247`). A backgrounded phone
  freezes the page's timers, so on wake it reports a bank that misses the
  production its buildings made meanwhile. A suspended tab can also flush a
  queued save built on a snapshot from an hour ago, and a second tab can save
  over the first; either wrote older state over newer.

## Decision

- **Ceiling.** The earnings budget uses the *previous* state's production
  rates, never the claimed end state. Otherwise a cheater could claim N
  buildings and collect their production in the same save.
- **Floor.** Whatever the client claims, the player is credited with the
  passive production accrued since `last_seen_at`.
- **`save_seq`.** Every server-side write bumps `state.save_seq`, and the client
  echoes back the seq it last received. A payload with an older seq is dropped
  outright, the server returns current state, and the client resyncs. A dropped
  save doesn't touch `last_seen_at`, so the idle window it was late for isn't
  swallowed.
- The client applies the same rule to responses: `adoptServerState` ignores a
  response older than the one it already adopted (`a67df39`), so an autosave
  echo landing after a golden claim can't wipe the new buff.
- The budget covers the save's whole window, not just its end: see
  [0015](0015-golden-glizzies-are-server-authoritative.md).

## Alternatives rejected

- **Trust the client.** It's a leaderboard game with real-stats bonuses; a
  console one-liner would top it.
- **Budget from the claimed end state.** Pays for buildings in the same save
  that bought them.
- **Last write wins.** That's the bug: a stale tab or a queued save silently
  rolls a player back.

## Consequences

- A save that claims too much is clamped silently, not rejected; the client
  adopts the canonical state from the response.
- `writeStateToDb` bumps `save_seq` on every write. Anything that writes game
  state (golden claims, offline credit) must go through it, or the client's next
  save can overwrite the change.
- The floor and the ceiling want opposite ends of the save window. Taking the
  wrong end on the floor credits production that never happened.
