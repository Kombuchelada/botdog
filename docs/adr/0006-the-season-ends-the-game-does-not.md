# The competition ends on New Year's; GlizzyClicker doesn't

The Year of the Glizzy is a season that ends at 2027-01-01 00:00 Pacific
(`season.js`). Every competition surface freezes there; GlizzyClicker reads the
lifetime log and keeps paying for glizzies eaten in 2027 and beyond.

## Context

The project is named after a year, and the year ends. The leaderboards, the
dashboard, the charts, `/stats` and the digest need a final answer that later
logging can't move. But GlizzyClicker's bonuses come from real eating (Big
Eater, streak bonuses), and a game that stopped crediting new glizzies on
January 1 would stop being playable the way it was designed.

Before the season existed, nearly everything counted back from "today": current
streaks, heatmap windows, timelines, per-day averages and the `/numbers` pace.
In 2027 those would drift into empty weeks and zeroed streaks
([#25](https://github.com/Kombuchelada/botdog/pull/25), `c5decd5`).

## Decision

- `SEASON_END` in `season.js` is the one finish line. `season.js` imports
  nothing so `database.js` can bind it into its statements.
- The season-scoped statements keep the plain names (`getAllEventsStmt`,
  `getLeaderboardStmt`, `getTotalHotdogsStmt`, `getUserTotalStmt`), because the
  competition is what nearly everything reads. They return only rows logged
  before the end. GlizzyClicker reads the renamed `getLifetime*` statements
  (`f43447d`).
- There is deliberately no season *start*: glizzies logged before 2026 have always
  counted.
- Anything that counts back from "today" on a competition surface reads
  `seasonNow()`, which is the real clock until the end and then pins to the
  season's last instant. `getCurrentStreak` takes the clock as an argument so
  the game can pass the real one (`c5decd5`).
- The heatmaps cap at 53 weeks so the whole season fits (Sun 2025-12-28 through
  Sat 2027-01-02).
- `/hotdog` keeps logging after the season. Its reply reads lifetime totals,
  identical during the season and afterwards the number that still moves, and
  adds a line with the user's final 2026 count so nobody thinks they moved the
  frozen standings (`84d4462`).
- After the end, the front page becomes a memorial that leads with the result
  (`704065f`), and the finale runs once ([0007](0007-the-finale-runs-once.md)).

## Alternatives rejected

- **Stop accepting `/hotdog` after the season.** It would end GlizzyClicker's
  real-stats bonuses with it, and logging is a habit the group would have to
  break for no gain.
- **Keep every surface live and add a "2026" filter.** Every leaderboard and
  chart would need the filter, and the default view would quietly stop being
  the competition everyone remembers.

## Consequences

- Choosing between a plain statement and a `getLifetime*` one is choosing
  between the competition and the game. A new competition surface reads the
  plain one; a new game feature reads lifetime.
- A competition surface that reads `new Date()` instead of `seasonNow()` drifts
  after New Year's, silently.
- `SEASON_END_OVERRIDE` moves the finish line for local previews of the
  post-season site. It must never be set in prod.
- Pinned by `test/season.test.js`.
