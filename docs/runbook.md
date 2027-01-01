# Runbook

How to run the Year of the Glizzy locally, how it deploys, and the
maintainer's operational recipes. Every environment variable is described in
[`.env.example`](../.env.example); the modules are mapped in the
[README](../README.md#module-map).

## Running locally

```bash
# npm ci without postinstall's `npm run register` (why: AGENTS.md › Production
# belongs to the maintainer), native modules built and load-tested, pre-push
# hook enabled. Its header says how.
scripts/install.sh

cp .env.example .env    # dummy Discord creds, DB_PATH=./hotdog-data.db
node app.js             # http://localhost:3000/

npm run check           # ESLint, then node:test (scratch DB_PATH per suite, ~1 s)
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
- **Every deploy re-registers the slash commands** from `commands.js`, through
  `postinstall` (AGENTS.md › Production belongs to the maintainer).
- **`.railway/railway.ts` launches `node app.js` directly, never `npm start`,
  and drains for 30 s.** The 20 s force-exit failsafe in `app.js` stays below
  the drain. Why, and how to check it locally:
  [ADR-0010](adr/0010-deploys-launch-node-directly.md). Changing it:
  › Railway settings.
- **Node 22.** The service builds with Railpack, which takes Node from
  `engines.node` in `package.json`; the `better-sqlite3` pin that goes with it is in AGENTS.md ›
  Gotchas.
- **Variables** are set on the one Railway service; `.env.example` lists them
  all with where each comes from.
- **Hosting.** Railway Hobby plan: SQLite on a Railway volume, which attaches
  to one service only. Object storage is DO Spaces (`sfo3`) with its CDN.

## Railway settings

`.railway/railway.ts` declares the service's settings. Railway doesn't read it
on deploy; an apply stores them on the service, and the service keeps them
whatever the repo holds. First applied 2026-12-07, after which `railway.json`
(Config as Code, which Railway stops reading on 2027-01-01) was deleted.

- **Preview** (anyone, read-only): `railway link` to the project, then
  `railway config plan`. Needs `node_modules` (`scripts/install.sh`).
- **Apply** (the maintainer): first `railway config plan`, and go on only if
  its header says `variables: unmanaged` and it shows no destroy and no volume
  or domain change. Then `railway config apply`, and expect a redeploy.
- **Growing the volume** in the dashboard: raise `sizeMB` in the file to
  match before the next apply, or the plan asks to shrink it.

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
  `backups/latest.db.gz`, then prunes by the retention policy in
  [ADR-0004](adr/0004-backups-live-in-object-storage.md).
- **They're private.** Download one from the list at `/admin/backup` (streamed
  through the app, behind admin auth) or from the DigitalOcean console. They
  have no public URL.
- **Restore.**
  1. Blank `DO_SPACES_KEY` on Railway. The backup worker runs 30 s after every
     boot and would otherwise overwrite `backups/latest.db.gz` with whatever
     database the app booted with (an empty one, on a fresh volume).
  2. Download the snapshot and gunzip it.
  3. `mv` it over `/database/data.db` from a Railway shell, and restart the
     service. If the volume itself is wedged (ADR-0004 › Context), detach it,
     `railway volume add -m /database`, and upload instead with
     `railway volume files --volume <id> upload <file.db> /data.db --overwrite`;
     the file API needs a running deployment.
  4. Once the data checks out, set `DO_SPACES_KEY` again.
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

### Trophy roles

The 2026 results as Discord roles (`trophies.js`): 👑 Glizzy Champion 2026
(1st, gold), 🏅 Podium 2026 (1st–3rd) and 🔟 Top 10 2026 (1st–10th), each with
its own member-list section, plus a plain tag for every other award in the
results embed. Ties share a role. They're handed out by hand, never by the
finale: `/admin/archive` › **Trophy roles** lists who gets what (a preview
until the season ends, when the button turns on).

Before the first run, once, in Discord:

1. **Server Settings › Roles:** give the bot's role **Manage Roles**.
2. Drag the bot's role to where the trophies should sit, usually the top: the
   new roles go directly beneath it, in order, and a role ranked higher than
   the champion's would win the member-list section and the name colour.

Then press **Award trophy roles**. The server is the announce channel's, so
there's no variable to set. Running it again is safe: it reuses the roles it
made (kept in `archive_state` as `trophy_role_ids`), remakes one deleted in
Discord, and only places roles in the run that creates them, so a hand
arrangement sticks. Winners who've left the server are skipped and named in
the result. To retract a role, delete it in Discord.
