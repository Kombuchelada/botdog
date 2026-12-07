# Runbook

How to run the Year of the Glizzy locally, how it deploys, and the
maintainer's operational recipes. Every environment variable is described in
[`.env.example`](../.env.example); the modules are mapped in the
[README](../README.md#module-map).

## Running locally

```bash
# Install without postinstall: it runs `npm run register`, which pushes the
# slash-command list to Discord (a 401 without real creds, a live change with
# them). --ignore-scripts also skips the native modules' own install, so
# rebuild those.
npm ci --ignore-scripts
npm rebuild better-sqlite3 sharp @napi-rs/canvas

cp .env.example .env    # dummy Discord creds, DB_PATH=./hotdog-data.db
node app.js             # http://localhost:3000/

npm test                # node:test, scratch DB_PATH per suite, ~1 s
```

Without a `.env`, the same boot as one line:

```bash
DB_PATH=./hotdog-data.db ADMIN_PASSWORD=devpassword \
  PUBLIC_KEY=dummy DISCORD_TOKEN=dummy APP_ID=dummy node app.js
```

- **The database.** `DB_PATH` defaults to `/database/data.db`, the Railway
  volume, so set it locally. `hotdog-data.db` is a snapshot of production the
  maintainer downloads from `/admin/backup` and gunzips into the repo root;
  `*.db` and `*.db.bak` are gitignored, so it never gets committed.
- **Dev-bypass login.** With `DISCORD_CLIENT_SECRET` unset, `/oauth/login`
  short-circuits and logs you in as the most recent `hotdog_events` user, so
  GlizzyClicker is playable end to end without a Discord round-trip.
- **What stays off.** With Spaces, `ANTHROPIC_API_KEY` and the channel ids
  blank, the archive worker, backups, avatar mirror and digest don't run. Keep
  it that way: a local backup with real Spaces keys writes to the real bucket.
- **Previewing the end of the season.** `SEASON_END_OVERRIDE=<ISO timestamp>`
  moves the season's end so the memorial front page, frozen stats and finale
  can be seen now. `DB_PATH=./hotdog-data.db node scripts/finale-preview.mjs`
  prints the results embed and the Year in Review briefing; `--write` also
  drafts the Year in Review (one real Claude Opus 5.5 call, about $0.25)
  without saving or posting it. Never set the override in prod.
- **Golden glizzies on demand.** `GLIZZY_TEST_MODE=1` spawns one every 6–14 s
  and drops the claim floor (`docs/golden-glizzy.md` › Local testing). Never
  in prod.

## Deployment (Railway)

- **A push to `main` is the deploy.** Railway auto-deploys from `main`; other
  branches deploy nothing.
- **Every deploy re-registers the slash commands.** `postinstall` runs
  `npm run register`, which re-publishes the command list in `commands.js` to
  Discord.
- **Deploys launch `node app.js` directly, never `npm start`.**
  `railway.json` pins `startCommand`. Nixpacks' default (`npm run start`) puts
  npm at PID 1, and npm dies on SIGTERM (status 143, a crash alert) without
  forwarding it, so `app.js`'s SIGTERM handler never ran and the orphaned app
  served until SIGKILL. To check locally, SIGTERM the top-level PID only: a
  terminal hides the bug by signalling the whole process group.
- **`drainingSeconds: 30`** (also `railway.json`). Railway's default grace
  between SIGTERM and SIGKILL is 0 s. The 20 s force-exit failsafe in `app.js`
  has to stay below it.
- **Node 22.** `NIXPACKS_NODE_VERSION=22` on Railway and `engines.node` in
  `package.json`. `better-sqlite3` is pinned to `^12.x` because `^8.x` has no
  Node 22 prebuilds; v12 returns integer columns as `Number`, not `BigInt`.
- **Variables** are set on the one Railway service; `.env.example` lists them
  all with where each comes from. `NPM_CONFIG_OMIT=dev` plus an empty
  `NPM_CONFIG_PRODUCTION` only silence npm's deprecation warning in the build.
- **Hosting.** Railway Hobby plan: SQLite on a Railway volume, which attaches
  to one service only. Object storage is DO Spaces (`sfo3`) with its CDN.

## Discord Developer Portal (one-time)

- **Bot › Privileged Gateway Intents › Message Content Intent: on.** The
  archive reads channel messages over REST, and Discord has required this
  intent even for REST reads since 2022. The bot is HTTP-only (an
  interactions endpoint, no gateway connection).
- **General Information › Interactions Endpoint URL:**
  `${PUBLIC_BASE_URL}/interactions`.
- **OAuth2 › General › Redirects:** add `${PUBLIC_BASE_URL}/oauth/callback`.
  The game asks for the `identify` scope only.
- Where `DISCORD_TOKEN`, `APP_ID`, `PUBLIC_KEY` and `DISCORD_CLIENT_SECRET`
  come from is in `.env.example`.

## Operations

### Database backups

- **Cadence.** Boot + 30 s, then every 30 minutes, plus **Back up now** at
  `/admin/backup`. Each run uploads `backups/db-{ISO}.db.gz` and overwrites
  `backups/latest.db.gz`, then prunes: every snapshot is kept for 7 days, then
  the first of each UTC day forever (`backup.js`, `docs/adr/0004`).
- **They're private.** Download one from the list at `/admin/backup` (streamed
  through the app, behind admin auth) or from the DigitalOcean console. They
  have no public URL.
- **Restore.** Download the snapshot, gunzip it, `mv` it over
  `/database/data.db` from a Railway shell, and restart the service.
- **Making old backups private.** Snapshots uploaded before 2026-09 were
  public-read. `/admin/backup` › **Make all backups private** flips their
  ACLs; it doesn't reach the CDN's copies, so follow it with a CDN purge of
  `backups/*` in the DigitalOcean dashboard.

### Archive

- **Reset.** `/admin/archive` › **Reset archive (DB + Spaces) and
  re-backfill**: destructive but bounded. It wipes the `attachments/` prefix in
  Spaces and the four `archive_*` tables, then starts a fresh tick, which
  re-ingests the channel's whole history. The re-backfill announces nothing:
  announcements wait for `backfill_stories_complete_at`.
- **Retry stories.** `/admin/archive` › **Retry story generation** clears
  `backfill_stories_complete_at` so the worker rebuilds. Weeks that already
  have stories are skipped; only gaps are re-processed.
- **Refresh profiles.** `/admin/archive` › **Refresh profiles now** pulls every
  known user's Discord name and avatar. The daily worker does the same.
  Avatars start as the Discord CDN URL set at OAuth login; the worker replaces
  it with a copy mirrored to Spaces (`avatars/`). Both work; the mirror is
  more durable.

### Digest

The daily digest posts once per Pacific day at or after 9 AM PT, and stops at
the season's end. `/admin/archive` › **Send digest now** bypasses the 9 AM
gate.

### Finale

Runs once, at 12:01 AM Pacific on 2027-01-01 (`finale.js`): results embed,
the last partial week's stories, then the Year in Review. Each step records
itself in `archive_state`, so a restart can't double-post. The Year in Review
gets three attempts, then waits for a human. Preview it beforehand with
`scripts/finale-preview.mjs` (see Running locally).
