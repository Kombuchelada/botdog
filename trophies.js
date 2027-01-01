// Trophy roles: the 2026 results, kept on people's Discord profiles.
//
// A Discord role for each place and award in computeAwards (awards.js), so the
// roles can't disagree with the finale's embed, the memorial page or the Year
// in Review:
//
//   👑 Glizzy Champion 2026   1st, gold, its own member-list section
//   🏅 Podium 2026            1st–3rd, its own section
//   🔟 Top 10 2026            1st–10th, its own section
//   🔥 Iron Stomach 2026 …    one plain tag per remaining award
//
// Places come from the standings' rank, so ties share a role, including a tie
// at the cutoff: three people tied for 9th all hold Top 10. A person sits in the
// member list under their highest separate-section role, so the champion shows
// under Champion and 4th–10th under Top 10.
//
// It runs from the admin page (/admin/archive › Trophy roles), never on its own:
// roles are permanent and outlive the season, so a human looks at the results
// first. It refuses before the season ends, when the standings can still move.
//
// Re-running is safe. Role ids live in archive_state; a role that still exists is
// reused as it stands (renamed or recoloured by hand is fine), and one deleted
// in Discord is made again. Adding a role a member already holds is a no-op in
// Discord. Roles are placed in order directly beneath the bot's own highest role,
// only in the run that creates them, so a later hand arrangement sticks.

import { getAllEventsStmt, getArchiveState, setArchiveState } from "./database.js";
import { computeAwards } from "./awards.js";
import { isSeasonOver } from "./season.js";

export const STATE_TROPHY_ROLE_IDS = "trophy_role_ids";
export const STATE_TROPHIES_AWARDED_AT = "trophy_roles_awarded_at";

// Plasma's yellow end (the palette every chart here uses): the champion's name
// stands out by brightness, not hue alone.
const GOLD = 0xfdca26;

const PLACE_ROLES = [
  { key: "champion", name: "👑 Glizzy Champion 2026", maxRank: 1, color: GOLD },
  { key: "podium", name: "🏅 Podium 2026", maxRank: 3, color: 0 },
  { key: "top10", name: "🔟 Top 10 2026", maxRank: 10, color: 0 },
];
// computeAwards' place awards; the place roles above cover them.
const PLACE_AWARD_IDS = new Set(["champion", "second", "third"]);

/**
 * The roles to hand out, highest first, each with who gets it.
 * @param {ReturnType<typeof computeAwards>} results
 */
function planTrophyRoles({ standings, awards }) {
  const places = PLACE_ROLES.map(({ key, name, maxRank, color }) => ({
    key,
    name,
    color,
    hoist: true,
    userIds: standings.filter((row) => row.rank <= maxRank).map((row) => row.userId),
  }));
  const tags = awards
    .filter((award) => !PLACE_AWARD_IDS.has(award.id))
    .map((award) => ({
      key: award.id,
      name: `${award.emoji} ${award.name} 2026`,
      color: 0,
      hoist: false,
      userIds: award.userIds,
    }));
  return [...places, ...tags].filter((role) => role.userIds.length > 0);
}

/** The plan for the season's rows as they stand. */
export function currentTrophyPlan() {
  return planTrophyRoles(computeAwards(getAllEventsStmt.all()));
}

// ============================================================================
// Discord
// ============================================================================

const UNKNOWN_MEMBER = 10007;
const MISSING_PERMISSIONS = 50013;

function announceChannel() {
  return process.env.ARCHIVE_ANNOUNCE_CHANNEL_ID || process.env.ARCHIVE_CHANNEL_ID || null;
}

export function isTrophiesConfigured() {
  return Boolean(process.env.DISCORD_TOKEN && announceChannel());
}

