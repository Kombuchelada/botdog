# Trophy roles are awarded by hand, after the finale, from the same results

The 2026 places and awards become permanent Discord roles (`trophies.js`). They
come from `computeAwards`, like every other finale surface, but a person starts
them from `/admin/archive` once the season is over; the finale never does.

## Context

The winners wanted something that stays in Discord after the results embed
scrolls away. Discord gives a bot roles, role colours, member-list sections
(hoisted roles) and, on a boosted server, role icons; it can't give badges,
profile decorations or Nitro. Roles were built on the season's last day, after
the finale (ADR-0007) was already deployed and hours from running.

## Decision

- One role per place (👑 Glizzy Champion 2026, 🏅 Podium 2026, 🔟 Top 10 2026)
  and per other award in the results embed. Places go by the standings' rank,
  so ties share a role, including at a cutoff. Only the place roles get a
  member-list section, and only the champion's gets a colour (plasma's yellow
  end, picked out by brightness).
- An admin button, not a finale step. Roles outlive the season and sit on
  people's profiles, so a person reads the results first. It refuses before
  the season ends.
- The server is the announce channel's (`GET /channels/{id}` gives its
  `guild_id`), so no new variable.
- Rerunnable: role ids in `archive_state` (`trophy_role_ids`), reused while they
  exist; roles are placed beneath the bot's own role only when created, so a
  hand arrangement sticks.

## Alternatives rejected

- **A fourth finale step.** Changing the finale on the day it runs risks the
  embed and the Year in Review for a feature that can wait a day.
- **Linked Roles.** Each member must opt in through OAuth with
  `role_connections.write`, which the game's login doesn't request; a champion
  who never clicks Connect shows nothing.
- **Role icons.** Need a Level 2 boosted server; icons can be added to the roles
  by hand later.
- **A `GUILD_ID` variable.** One more production setting to get right, when the
  announce channel already names the server.

## Consequences

- Retracting a role is done in Discord, by deleting it or removing it from a
  member; the button never takes a role away.
- Pinned by `test/trophies.test.js`.
