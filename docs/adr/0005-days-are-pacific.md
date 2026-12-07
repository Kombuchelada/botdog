# A day is a Pacific day, everywhere

Every "day" in the project — streaks, daily totals, heatmap cells, the digest,
GlizzyClicker's daily bonuses, the season's end — is a calendar day in
`America/Los_Angeles`, never a UTC day.

## Context

The group lives on the US west coast, and hot dogs are eaten in the evening. A
UTC day ends at 4 or 5 PM Pacific, so a dinner and the lunch before it land on
different UTC dates, and a late-night glizzy counts toward tomorrow. Streaks were
the first thing to break (`d2e3110`, "use pacific time for streak"), then
timestamps and heatmaps (`56046a1`).

SQLite stores `CURRENT_TIMESTAMP` as UTC without a zone marker, so a raw
`timestamp` string is easy to bucket by its leading `YYYY-MM-DD`, which is the
UTC date and wrong for about a third of the day.

## Decision

- Timestamps are stored in UTC. `parseUtcTimestamp` in `stats.js` reads them;
  `toPacificDateKey` turns an instant into the Pacific date that buckets it, and
  `pacificHour` gives the Pacific hour for time-of-day features.
- Everything that groups by day goes through those helpers: leaderboards,
  streaks, charts, the dashboard, `/numbers`, the digest (9 AM PT), the bonus
  cache key, the awards, and the season boundary (2027-01-01 00:00 Pacific,
  [0006](0006-the-season-ends-the-game-does-not.md)).
- Text sent to Claude is pre-converted too: `claude.js` formats every timestamp
  as `"YYYY-MM-DD HH:MM Pacific"` (`toPacificDateTimeString`) and the prompts
  say day boundaries are Pacific midnight, so the model doesn't do its own
  timezone math and split one evening into two days.

## Alternatives rejected

- **UTC days.** Simpler and DST-free, and wrong for every evening meal.
- **Each viewer's local timezone.** A streak or a "most in a day" record has to
  mean the same thing to everyone in the group, and the server renders most of
  it (Discord PNGs, the digest) with no viewer to ask.
- **Storing Pacific timestamps.** It would lose the instant across DST changes
  and break anything that compares against `Date.now()`.

## Consequences

- A `substr(timestamp, 1, 10)` or `toISOString().slice(0, 10)` anywhere is a
  bug. Use `toPacificDateKey`.
- The two `Intl.DateTimeFormat`s are built once and reused; building one per
  call was measurable on hot paths ([#30](https://github.com/Kombuchelada/botdog/pull/30)).
- Backup retention is the deliberate exception: it keeps the first snapshot of
  each *UTC* day ([0004](0004-backups-live-in-object-storage.md)), because it
  is about storage, not about eating.
