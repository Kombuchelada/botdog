# GlizzyClicker's bonuses are cached in-process, not moved to another service

GlizzyClicker shares the bot's event loop, so game requests must be cheap.
`computeBonuses` is cached per user, keyed on a trigger-maintained version of
the hot dog log plus the Pacific date. The game stays in the same service.

## Context

A player's bonuses derive from their whole hot dog log. Computed fresh, that was
~65 ms on every save (every 5 s per player), every load and every golden claim.
On 2026-10-03 those requests backed up the one event loop for 8–17 seconds. A
`/hotdog` caught behind them missed Discord's 3-second deadline
([0009](0009-the-bot-is-http-only.md)), was saved anyway, and Discord told the
user it hadn't responded. The retry double-counted Randy's 4 glizzies.

## Decision

- `computeBonuses` results are cached per user in a `Map`
  ([#30](https://github.com/Kombuchelada/botdog/pull/30), `ef33a17`).
- The cache is dropped whenever its stamp changes. The stamp is
  `hotdog_events_version`, a counter SQLite triggers bump on any insert, update
  or delete of `hotdog_events`, plus the Pacific date (bonuses like "yesterday"
  change at midnight with no new row).
- Invalidation lives in SQLite triggers so it doesn't depend on which code path
  wrote the row: `/hotdog`, `/protest`, the admin panel, or raw SQL.
- Callers get their own copy; the cached object is shared.
- Warm save ≈1 ms, cold ≈7 ms; the game leaderboard went from 96 ms to ~1 ms.

## Alternatives rejected

- **Move GlizzyClicker to a separate Railway service.** The SQLite volume
  attaches to one service only, so a second service would need its own database
  or network access to this one.
- **Invalidate from the JavaScript write paths.** Any path that forgot to
  invalidate would pay a bonus for deleted or protested glizzies, and a phantom
  bonus throws nothing.

## Consequences

- If stalls come back, the next step is a worker thread in the same service,
  not a second service.
- Separately, `/hotdog` asks before logging the same amount twice within two
  minutes (`hotdog-guard.js`, [#29](https://github.com/Kombuchelada/botdog/pull/29)),
  because a slow reply can still cause a retry.
- Pinned by `test/glizzy-bonus-cache.test.js`, which writes through raw SQL on
  purpose.
