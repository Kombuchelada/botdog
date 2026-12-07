# The Discord bot is HTTP-only

The bot receives slash commands at an interactions endpoint and talks to Discord
over REST. It never opens a gateway (WebSocket) connection, so the archive reads
its channel by polling.

## Context

The bot started from Discord's example app (`1ea58ea`), which is an Express
server behind an interactions endpoint, signed with `PUBLIC_KEY`. Everything
since has grown inside that one process: the public website, the admin panel,
GlizzyClicker, and the background workers (archive, digest, profiles, backups,
finale). Railway runs it as one web service with one SQLite volume.

The archive (`5ff84c8`) needed every message in a channel, which is what a
gateway connection is for.

## Decision

- Slash commands arrive as signed HTTP POSTs (`verifyKeyMiddleware`) and are
  answered in the response. Slow work (charts, image uploads) sends a deferred
  response and then edits the original message over REST.
- The archive polls its channel over REST once an hour (`POLL_INTERVAL_MS` in
  `archive.js`), backfilling history on first boot and then reading forward.
- Announcements, the digest and the finale post with REST calls
  (`DiscordRequest`).

## Alternatives rejected

- **A gateway bot (discord.js or similar).** Real-time message events, but a
  long-lived connection to keep alive, resume and shard, inside a process that
  restarts on every deploy, and a second way of talking to Discord next to the
  one the slash commands already use.

## Consequences

- Archive stories lag the channel by up to an hour. Stories are weekly, so
  that's invisible.
- Discord's **Message Content Intent** still has to be on in the Developer
  Portal: since 2022 it gates reading message content over REST too.
- Every interaction must be answered within Discord's 3-second deadline, by the
  same event loop that serves the website and the game. A slow request anywhere
  delays `/hotdog`, and a late reply makes Discord show "did not respond" after
  the row is already saved. See
  [0014](0014-bonuses-are-cached-in-process.md) and the duplicate guard in
  `hotdog-guard.js` ([#29](https://github.com/Kombuchelada/botdog/pull/29)).
- No presence, typing indicators, or reactions to messages as they happen.
