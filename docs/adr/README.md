# Design decisions

Short records of the decisions that shape the Year of the Glizzy: the context,
what was decided, the alternatives rejected, and the consequences. Each one
cites the pull requests, commits or incidents it came from. Read the relevant
one before changing what it covers.

| # | Decision |
| --- | --- |
| [0004](0004-backups-live-in-object-storage.md) | Backups live in object storage, not on the volume they protect |
| [0005](0005-days-are-pacific.md) | A day is a Pacific day, everywhere |
| [0006](0006-the-season-ends-the-game-does-not.md) | The competition ends on New Year's; GlizzyClicker doesn't |
| [0007](0007-the-finale-runs-once.md) | The finale runs once, and each step remembers that it ran |
| [0008](0008-a-day-is-worth-what-it-nets.md) | A day is worth what it nets |
| [0009](0009-the-bot-is-http-only.md) | The Discord bot is HTTP-only |
| [0010](0010-deploys-launch-node-directly.md) | Deploys launch `node app.js` directly, with a 30-second drain (now in `.railway/railway.ts`) |
| [0011](0011-backups-are-private-objects.md) | Backups are private objects in a public-by-default bucket |
| [0012](0012-saves-are-clamped-both-ways.md) | GlizzyClicker saves are clamped from above and below, and stale ones are dropped |
| [0013](0013-offline-production-is-credited-server-side.md) | Offline production is credited by the server on load, with no cap |
| [0014](0014-bonuses-are-cached-in-process.md) | GlizzyClicker's bonuses are cached in-process, not moved to another service |
| [0015](0015-golden-glizzies-are-server-authoritative.md) | Golden glizzies are rolled and enforced on the server, and never take anything back |
| [0016](0016-golden-reward-table.md) | The golden-glizzy table: weights out of 1000, megas at 1/100, click buffs for active play only |
| [0017](0017-click-power-scales-with-production.md) | Click power scales with production |
| [0018](0018-upgrade-prices-come-from-simulation.md) | Upgrade prices come from a simulation of real players, not a guess |
| [0019](0019-the-oracle-prices-by-simulation.md) | The Oracle prices every purchase by simulating it |
| [0020](0020-pixel-art-is-manifest-driven.md) | GlizzyClicker's pixel art is manifest-driven, with a fallback per surface |
| [0021](0021-trophy-roles-are-awarded-by-hand.md) | Trophy roles are awarded by hand, after the finale, from the same results |

0001–0003 recorded GlizzyBrawl's design and were deleted with it (`3b335a2`).
Their numbers aren't reused.

To add one, take the next number and keep it short: the decision as an H1
sentence, a summary paragraph, then `## Context`, `## Decision`,
`## Alternatives rejected` and `## Consequences`. A decision earns a record when
it's hard to undo, would surprise a reader of the code, and came from a real
trade-off. A one-line rule with no alternative worth arguing about belongs in
`AGENTS.md` instead. When a decision is reversed, write a new record and mark
the old one superseded. When the feature a record covers is removed, delete the
record and note it here, as with 0001–0003.
