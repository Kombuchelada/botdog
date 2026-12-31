// Trophy roles are permanent and public: a wrong holder sits on someone's
// profile until a person notices and fixes it by hand. These pin the rules most
// likely to slip quietly: places go by rank, so a tie at the Top 10 cutoff
// shares the role; nothing is handed out before the season ends; a second run
// makes no new roles; and one winner who left the server doesn't stop the rest.
//
// Discord is the outside world, so fetch is a small in-memory guild. The
// season end is pinned with SEASON_END_OVERRIDE before anything imports
// season.js; the clock is the argument the admin route passes.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "trophies-test-"));
process.env.DB_PATH = join(dir, "test.db");
process.env.SEASON_END_OVERRIDE = "2026-06-01T07:00:00Z";
process.env.DISCORD_TOKEN = "test-token";
process.env.ARCHIVE_ANNOUNCE_CHANNEL_ID = "chan";

const { db } = await import("../database.js");
const { awardTrophyRoles, currentTrophyPlan } = await import("../trophies.js");

const BEFORE_END = new Date("2026-06-01T06:59:00Z");
const AFTER_END = new Date("2026-06-01T07:01:00Z");

// Twelve players. u09–u11 tie for 9th, so places run …8, 9, 9, 9, 12.
const totals = { u01: 20, u02: 15, u03: 12, u04: 10, u05: 9, u06: 8, u07: 7, u08: 6, u09: 5, u10: 5, u11: 5, u12: 1 };
const insert = db.prepare(
  "INSERT INTO hotdog_events (user_id, username, amount, timestamp) VALUES (?, ?, ?, ?)",
);
for (const [id, amount] of Object.entries(totals)) insert.run(id, id, amount, "2026-05-20 19:00:00");

// --- A fake guild -----------------------------------------------------------
// u11 has left the server.
const guild = {
  roles: [
    { id: "g", name: "@everyone", position: 0 },
    { id: "friends", name: "friends", position: 1 },
    { id: "mods", name: "mods", position: 2 },
    { id: "botrole", name: "botdog", position: 3 },
  ],
  members: new Map(Object.keys(totals).filter((id) => id !== "u11").map((id) => [id, new Set()])),
  calls: [],
  nextId: 1,
};
guild.members.set("bot", new Set(["botrole"]));

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
globalThis.fetch = async (url, { method = "GET", body } = {}) => {
  const path = String(url).replace("https://discord.com/api/v10/", "");
  const data = body ? JSON.parse(body) : undefined;
  guild.calls.push({ method, path, data });
  let m;
  if (method === "GET" && path === "channels/chan") return json({ id: "chan", guild_id: "g" });
  if (method === "GET" && path === "users/@me") return json({ id: "bot" });
  if (method === "GET" && path === "guilds/g/roles") return json(guild.roles);
  if (method === "POST" && path === "guilds/g/roles") {
    // Like Discord: a new role lands just above @everyone, pushing the rest up.
    for (const r of guild.roles) if (r.position >= 1) r.position++;
    const role = { id: `r${guild.nextId++}`, name: data.name, position: 1, hoist: data.hoist, color: data.color };
    guild.roles.push(role);
    return json(role);
  }
  if (method === "PATCH" && path === "guilds/g/roles") {
    for (const { id, position } of data) guild.roles.find((r) => r.id === id).position = position;
    return json(guild.roles);
  }
  if (method === "GET" && (m = path.match(/^guilds\/g\/members\/(\w+)$/))) {
    return json({ user: { id: m[1] }, roles: [...guild.members.get(m[1])] });
  }
  if (method === "PUT" && (m = path.match(/^guilds\/g\/members\/(\w+)\/roles\/(\w+)$/))) {
    if (!guild.members.has(m[1])) return json({ message: "Unknown Member", code: 10007 }, 404);
    guild.members.get(m[1]).add(m[2]);
    return new Response(null, { status: 204 });
  }
  throw new Error(`fake guild: unexpected ${method} ${path}`);
};

const roleId = (name) => guild.roles.find((r) => r.name === name)?.id;
const holders = (name) =>
  [...guild.members].filter(([, roles]) => roles.has(roleId(name))).map(([id]) => id).sort();
const writes = () => guild.calls.filter((c) => c.method !== "GET" && c.method !== "PUT");

after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test("places go by rank: everyone tied at the Top 10 cutoff gets it", () => {
  const plan = Object.fromEntries(currentTrophyPlan().map((role) => [role.key, role.userIds.sort()]));
  assert.deepEqual(plan.champion, ["u01"]);
  assert.deepEqual(plan.podium, ["u01", "u02", "u03"]);
  assert.deepEqual(plan.top10, ["u01", "u02", "u03", "u04", "u05", "u06", "u07", "u08", "u09", "u10", "u11"]);
});

test("nothing reaches Discord before the season ends", async () => {
  await assert.rejects(awardTrophyRoles(BEFORE_END), /season isn't over/);
  assert.equal(guild.calls.length, 0);
});

test("the first run makes the roles in order beneath the bot and hands them out", async () => {
  const result = await awardTrophyRoles(AFTER_END);

  assert.deepEqual(result.notInServer, ["u11"]);
  assert.deepEqual(holders("👑 Glizzy Champion 2026"), ["u01"]);
  assert.deepEqual(holders("🏅 Podium 2026"), ["u01", "u02", "u03"]);
  assert.deepEqual(holders("🔟 Top 10 2026"), ["u01", "u02", "u03", "u04", "u05", "u06", "u07", "u08", "u09", "u10"]);
  assert.equal(guild.roles.find((r) => r.name === "👑 Glizzy Champion 2026").hoist, true);

  // Top down: the bot, then the trophies in plan order, then the roles that
  // were already below the bot.
  const topDown = [...guild.roles].sort((a, b) => b.position - a.position).map((r) => r.name);
  assert.deepEqual(topDown.slice(0, 4), ["botdog", "👑 Glizzy Champion 2026", "🏅 Podium 2026", "🔟 Top 10 2026"]);
  assert.deepEqual(topDown.slice(-3), ["mods", "friends", "@everyone"]);
});

test("a second run makes nothing new and remakes only a role deleted by hand", async () => {
  const before = guild.roles.length;
  guild.calls = [];
  await awardTrophyRoles(AFTER_END);
  assert.deepEqual(writes(), []);
  assert.equal(guild.roles.length, before);

  guild.roles = guild.roles.filter((r) => r.name !== "🏅 Podium 2026");
  guild.calls = [];
  await awardTrophyRoles(AFTER_END);
  const posts = writes().filter((c) => c.method === "POST");
  assert.deepEqual(posts.map((c) => c.data.name), ["🏅 Podium 2026"]);
  assert.deepEqual(holders("🏅 Podium 2026"), ["u01", "u02", "u03"]);
});
