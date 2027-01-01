# 🌭 Year of the Glizzy

> What started as a single `/hotdog` slash command has become a multi-surface
> hot-dog-tracking platform with a Discord bot, a public dashboard at
> [yearoftheglizzy.com](https://yearoftheglizzy.com), an auto-curated story
> archive, and an idle game whose bonuses are powered by your real eating
> habits.

This repo holds the whole stack: bot, web app, admin tools, game, and the
glue that ties them together.

## What it does

### Discord bot

| Command | What it does |
|---|---|
| `/hotdog amount:N` | Logs `N` hot dogs to your name. Crossing milestones (10/25/50/100/250/500/1000 lifetime, 5/10/15/20 in one sitting, 3/7/14/30/60/100/365-day streaks) triggers an inline celebration in the response. |
| `/protest user amount` | Calls out another user for a bad submission. Requires a second to confirm. Inserts a negative-amount event. |
| `/leaderboard*`, `/stats` | Text leaderboards for total, streak, single-day, single-sitting, active-streak. |
| `/chart heatmap [user]` | GitHub-style calendar of daily activity (colorblind-safe plasma palette). |
| `/chart timeline [user]` | Cumulative consumption over time. |
| `/chart leaderboard [limit]` | Top-N horizontal bar chart with avatars. |
| `/chart card [user]` | Single-user stat card: avatar, totals, streaks, mini-heatmap. |
| `/chart when [user]` | When-do-dogs-get-eaten heatmap (day-of-week × hour-of-day). |
| `/glizzy leaderboard \| me \| play` | GlizzyClicker (idle game) stats and link. |

All `/chart` subcommands render real PNGs server-side and post them as
attachments — no third-party chart service.

### Public website

- **`/`** — server-wide overview: hero number, cumulative timeline,
  leaderboard, top-10 cumulative comparison, "when dogs get eaten" heatmap,
  full-year activity heatmap, GlizzyClicker leaderboard.
- **`/users`** — searchable list of every user with avatar.
- **`/user/:id`** — per-user dashboard with personal timeline, heatmap,
  when-chart, and recent submissions.
- **`/compare?ids=a,b,c`** — N-user comparison page with stacked timelines
  and side-by-side stat cards.
- **`/numbers`** — "Hot Dogs by the Numbers": a magazine-scroll page of what
  the group's glizzies add up to (`docs/by-the-numbers.md`).
- **`/archive`** — magazine-style feed of curated stories (see below).
- **`/archive/:id`** — permalink with proper Open Graph tags so iMessage /
  Slack / Twitter unfurls show a real preview.

### Auto-curated story archive

The bot polls a designated channel, downloads every attachment to DO Spaces
(HEIC→JPEG transcoding included so iPhone photos work cross-browser), groups
messages into weekly windows, and asks Claude Sonnet 4.6 to identify
"significant events" worth turning into short magazine-style stories.

- Backfills the entire channel history on first boot.
- Weekly job afterwards.
- Per-window idempotency check — windows that already have a story are
  skipped on retries.
- Posts a rich Discord embed when a new story publishes (after the initial
  backfill completes, so the channel isn't carpet-bombed).
- Multi-image carousel display with prev/next buttons, dot indicators,
  and inline `<video>` for clips.
- Tag filter chips on `/archive?tag=foo` — Claude assigns 2–3 tags per story.
- Admin can edit / hide / regenerate stories via `/admin/archive`.

### GlizzyClicker

A Cookie-Clicker-style idle game at `/game` (Discord OAuth required).
What makes it different: **every bonus is derived from your real hot dog
stats in Discord**.

- **Big Eater** (×100 click): eat >4 dogs yesterday IRL.
- **Breakfast Boon** (Mustard Stand +500%): eat a dog before 8 AM PT.
- **Night Owl** (Glizzy Cart +500%): eat a dog after 10 PM PT.
- **Streak** (+2% / day, **uncapped**): maintain a 3+ day eating streak.
- **Centurion / Half-Grand / Glizzy Pope** (+100% / +250% / +500% global):
  permanent at 100 / 500 / 1,000 lifetime dogs.

12 buildings, about 200 upgrades priced by simulation to last past 2030
(`docs/glizzy-pacing.md`), ×1/×10/×100 buying, offline production credited
server-side with no idle cap, and server-authoritative anti-cheat that clamps
clicks to a plausible rate and rejects purchases the player couldn't have
afforded. Golden glizzies spawn now and then for timed buffs and instant
grants (`docs/golden-glizzy.md`). Pixel art by PixelLab
(`docs/clicker-art.md`). A leaderboard at `/game/leaderboard`, with an in-page
peek (🏆 button or `L`) that keeps the game running. The Konami code unlocks
the Oracle, a purchase optimizer (`docs/oracle.md`). Numbers scale through
K/M/B/T/Qa/Qi/Sx/Sp/Oc/No/Dc with a scientific-notation fallback.

### The season

The Year of the Glizzy is a competition that ends at 2027-01-01 00:00 Pacific
(`season.js`). Leaderboards, the dashboard, charts, `/stats` and the digest
count only what was logged before then; GlizzyClicker reads lifetime totals
and keeps paying bonuses forever. At 12:01 AM on New Year's Day the finale
posts the results, the last week's stories and a Claude-written Year in
Review, and the front page becomes a memorial.

### Admin panel

Cookie-protected `/admin` with:

- **Hot dog events**: view/edit/delete/create. **Split** turns a single
  multi-dog submission into N rows (preserves user, timestamps staggered 1s
  apart). Works for negative protests too.
- **Archive stories**: edit title/body/tags/hero, hide, regenerate from
  source messages, "retry story generation" for missed windows, full reset
  (DB + Spaces).
- **Daily digest**: manual "send now" button bypassing the 9 AM gate.
- **User profiles**: refresh avatars from Discord.
- **Backups**: status + manual snapshot trigger.

### Daily digest

Posts a Discord embed each morning at 9 AM Pacific with yesterday's eaters,
totals, and active streaks.

### Database backups

Hot-safe SQLite snapshots every 30 minutes, compressed with gzip and uploaded
privately to DO Spaces under `backups/db-{ISO}.db.gz` plus an always-current
`backups/latest.db.gz`, then pruned by the retention policy in
[ADR-0004](./docs/adr/0004-backups-live-in-object-storage.md).

## Architecture

```
                ┌─────────────┐
                │   Discord   │
                └──┬────────┬─┘
                   │        │
       POST /interactions   │ REST polling
                   │        │
       ┌───────────▼────────▼───────────┐         ┌──────────────────┐
       │           Express app          │◄────────│ Browser (web UI) │
       │   (Node.js, single process)    │         └──────────────────┘
       │                                │
       │  ├─ /interactions  (slash cmds)│
       │  ├─ /api/* (read-only JSON)    │
       │  ├─ /admin/* (cookie auth)     │
       │  ├─ /oauth/* (Discord OAuth)   │
       │  ├─ /game, /game/leaderboard   │         ┌──────────────────┐
       │  ├─ /api/game/* (save/state)   │────────►│   DO Spaces      │
       │  └─ /, /users, /archive, etc.  │  put    │ (attachments,    │
       │                                │         │  avatars,        │
       │  Background workers:           │         │  db backups)     │
       │  • Hourly archive poll/ingest  │         └──────────────────┘
       │  • Weekly Claude story job     │
       │  • Daily digest (9 AM PT)      │         ┌──────────────────┐
       │  • Daily profile refresh       │────────►│  Anthropic API   │
       │  • DB backup every 30 min      │  POST   │  (Sonnet 4.6,    │
       │  • New Year's finale (once)    │         │   Opus 5.5)      │
       │                                │         └──────────────────┘
       │  ┌──────────────────────────┐  │
       │  │ SQLite (better-sqlite3)  │  │
       │  │ /database/data.db        │  │
       │  └──────────────────────────┘  │
       └────────────────────────────────┘
                       │
                Hosted on Railway
```

Everything runs in one Node.js process. SQLite (better-sqlite3) lives on a
Railway volume. Object storage (attachments, avatars, DB backups) is DO
Spaces with CDN.

## Module map

The server is flat ES modules, one per concern; `app.js` is the entry point.

### Server

| Path | Purpose |
|---|---|
| `app.js` | Entry point. Wires the routers, starts the background workers, and shuts down gracefully on SIGTERM (with a 20 s force-exit failsafe; `docs/runbook.md` › Deployment (Railway)). |
| `database.js` | The single `better-sqlite3` connection, every `CREATE TABLE IF NOT EXISTS` migration, and every prepared statement. Path is `process.env.DB_PATH \|\| "/database/data.db"`. |
| `interactions.js` | Discord slash-command dispatcher (`/hotdog`, `/protest`, `/leaderboard*`, `/stats`, `/chart`, `/glizzy`) on `POST /interactions`. |
| `commands.js` | Slash-command definitions; `npm run register` pushes them to Discord. |
| `utils.js` | `DiscordRequest`, `uploadInteractionAttachment` (multipart), `editOriginalInteractionMessage`, `InstallGlobalCommands`. |
| `api.js` | Read-only JSON endpoints (`/api/hotdog-totals`, etc.) for external consumers. |
| `stats.js` | Pure aggregation helpers reused by charts, dashboard and game: `buildUserDatesMap`, `getCurrentStreak` (takes the clock as an argument), `cappedSittings`, `toPacificDateKey`, `parseUtcTimestamp`, and the leaderboards. |
| `nav.js` | Shared site header, `renderNav(activeKey)`, used by `dashboard.js` and `game.js`. Collapses to a toggle panel below Tailwind's `md`. |
| `charts.js` | Server-rendered PNG charts via `@napi-rs/canvas` + Chart.js: heatmap, timeline, leaderboard, stat card, when-heatmap. Uses the bundled Inter font. |
| `dashboard.js` | The public website, server-rendered HTML with Tailwind and Chart.js from CDNs: `/`, `/users`, `/user/:id`, `/compare`, `/archive`, `/archive/:id`. The front page becomes the season's memorial once it's over. |
| `numbers.js` | "Hot Dogs by the Numbers" at `/numbers`. Every stat derives from the Average Glizzy (`GLOSSARY.md`) × `hotdog_events`, and every constant carries a cited source for its section's "show your work" panel. Trailing-28-day Pace with a projection fan; milestone ladders auto-upgrade up to ~15k glizzies; health stats are collective-only (per-user rates never leave the server). GSAP ScrollTrigger + Chart.js. See `docs/by-the-numbers.md`. |
| `admin.js` | Cookie-protected `/admin/*`: edit/split/delete hot dog events, manage archive stories, backups, retry/reset the archive, refresh profiles, send the digest. |
| `archive.js` | Channel poller, Spaces uploader and Claude story curator, on a 1-hour `setInterval` (`POLL_INTERVAL_MS`). Backfills the channel's history on first boot, then polls forward. The weekly story job, the daily digest dispatch and the daily profile refresh run from the same tick. |
| `claude.js` | Anthropic SDK wrapper. `proposeStories({messages, attachmentsByMessageId, periodStart, periodEnd})` calls Sonnet 4.6 with a forced tool call (`publish_stories`) for structured output; images are resized with sharp and sent base64 (no URL fetches to rate-limit), HEIC→JPEG via `heic-convert`. Timestamps go to Claude as `"YYYY-MM-DD HH:MM Pacific"` strings. `writeYearInReview` is the finale's Claude Opus 5.5 call. |
| `digest.js` | Daily digest: once per Pacific day at or after 9 AM PT, an embed with yesterday's totals, top eaters and active streaks. |
| `profiles.js` | Discord avatar mirror. A daily worker refreshes everyone in `hotdog_events`; an OAuth login mirrors that user. Resized to 256×256 PNG and uploaded to `avatars/{user_id}-{hash}.png` in Spaces. |
| `do-spaces.js` | S3 client for DO Spaces (signs with the region taken from the endpoint; bucket-as-subdomain, `forcePathStyle: false`). `uploadObject` uploads public-read and returns the CDN URL (attachments, avatars). `uploadPrivateObject` is for what mustn't be public, the DB backups, with `no-store` caching; `getObject` reads one back with the bucket's credentials. `listObjects`/`deleteObjects` for backup pruning, `makeObjectPrivate`, and `deletePrefix` for bulk cleanup. |
| `backup.js` | Hot-safe SQLite snapshot via `db.backup()`, gzip level 9, uploaded privately as `backups/db-{ISO}.db.gz` and `backups/latest.db.gz` every 30 minutes and from the admin button. `selectExpired` is the pure retention decision and `pruneBackups` applies it after each successful upload; `isBackupKey` keeps the admin download route to backup keys. See `docs/adr/0004-backups-live-in-object-storage.md`. |
| `oauth.js` | Discord OAuth2 (`identify` scope only) with an HMAC-signed cookie session, for GlizzyClicker. Dev-bypass mode when `DISCORD_CLIENT_SECRET` is unset. |
| `glizzy.js` | GlizzyClicker game logic. Static `BUILDINGS`, `UPGRADES` (the second hundred are `BEYOND_UPGRADES`, `docs/glizzy-pacing.md`), `ALL_BONUSES`. `computeBonuses(userId)` derives active modifiers from real hot dog stats, cached per user. `computeEffectiveRates` turns a state into /s and /click. `validateAndClampSave` is the server-authoritative anti-cheat and anti-regression check (`save_seq`). `loadGameForUser` credits offline production itself. `GOLDEN_BONUSES` + `claimGoldenGlizzy(userId)` is the golden-glizzy reward roll: timed buffs live in `state.golden_effects`; weights sum to 1000 and each mega is weight 10 (1/100). See `docs/golden-glizzy.md`. |
| `game.js` | GlizzyClicker UI: a self-contained page with a vanilla JS game loop, saves every 5 s plus `sendBeacon` on hide/unload, and ×1/×10/×100 buying. Pixel art (hero mascot, golden glizzy, building icons, emoji icon set) comes from `assets/clicker/manifest.json`, served at `/game/art/*`, with the hand-drawn SVGs and raw emoji as per-surface fallbacks (`docs/clicker-art.md`). Golden glizzies spawn client-side and claim via `POST /api/game/golden`. Public leaderboard at `/game/leaderboard` plus an in-page peek (🏆 button / `L`) fed by `/api/game/leaderboard`. Hosts the Oracle, the Konami-code purchase optimizer (`docs/oracle.md`), and the read-only `window.__glizzy` hook the Autoplayer reads. |
| `season.js` | The season's end, 2027-01-01 00:00 Pacific: `SEASON_END`, `isSeasonOver()`, and `seasonNow()` (the real clock, pinned to the season's last instant once it's over). Imports nothing, so `database.js` can bind it into the season-scoped statements. |
| `awards.js` | `computeAwards(events)`, pure: final standings (ties share a place), the year-end awards, group totals. Every award nets protests. The one source the finale's embed, the memorial and the Year in Review read. |
| `finale.js` | What happens once at 12:01 AM Pacific on New Year's Day: results embed, the last partial week's stories, the Year in Review. `buildResults()` also feeds the memorial front page. |
| `trophies.js` | Trophy roles: `computeAwards`' places and awards as Discord roles (Champion, Podium, Top 10 by rank, a tag per other award), created and handed out from `/admin/archive` once the season is over. Rerunnable (`docs/runbook.md` › Trophy roles). |
| `hotdog-guard.js` | `findRecentDuplicate`: a `/hotdog` with the same amount within 2 minutes of the user's last log asks first (ephemeral "Log N more" / "No") instead of inserting. The confirm button carries the previous row's id, so it's single-use. |
| `achievements.js` | One-off pop-ups appended to `/hotdog` replies when a user crosses a milestone (10/25/…/1000 lifetime, 5/10/15/20 in one sitting, 3/7/14/30/60/100/365-day streak). |

### Schema

All in `database.js`, additive `CREATE TABLE IF NOT EXISTS`; one-shot column
additions check `PRAGMA table_info` first, so they're idempotent.

| Table | Holds |
|---|---|
| `hotdog_events` | The original counter, one row per log. Negative amounts are valid: they're protests. |
| `hotdog_totals` (view) | Per-user sums of the above. |
| `archive_messages`, `archive_attachments`, `archive_stories`, `archive_state` | The archive. `archive_stories.tags` (`TEXT DEFAULT '[]'`) was added by an ALTER; `archive_state` is also where the finale records each step. |
| `user_profiles` | Discord identity and avatar URL cache. |
| `glizzy_game` | GlizzyClicker state as JSON, with `lifetime_glizzies` pulled out for the leaderboard index. |

### Scripts and other paths

| Path | Purpose |
|---|---|
| `scripts/finale-preview.mjs` | Previews the finale against a real DB without posting; `--write` drafts the Year in Review (`docs/runbook.md`). |
| `scripts/glizzy-pacing.mjs`, `scripts/lib/glizzy-pacing.mjs` | How long the upgrade catalog lasts a given player: replays a saved state under four bots (observed → worst allowed) and prints upgrades owned per New Year. The math (`goldenK` Monte Carlo, `simulate`) is in `lib/`. Run against a fresh backup before retuning prices; see `docs/glizzy-pacing.md`. |
| `scripts/install.sh` | The safe install: `npm ci` without `postinstall`'s Discord `register`, the native modules built and load-tested, the pre-push hook enabled. CI runs it too. See `docs/runbook.md`. |
| `scripts/clicker-import-art.mjs` | Imports GlizzyClicker's pixel art from a staging dir into `assets/clicker/` + `manifest.json`. Gates: exact size per kind (hero/golden 120×90, buildings 40×40, emoji 32×32; never resamples), transparent corners, content ≥20% of the canvas. Owns `EMOJI_NAMES`, the emoji → icon-name table. See `docs/clicker-art.md`. |
| `scripts/lib/pixel-art.mjs` | Image ops for art importers: flood-fill de-background, chroma key, alpha bounding box. |
| `scripts/autoplayer.mjs`, `scripts/autoplayer/` | The Autoplayer: plays GlizzyClicker through the real page in headless Playwright Chromium (25 clicks/s, every golden glizzy, buys by the Oracle's ranking extended to price click upgrades at 25/s). Live TUI (`tui.mjs`), rolling gzipped log (`logfile.mjs`), ranking (`rank.js`), systemd user service (`install-service.sh`) with ntfy pushes. See `docs/autoplayer.md`. |
| `scripts/seed-golden-demo.js` | Seeds a demo DB for showing golden glizzies locally (`docs/golden-glizzy.md` › Local testing). |
| `assets/clicker/` | GlizzyClicker's pixel art and `manifest.json`. |
| `test/` | `npm test` (inside `npm run check`): Node's built-in `node:test` over pure functions and a scratch `DB_PATH`. |
| `examples/` | The discord-example-app files this repo started from; the app doesn't load them. |
| `.railway/railway.ts` | The Railway service as code (`railway/iac`): start command, drain, domains, volume (`docs/runbook.md` › Railway settings). |
| `GLOSSARY.md` | The domain vocabulary. |
| `docs/` | Topic docs, `runbook.md`, `adr/` (decision records) and `agents/` (issue tracker, triage labels and domain docs for agents). |

## Local development

```bash
scripts/install.sh           # npm ci without registering slash commands (why: docs/runbook.md)
cp .env.example .env         # dummy creds, DB_PATH=./hotdog-data.db
node app.js                  # http://localhost:3000/
npm run check                # lint + tests; the pre-push hook and CI run the same
```

`hotdog-data.db` is a gitignored snapshot of the production DB. With
`DISCORD_CLIENT_SECRET` unset, GlizzyClicker's login is in dev-bypass mode and
signs you in as the most recently active user. The rest (where the snapshot
comes from, previewing the season's end, golden-glizzy test mode) is in
[docs/runbook.md](./docs/runbook.md); every variable is explained in
[.env.example](./.env.example).

Agents start at [AGENTS.md](./AGENTS.md). Vocabulary is in
[GLOSSARY.md](./GLOSSARY.md); decisions, and why they were made, are in
[docs/adr/](./docs/adr/).

## Tech stack

- **Node.js 22** (ESM), Express 4
- **SQLite** via better-sqlite3
- **Discord interactions** (HTTP-only, no gateway/WS)
- **Anthropic SDK** — Sonnet 4.6 for story curation
- **`@napi-rs/canvas` + Chart.js** for server-rendered PNGs
- **sharp** + **heic-convert** for image processing
- **Tailwind CSS** via CDN, Chart.js + chartjs-adapter-date-fns via CDN
- **`@aws-sdk/client-s3`** for DO Spaces (S3-compatible)
- **Inter font** bundled via `@fontsource/inter`
- **Hosted on Railway**, attachments + backups on DO Spaces (sfo3)

## Deployment

Auto-deploys from `main` to Railway, so a push to `main` ships. Deploy
settings, Discord portal setup and the operational recipes (backups, restore,
archive reset) are in [docs/runbook.md](./docs/runbook.md).

## Credits

Started from
[discord/discord-example-app](https://github.com/discord/discord-example-app)
and grew from there. The Discord OAuth flow, archive curation pipeline,
chart renderer, dashboard, admin panel, GlizzyClicker game, and everything
else was built incrementally over a few weeks of pair-programming sessions
with Claude Code.

## Support

- **Questions and ideas:** ask in [Discussions](https://github.com/Kombuchelada/kombuchelada.github.io/discussions), one forum for all my projects.
- **Bugs:** [open an issue](https://github.com/Kombuchelada/botdog/issues/new/choose).
- **No GitHub account:** [other ways to reach me](https://kombuchelada.github.io/#help).

If Year of the Glizzy is useful to you, you can [support my work on Ko-fi](https://ko-fi.com/captain_dan).

## License

MIT — see [LICENSE](./LICENSE).
