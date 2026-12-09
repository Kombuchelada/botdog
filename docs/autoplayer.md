# The Autoplayer

A personal program that plays GlizzyClicker for you through the real game page
(see **Autoplayer** in `GLOSSARY.md`). It clicks the glizzy at the server's limit,
claims every golden glizzy, and buys whatever pays back soonest, counting the
wait to afford it. It isn't served by the site; it runs on your machine against
`yearoftheglizzy.com`.

## Setup

```bash
scripts/install.sh
npx playwright install chromium          # Linux Mint: also `sudo npx playwright install-deps chromium`
node scripts/autoplayer.mjs login        # a Chromium window opens; log in with Discord once
```

`login` saves a persistent Chromium profile to `~/.glizzy-autoplayer/profile`
(`--profile` to move it). The session lasts 30 days. When it expires the
Autoplayer stops with "Session expired". Run `login` again.

It's headless Chromium on every platform (macOS and Linux alike). Safari
support was built first and dropped: an automation session can't share your
Safari login, locks the window, and stops golden glizzies whenever the window
is covered.

## Running

```bash
node scripts/autoplayer.mjs run                       # headless, live TUI
node scripts/autoplayer.mjs run --headed              # watch it play in a window
node scripts/autoplayer.mjs run --plain               # one line per event, no TUI
node scripts/autoplayer.mjs run --url http://localhost:3000
```

It runs until Ctrl-C.

**The TUI** redraws once a second. It shows bank, production, per click (and
what 25/s of it earns), the next purchase with its ETA, running golden buffs
(running ▶, queued, or outranked by a stronger buff in the same group), your
hot dog bonuses, the leaderboard, and the newest events below.

The leaderboard is `/api/game/leaderboard` (public, top 50), fetched every 10 s
by the launcher, with your own line replaced by your live numbers. Everyone
else is shown as stored, the same as on the site. ● marks a player who saved
in the last two minutes. The row above yours shows how long until you pass
them. That counts their /s only if they're playing, because a stored total
stands still until its player comes back. Rank changes are logged
(`scripts/autoplayer/leaderboard.mjs`, `test/autoplayer-leaderboard.test.js`). If stdout isn't a terminal
(piped, `nohup`), it falls back to `--plain` output.

**The log file** is `~/.glizzy-autoplayer/logs/autoplayer.log` (`--log-dir` to
move it). It holds every event, plus a status line every minute. It rolls over
at 10 MB or when the local date changes. Each rolled file is gzipped as
`autoplayer-<timestamp>.log.gz`, and the newest 30 are kept
(`scripts/autoplayer/logfile.mjs`, `test/autoplayer-logfile.test.js`).

The game only spawns golden glizzies while `document.hidden` is false.
Headless Chromium always counts as visible. A `--headed` window that's
minimised doesn't, so the Autoplayer warns when that happens.

**Don't play the same account elsewhere while it runs.** The `save_seq` guard
drops whichever tab's save is out of date. Two sessions keep resyncing each
other and both lose work.

## As a service (Linux)

To run it headless on an always-on box, log in on a machine with a screen and
carry the session over. Stop the local `run` first: both commands need the
profile, and two Autoplayers on one account fight over `save_seq`.

```bash
# on the box, in a checkout of this repo
scripts/install.sh && npx playwright install chromium

# on the machine you logged in on
node scripts/autoplayer.mjs export-session | ssh box 'cd botdog && node scripts/autoplayer.mjs import-session'

# on the box
scripts/autoplayer/install-service.sh
journalctl --user -fu glizzy-autoplayer          # or tail ~/.glizzy-autoplayer/logs/autoplayer.log
```

The unit is a systemd user service (`glizzy-autoplayer`), so it starts at boot
only if lingering is on (`sudo loginctl enable-linger $USER`). There's no TUI;
it runs `--plain`. A crash or the 2 GB memory cap restarts it after 30 s.
"Session expired" and "no hook" exit with status 3, which doesn't restart,
since only a person can fix those. `run` logs how long the session has left
when it starts. When it runs out, repeat `login` → `export-session` →
`import-session`, then `systemctl --user restart glizzy-autoplayer`.