// A few dozen role writes in a row run into Discord's rate limits, which
// DiscordRequest (utils.js) treats as failures; this one waits them out.
async function discord(endpoint, { method = "GET", body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://discord.com/api/v10/${endpoint}`, {
      method,
      headers: {
        Authorization: `Bot ${process.env.DISCORD_TOKEN}`,
        "Content-Type": "application/json; charset=UTF-8",
        "User-Agent": "DiscordBot (https://github.com/discord/discord-example-app, 1.0.0)",
        "X-Audit-Log-Reason": encodeURIComponent("Year of the Glizzy 2026 trophies"),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (res.status === 429 && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, (data?.retry_after ?? 1) * 1000 + 100));
      continue;
    }
    if (res.ok) return data;
    const hint = data?.code === MISSING_PERMISSIONS
      ? " — the bot needs Manage Roles, and its own role must sit above the trophy roles (Server Settings › Roles)"
      : "";
    const err = new Error(`Discord ${method} ${endpoint} → ${res.status} ${data?.message || text}${hint}`);
    err.code = data?.code;
    throw err;
  }
}

// Put the trophy roles, in plan order, directly beneath the bot's highest role.
// Roles above the bot are out of its reach, so only the ones below are
// renumbered.
async function placeRoles(guildId, orderedIds, guildRoles) {
  const me = await discord("users/@me");
  const member = await discord(`guilds/${guildId}/members/${me.id}`);
  const position = new Map(guildRoles.map((r) => [r.id, r.position]));
  const botTop = Math.max(0, ...member.roles.map((id) => position.get(id) ?? 0));
  const ours = new Set(orderedIds);
  const below = guildRoles
    .filter((r) => r.id !== guildId && !ours.has(r.id) && r.position < botTop)
    .sort((a, b) => a.position - b.position)
    .map((r) => r.id);
  const bottomUp = [...below, ...[...orderedIds].reverse()];
  await discord(`guilds/${guildId}/roles`, {
    method: "PATCH",
    body: bottomUp.map((id, i) => ({ id, position: i + 1 })),
  });
}

/**
 * Create any missing trophy roles and give every winner theirs.
 * @returns {Promise<{created: string[], granted: number, notInServer: string[]}>}
 */
export async function awardTrophyRoles(now) {
  if (!isSeasonOver(now)) {
    throw new Error("The season isn't over: trophy roles wait for the final standings.");
  }
  if (!isTrophiesConfigured()) {
    throw new Error("Need DISCORD_TOKEN and an announce channel (ARCHIVE_ANNOUNCE_CHANNEL_ID or ARCHIVE_CHANNEL_ID).");
  }
  // The server is the announce channel's: no separate setting to keep in step.
  const { guild_id: guildId } = await discord(`channels/${announceChannel()}`);
  const plan = currentTrophyPlan();

  let saved = {};
  try { saved = JSON.parse(getArchiveState(STATE_TROPHY_ROLE_IDS) || "{}"); } catch {}
  let guildRoles = await discord(`guilds/${guildId}/roles`);
  const live = new Set(guildRoles.map((r) => r.id));

  const created = [];
  for (const role of plan) {
    if (saved[role.key] && live.has(saved[role.key])) continue;
    const made = await discord(`guilds/${guildId}/roles`, {
      method: "POST",
      body: { name: role.name, color: role.color, hoist: role.hoist, mentionable: true, permissions: "0" },
    });
    saved[role.key] = made.id;
    // Saved per role, so a failure halfway reuses what was made on the retry.
    setArchiveState(STATE_TROPHY_ROLE_IDS, JSON.stringify(saved));
    created.push(role.name);
  }
  if (created.length) {
    guildRoles = await discord(`guilds/${guildId}/roles`);
    await placeRoles(guildId, plan.map((role) => saved[role.key]), guildRoles);
  }

  let granted = 0;
  const notInServer = new Set();
  for (const role of plan) {
    for (const userId of role.userIds) {
      if (notInServer.has(userId)) continue;
      try {
        await discord(`guilds/${guildId}/members/${userId}/roles/${saved[role.key]}`, { method: "PUT" });
        granted++;
      } catch (err) {
        if (err.code !== UNKNOWN_MEMBER) throw err;
        notInServer.add(userId);
      }
    }
  }
  setArchiveState(STATE_TROPHIES_AWARDED_AT, now.toISOString());
  console.log(`[trophies] ${created.length} role(s) created, ${granted} grant(s), ${notInServer.size} winner(s) not in the server`);
  return { created, granted, notInServer: [...notInServer] };
}
