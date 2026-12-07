# The finale runs once, and each step remembers that it ran

At 12:01 AM Pacific on New Year's Day, `finale.js` posts the results embed,
writes stories for the season's last partial week, then has Claude Opus 5.5
write the Year in Review. Each step records itself in `archive_state` and fails
independently of the others.

## Context

The finale happens once, on a date nobody will be watching the logs, on a
service that redeploys whenever `main` moves. Its three steps depend on three
different things that fail differently: Discord (the embed), Sonnet (the
weekly stories) and Opus (the Year in Review, which costs money per attempt).
A restart halfway through must neither post the results twice nor skip the
story, and a Discord outage must not cost the story
([#25](https://github.com/Kombuchelada/botdog/pull/25), `da62e4e`).

The weekly story job stops at the season end, so without a dedicated step the
season's last few days would never get stories.

## Decision

- A once-a-minute check (`isFinaleDue`), not a timer. `setTimeout` overflows
  past ~24.8 days, and a check survives restarts by construction.
- Each step writes its own key in `archive_state` (`finale_announced_at`,
  `finale_final_week_at`, `year_in_review_story_id`) and returns early when its
  key is set, so a restart picks up at the first step that hasn't happened.
- The Year in Review gets three attempts (`year_in_review_attempts`, counted
  before the call), then waits for a human. It costs money, and a failure that
  repeats is one a person should look at.
- Opus 5.5 rejects forced tool calls, so the review uses structured output, with
  fallbacks for classifier refusals. Its highlight picks become its photo
  carousel.
- Every finale surface — the embed, the memorial front page, the Year in
  Review's briefing — reads one pure function, `computeAwards` in `awards.js`,
  so they can't disagree about who won. Every award nets protests, ties share a
  place, and nobody wins with a zero (`e0eb631`).
- The weekly story job and the daily digest stop at the season end.

## Alternatives rejected

- **One job that does all three steps.** A failure in any step would either
  repeat the ones before it or abandon the ones after it.
- **A `setTimeout` to the finale.** Overflows at ~24.8 days and doesn't survive
  a deploy.
- **Computing the results separately in each surface.** Three copies of the
  standings logic drift, and the first visible symptom would be the embed and
  the website naming different champions.

## Consequences

- Re-running a step means clearing its `archive_state` key by hand; there is no
  admin button for the finale.
- `scripts/finale-preview.mjs` shows the embed against a real DB; `--write`
  drafts the Year in Review (~$0.25) without saving or posting.
- Pinned by `test/awards.test.js` and `test/finale.test.js`.
