# A day is worth what it nets

Anything that reads hot dog events by day uses the day's net total, protests
included. Streaks, bonuses, records and awards never read raw positive rows.

## Context

A protest (`/protest`) is a free-floating negative row in `hotdog_events`,
filed at protest time. It doesn't retract the submission it disputes, and
nothing links the two. So any consumer that reads only positive rows still sees
a meal the group argued away, and the result looks exactly like a real one.
Nothing throws. Three places got it wrong, each found separately:

- **Streaks.** A protest marked its day as active and sustained streaks, and a
  day netting to zero counted as an eating day. It affected 3 of 26 users on
  production data (`7e31247`).
- **GlizzyClicker bonuses.** `computeBonuses` filtered to `amount > 0`. Log 5
  glizzies at 7 AM, have the meal protested away that evening, and the next day you
  collected Big Eater (×100 click) plus Breakfast Boon on glizzies that didn't
  happen (`a7887bb`).
- **The single-sitting record.** `/stats` read a raw `MAX(amount)`, so a fully
  protested submission held Single Sesh Sausage Supremacy permanently
  (`a7887bb`). The dashboard's front-page "Biggest single" (`buildOverview` in
  `dashboard.js`) reduced raw rows the same way, and Tilor's protested-away 75
  headlined the site after `/stats` was already fixed (`13bac73`).

## Decision

- `buildUserDatesMap` counts a day only when its net is positive.
- `computeBonuses` nets the day, and the time-of-day boons are gated on that net
  being positive. A partial protest keeps the boon: nothing says *which* glizzy
  was disputed, so a day that still stands at 5 is still a breakfast.
- `cappedSittings` in `stats.js` (exported) caps every sitting by its Pacific
  day's net, with a later-timestamp tie-break. Both single-sitting records and
  the front page go through it.
- There is deliberately no `MAX(amount)` statement in `database.js`. The two
  that existed were deleted rather than left unused: a raw row maximum is the
  record before protests, and leaving it exported leaves the wrong answer in
  reach.
- Every year-end award nets protests the same way
  ([0007](0007-the-finale-runs-once.md)).

## Alternatives rejected

- **Link each protest to the events it cancels.** The correct fix, but
  `/protest` takes an amount, not an event, so it's a schema change and a
  command change, not a patch. Not done.
- **Fix each consumer as it's found.** That's how the third bug shipped after
  the second was fixed. The rule is stated once, here and in the shared
  helpers.

## Consequences

- A protest filed the *next* day lands on that day, so yesterday's inflated
  total stands for one more bonus cycle before it corrects. Only protest
  attribution would fix that.
- "Active days" is narrower than "days with a row": a day netting to zero isn't
  an eating day.
- A new per-day or per-sitting stat must go through `buildUserDatesMap` or
  `cappedSittings`, or it reintroduces the bug.
- Pinned by `test/protest-accounting.test.js`.