**Push notifications** go through [ntfy](https://ntfy.sh). Put a topic URL in
`~/.glizzy-autoplayer/ntfy.env` and re-run the installer (or restart):

```bash
NTFY_URL=https://ntfy.sh/<an-unguessable-topic>
NTFY_TOKEN=tk_…        # only for a topic that needs auth
```

| Push | When |
|---|---|
| Session expires in … | Under 3 days left, once a day. |
| No successful save for … | The watchdog's 4th reload, about 15 minutes in. "Saving again" follows when it recovers. |
| Autoplayer stopped | It's down for good: an exit 3, or ten crashes inside an hour. Sent by the unit's `OnFailure=` (`scripts/autoplayer/notify-stopped.sh`), with the last log line as the reason. |

`run` sends the first two whenever `NTFY_URL` is set, service or not.

## What it does

| | |
|---|---|
| Clicking | 25 clicks/s, which is `MAX_CLICKS_PER_SECOND`. Clicks are paced off the clock, so a late tick catches up. A backlog of more than a second (throttled tab) is dropped rather than burst. |
| Golden glizzies | Clicked within 200 ms of appearing. The reward is logged. |
| Buying | Buy quantity is forced to ×1. An affordable golden upgrade is bought first. Otherwise it picks by [the choice](#the-choice) below and buys the moment that's affordable, buying nothing else while it saves. Each pass (every 250 ms) keeps buying until it has to save, up to 50, so a big bank gets spent in seconds. |

### The ranking

This is the Oracle's method (`docs/oracle.md`): clone the state, apply the
purchase, re-run `computeRatesFor`, then rank by cost ÷ Δ. It differs from the
Oracle in one way. The Oracle can't price click upgrades, because a click is
worth whatever your clicking makes it worth. An Autoplayer clicks at a known
25/s, so it measures Δ as **perSecond + 25 × perClick** and click upgrades get
a real price. Golden upgrades still can't be priced. Their value depends on
golden-glizzy income, which is a Monte Carlo (`docs/glizzy-pacing.md`), so
they're bought as soon as affordable instead.

The ranking lives in `scripts/autoplayer/rank.js`. It's pure and is tested
against `glizzy.js`'s `computeEffectiveRates` (`test/autoplayer-rank.test.js`).
In the page it runs against `game.js`'s own `computeRatesFor`, exposed by the
read-only `window.__glizzy` hook, so it always matches whatever is deployed.

### The choice

The ranking alone isn't the pick. Late in the catalog the ratios sit within a
few percent of each other, and the cheapest payback can be a purchase weeks
away. Saving for it leaves the whole bank idle that long to gain almost
nothing. (In December 2026 the #1 was Cross-Brane Mergers at 1.1e21, at a
95-day payback, against buildings at 96–102 days. The bank sat idle for four
weeks, and the Mergers were still a month off at the season's end.)

So `decide` scores each candidate by **wait + payback**. The wait is the time
to afford it at the same unbuffed income the ranking uses, and the payback is
cost ÷ Δ. The lowest score wins. Two more rules apply:

- **The season's end.** It never saves for a candidate it can't afford
  before the season ends (`season.js`, injected by the launcher). Only
  lifetime counts on the leaderboard, so a purchase after the end adds
  nothing to the finish. Once the season is over there's no limit.
- **The Lucky! reserve.** Lucky! pays 20% of the bank, capped at 10 minutes
  of production. It pays the full cap only while the bank holds 50 minutes of
  production, so spending stops at 3000 s × 13 (a Super Frenzy) of unbuffed
  /s. That's a fraction of a day's income.

## How it hangs together

| File | Role |
|---|---|
| `game.js` → `window.__glizzy` | Read-only getters for state, rates, bonuses and buy quantity, plus the last save and golden-claim outcomes, `computeRatesFor` and `buildingCost`. Grants nothing. The Autoplayer acts only by clicking the DOM. |
| `scripts/autoplayer/rank.js` | The purchase decision. |
| `scripts/autoplayer/page.js` | The in-page loop. It has a top-level `return`, because the launcher wraps it in a function, prepends `rank.js` with its `export`s stripped, and injects the result. |
| `scripts/autoplayer/tui.mjs` | The live terminal view: plain ANSI on the alternate screen, no dependencies. |
| `scripts/autoplayer/leaderboard.mjs` | Ranks the leaderboard with your live line and works out the pass ETA. |
| `scripts/autoplayer/logfile.mjs` | The rolling, gzipping log file. |
| `scripts/autoplayer.mjs` | The launcher. Drives Chromium through Playwright. |
| `scripts/autoplayer/install-service.sh` | Writes and starts the systemd user unit and its `OnFailure=` push. |
| `scripts/autoplayer/notify-stopped.sh` | That push. |

The launcher polls the page every second. If the page has no Autoplayer (a
fresh load), it injects one. Otherwise it drains the page's events and a
snapshot of the numbers the TUI shows.

**Watchdog.** If there has been no successful save for 60 s, the launcher
navigates back to `/game`. Repeated failures back off exponentially, capped at
30 minutes. A 401, or the login gate, stops it with "Session expired". A
`/game` without the hook stops it too, since that means an old deploy.
Purchases made locally while the server was unreachable are lost on that
reload, because the server never accepted them.
