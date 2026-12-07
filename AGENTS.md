# AGENTS.md

The Year of the Glizzy (botdog) is a Discord bot, a public website and GlizzyClicker, an idle
game paid in real hot dog stats, for one friend group. It's one Node 22 Express service (ESM,
one flat module per concern) on Railway, with SQLite on a Railway volume and DO Spaces for
files and backups. `README.md` › Module map says what each file does.

## Checks

Run `npm run check` before every push, and fix what fails: ESLint (`eslint.config.mjs`), then
`npm test` (Node's built-in `node:test`, about a second). `.githooks/pre-push` runs it and refuses
the push on failure; never bypass it with `--no-verify`. CI (`.github/workflows/ci.yml`) runs the
same on every PR and push to `main`, and is the full list: when it gains a step, run that too.

ESLint can't see the client JS that `dashboard.js`, `game.js`, `numbers.js`, `admin.js` and
`nav.js` send inside template strings; check those changes in a browser. Empty `catch {}` is
allowed (the codebase's best-effort idiom).

Install and boot as `docs/runbook.md` › Running locally says.

## Deploys

Railway deploys `main` on every push, so a push to `main` is the deploy. Push `main` only when
the maintainer asks; commit, and push other branches, any time. `docs/runbook.md` › Deployment
(Railway) has the settings, and ADR-0010 why `.railway/railway.ts` launches `node app.js` directly.

## Production belongs to the maintainer

The live app is a friend group's year-long competition, and its database has one copy plus the
backups in Spaces (ADR-0004).

- Only the maintainer acts on the live Discord app or guild, Railway prod, or the real Spaces
  bucket: posting, deploying, restarting, setting variables, uploading or deleting.
- Agents never run `npm run register`: it replaces the slash commands live in Discord.
- Agents may run `railway config plan`, which only reads; `railway config apply` is the maintainer's.
- Agents never run a plain `npm install` while `.env` has real creds: `postinstall` runs
  `npm run register`. Install with `scripts/install.sh`, which skips it and still builds the native modules.
- Tests use fakes and a scratch `DB_PATH`; nothing a test runs reaches Discord, Anthropic or
  Spaces. Local runs keep the Spaces keys, `ANTHROPIC_API_KEY` and channel ids blank.
- `SEASON_END_OVERRIDE` and `GLIZZY_TEST_MODE` are local-only. Never set either in prod.
- A PR says exactly what needs a live check (a slash command, the deploy, a Discord embed), and
  the maintainer does it.

## Tests

A test earns its place by proving a behavior no other test proves.

- **One owner per contract.** Before adding a test, find the suite in `test/` that already
  reaches the behavior and add the assertion or table row there.
- **Red for the named reason.** Break the guard the test names, watch it fail, then restore the
  code. Expected values are literals, never computed from the code under test.
- **Test what production calls**, through the function the app calls. Production code has no
  export, parameter or env var only tests use. Clocks are arguments the app passes too
  (`selectExpired`, `getCurrentStreak`), so no test depends on when it runs.
- **`node:test` and `node:assert` only**; no test dependencies. A suite that touches SQLite sets
  `process.env.DB_PATH` to a temp file before its first import that reaches `database.js`,
  which opens the database on import.
- **A test that skips proves nothing.** Make the data it needs, or fail with the reason.
- **Fix a failing test at its cause**, keeping its assertions, timeouts and mocks as strong as
  you found them.

The `test-audit` skill's authoring gate is the full check.

## Commits and PRs

- Branch from `main`. Changes reach `main` through PRs, and the maintainer merges them.
- Subjects are "Area: plain sentence", the area being the feature or command (`GlizzyClicker:`,
  `Backups:`, `/hotdog:`, `Docs:`): "GlizzyClicker: no cap on offline production". The body
  says what changed and why. End with a `Co-Authored-By:` trailer for the agent.
- A PR body says what changed, how it was tested, and what couldn't be tested without
  production. It ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Docs

- `docs/adr/` records the design decisions, indexed in its `README.md`. Read the relevant one
  before changing what it covers, and add one for a new decision that's hard to undo. A
  one-line rule with no alternative worth arguing about goes in this file instead.
- `GLOSSARY.md` is the vocabulary. Name things in code, docs and issues with its terms.
- A feature with a topic doc in `docs/` (golden glizzies, pacing, the Oracle, clicker art, the
  Autoplayer, By the Numbers) keeps that doc true in the same PR. A new module gets a row in
  `README.md` › Module map, a new variable a commented line in `.env.example`, a new
  maintainer recipe a section in `docs/runbook.md`.
- Issues live in GitHub Issues via `gh` (`docs/agents/issue-tracker.md`), labelled with the
  five triage roles (`docs/agents/triage-labels.md`). `docs/agents/domain.md` says how to read
  the glossary and ADRs.

## Preferences

- Terse: no fluff, and no recap of what you just did.
- Heatmaps and charts use the `plasma` palette (purple → magenta → orange → yellow), never
  red/green: the maintainer is colorblind. The web SVG, the Discord PNG and the stat card's
  mini-heatmap all share it.
- The brand: dark slate background, accent `#ff6b35` (orange), Inter.
- Every destructive admin action asks `confirm()` first, even behind admin auth.

## Gotchas

- Heatmaps start no earlier than 2025-12-31 and span at most 53 weeks. `HEATMAP_START_ISO` and
  `HEATMAP_MAX_WEEKS` live in both `charts.js` and `dashboard.js`: change them together.
- Request handlers stay cheap, because the bot and the game share one event loop: a `/hotdog`
  stuck behind slow game requests misses Discord's 3 s deadline, saves anyway, and the retry
  double-counts (ADR-0014). `hotdog-guard.js` asks before a repeat.
- `computeRatesFor(st)` in `game.js` mirrors `computeEffectiveRates` in `glizzy.js` effect for
  effect. Add a new effect type to both, or the client shows a wrong /s until the next load.
- Game lists are patched in place, never re-`innerHTML`'d on a timer: an element replaced
  between `pointerdown` and `pointerup` fires no `click`, which ate taps on mobile. Upgrades
  rebuild only when the visible set changes, and never while `pointerHeld`.
- The sticky header and the game's balance bar are opaque (`bg-slate-950`), not
  `backdrop-blur`: a backdrop filter re-rasterizes under every click animation, which flickers
  on Safari.
- `.card { min-width: 0 }` in `dashboard.js` is load-bearing: a grid or flex item's default
  `min-width: auto` is its Chart.js canvas's current width, and Chart.js shrinks only after its
  container does, so without it a wide chart pins its card open.
- The game's leaderboard is an in-page overlay (🏆, `L`) polling `/api/game/leaderboard` every
  10 s, because leaving for `/game/leaderboard` tears down the game loop. `getLeaderboardRows`
  stays identity-free; the route adds names and avatars with `withProfiles()`. It returns the
  top 50, so the overlay appends your own line from local state when you're off the board.
- Big numbers use `fmtCompact`, never `toLocaleString`: 19-digit lifetimes broke every layout.
  Put the full value in a `title`.
- `document.scrollWidth` always reads clean, because `html` has `overflow-x: clip`. To find
  overflow, measure each element's `getBoundingClientRect().width` against its `clientWidth`,
  resizing *down* from a wide window as well as loading narrow.
- The Autoplayer reads `window.__glizzy` in `game.js`; keep its name and shape.
- `better-sqlite3` stays on `^12`: `^8` has no Node 22 prebuilds. v12 returns integer columns
  as `Number`, not `BigInt`.
