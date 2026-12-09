// GlizzyClicker Autoplayer launcher. Opens /game in a real browser, injects
// scripts/autoplayer/page.js, and keeps it alive: re-injects after any reload,
// and reloads the page when saves stop landing. See docs/autoplayer.md.
//
//   node scripts/autoplayer.mjs login              # once; Discord login in a visible Chromium
//   node scripts/autoplayer.mjs run                # headless Chromium
//   node scripts/autoplayer.mjs run --headed       # watch it play
//   node scripts/autoplayer.mjs export-session | ssh host 'node scripts/autoplayer.mjs import-session'
//
// Options: --url (default https://yearoftheglizzy.com), --profile (default
// ~/.glizzy-autoplayer/profile), --headed,
// --log-dir (default ~/.glizzy-autoplayer/logs), --plain (no TUI; one line
// per event on stdout, which is also what you get when stdout isn't a terminal).
// NTFY_URL (a topic URL, e.g. https://ntfy.sh/<topic>) and optional NTFY_TOKEN
// in the environment send a push when the session is about to expire or saves
// stop landing. The systemd unit's OnFailure covers "it stopped".

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openLog } from "./autoplayer/logfile.mjs";
import { createTui, statusLine, fmtDur, income, live } from "./autoplayer/tui.mjs";
import { standings } from "./autoplayer/leaderboard.mjs";
import { SEASON_END } from "../season.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SESSION_COOKIE = "glizzy_session"; // oauth.js
const STALE_MS = 60_000;                 // no successful save for this long → reload
const MAX_BACKOFF_MS = 30 * 60_000;
const POLL_MS = 1000;
const STATUS_EVERY_MS = 60_000;          // status line in the log file
const LEADERBOARD_EVERY_MS = 10_000;     // same cadence as the game's leaderboard modal
// Exit status for "a human has to do something" (log in again, wait for a
// deploy). The systemd unit won't restart on it; every other failure restarts.
const EXIT_NEEDS_HUMAN = 3;
const EXPIRY_WARN_S = 3 * 86400;         // push once a day inside this
const STALLED_PUSH_AT = 4;               // watchdog reloads (≈15 min without a save)

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: "https://yearoftheglizzy.com" },
    profile: { type: "string", default: join(homedir(), ".glizzy-autoplayer", "profile") },
    headed: { type: "boolean", default: false },
    "log-dir": { type: "string", default: join(homedir(), ".glizzy-autoplayer", "logs") },
    plain: { type: "boolean", default: false },
  },
});
const BASE = opts.url.replace(/\/+$/, "");
const GAME_URL = BASE + "/game";

// Every line goes to the log file; on screen it's either the TUI's event pane
// or plain stdout. Both are set up by `run`; `login` just prints.
let logFile = null;
let tui = null;
function log(s, { screen = true } = {}) {
  const now = new Date();
  logFile?.write(now.toISOString() + "  " + s);
  if (!screen) return;
  const line = now.toLocaleTimeString("en-GB") + "  " + s;
  if (tui) tui.event(line);
  else console.log(line);
}
function die(s, code = 1) {
  tui?.close();
  tui = null;
  log(s);
  process.exit(code);
}
// Fire-and-forget: a push that fails must never take the Autoplayer down.
function notify(message, { title = "Glizzy Autoplayer", priority = "default", tags = "hotdog" } = {}) {
  const url = process.env.NTFY_URL;
  if (!url) return;
  const headers = { Title: title, Priority: priority, Tags: tags };
  if (process.env.NTFY_TOKEN) headers.Authorization = "Bearer " + process.env.NTFY_TOKEN;
  fetch(url, { method: "POST", body: message, headers })
    .catch((e) => log("ntfy failed: " + e.message, { screen: false }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// rank.js is an ES module so the tests can import it; in the page it's just
// source, so the exports come off and everything shares one function scope.
// The season's end goes in as a constant: decide() never saves for what it
// can't buy before then.
const PAYLOAD = "(function () {\n" +
  "const SEASON_END_MS = " + SEASON_END.getTime() + ";\n" +
  readFileSync(join(HERE, "autoplayer", "rank.js"), "utf8").replace(/^export /gm, "") + "\n" +
  readFileSync(join(HERE, "autoplayer", "page.js"), "utf8") + "\n})();";
const DRAIN = "window.__autoplayer ? (window.__autoplayer.drain ? window.__autoplayer.drain() : window.__autoplayer) : null";

async function loadPlaywright() {
  try {
    return (await import("playwright")).chromium;
  } catch {
    die("Playwright isn't installed: npm install --ignore-scripts && npx playwright install chromium");
  }
}

function openProfile(chromium, headless) {
  return chromium.launchPersistentContext(opts.profile, { headless, viewport: { width: 1280, height: 800 } });
}

async function sessionCookie(context) {
  return (await context.cookies(BASE)).find((c) => c.name === SESSION_COOKIE);
}

// ----- the browser: goto / evaluate(expression) / close -----

async function openGame() {
  const chromium = await loadPlaywright();
  const context = await openProfile(chromium, !opts.headed);
  if (!(await sessionCookie(context))) {
    await context.close();
    die("Not logged in. Run: node scripts/autoplayer.mjs login", EXIT_NEEDS_HUMAN);
  }
  const cookie = await sessionCookie(context);
  if (cookie.expires > 0) log("session expires in " + fmtDur(cookie.expires - Date.now() / 1000) + " — then log in again");
  const page = context.pages()[0] || (await context.newPage());
  return {
    sessionExpires: cookie.expires,
    goto: (url) => page.goto(url),
    evaluate: (expr) => page.evaluate(expr),
    close: () => context.close(),
  };
}

// ----- commands -----

async function login() {
  const chromium = await loadPlaywright();
  const context = await openProfile(chromium, false);
  const page = context.pages()[0] || (await context.newPage());
  await page.goto(BASE + "/oauth/login?next=/game");
  log("Log in with Discord in the browser window. Waiting up to 5 minutes…");
  for (let i = 0; i < 300; i++) {
    if (await sessionCookie(context)) {
      log("Logged in. Profile saved to " + opts.profile);
      await context.close();
      return;
    }
    await sleep(1000);
  }
  await context.close();
  die("Gave up waiting for the login.");
}

// The session cookie, moved between profiles: log in where there's a screen,
// then carry it to a headless box. Neither works while `run` holds the profile.
async function exportSession() {
  const chromium = await loadPlaywright();
  const context = await openProfile(chromium, true);
  const cookie = await sessionCookie(context);
  await context.close();
  if (!cookie) die("Not logged in. Run: node scripts/autoplayer.mjs login", EXIT_NEEDS_HUMAN);
  process.stdout.write(JSON.stringify(cookie) + "\n");
}

async function importSession() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const cookie = JSON.parse(input);
  if (cookie.name !== SESSION_COOKIE) die("stdin isn't an export-session cookie");
  const chromium = await loadPlaywright();
  const context = await openProfile(chromium, true);
  await context.addCookies([cookie]);
  await context.close();
  log("Session imported into " + opts.profile + "; expires in " + fmtDur(cookie.expires - Date.now() / 1000));
}

const sinceSave = (at) => "last save " + fmtDur((Date.now() - at) / 1000) + " ago";

async function run() {
  logFile = openLog(opts["log-dir"]);
  const title = (opts.headed ? "chromium" : "chromium (headless)") + " · " + BASE.replace(/^https?:\/\//, "");
  if (process.stdout.isTTY && !opts.plain) tui = createTui({ title });
  const driver = await openGame();
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    tui?.close();
    tui = null;
    log("stopping");
    await driver.close().catch(() => {});
    await logFile.flush();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  log(`Autoplayer · ${title} · log: ${logFile.path}`);
  await driver.goto(GAME_URL);

  let healthyAt = Date.now(); // last successful save, or the last (re)load
  let lastReload = 0;
  let failures = 0;
  let lastStatus = "no save yet";
  let lastStatusLine = 0;
  let expiryWarnedOn = null;
  let stalledPushed = false;
  let savedAt = Date.now(); // healthyAt also moves on reloads; this doesn't

  // The leaderboard API is public, so it's fetched from here rather than the
  // page and keeps working while the page reloads.
  let board = null;
  let myRank = null;
  async function fetchLeaderboard() {
    try {
      const res = await fetch(BASE + "/api/game/leaderboard");
      if (res.ok) {
        board = await res.json();
        tui?.setLeaderboard(board);
      }
    } catch {}
  }
  fetchLeaderboard();
  const boardTimer = setInterval(fetchLeaderboard, LEADERBOARD_EVERY_MS);
  boardTimer.unref();

  while (!closing) {
    await sleep(POLL_MS);
    let r = null;
    try {
      r = await driver.evaluate(DRAIN);
      if (!r) await driver.evaluate(PAYLOAD); // fresh page; drained next poll
    } catch {
      // mid-navigation; the next poll re-injects
    }

    if (r) {
      if (r.error === "logged-out") { await driver.close(); die("Session expired. Run: node scripts/autoplayer.mjs login", EXIT_NEEDS_HUMAN); }
      if (r.error === "no-hook") { await driver.close(); die("The deployed game has no window.__glizzy hook — the game.js change isn't deployed yet.", EXIT_NEEDS_HUMAN); }
      for (const line of r.lines) log(line);
      const save = r.lastSave;
      if (save && save.status === 401) { await driver.close(); die("Session expired. Run: node scripts/autoplayer.mjs login", EXIT_NEEDS_HUMAN); }
      if (save && save.ok && save.at > healthyAt) {
        healthyAt = savedAt = save.at;
        failures = 0;
        if (stalledPushed) {
          stalledPushed = false;
          notify("Saving again.", { tags: "white_check_mark" });
        }
      }
      lastStatus = save ? "HTTP " + save.status : "no save yet";
      if (r.snapshot) {
        tui?.update(r.snapshot);
        if (board) {
          const snap = r.snapshot;
          const st = standings(board, { userId: snap.userId, lifetime: live(snap).lifetime, income: income(snap) });
          if (myRank != null && st.myRank != null && st.myRank < myRank) {
            const passed = st.list.slice(st.myRank, myRank).map((p) => p.name).join(", ");
            log(`leaderboard: up to #${st.myRank}, passing ${passed}`);
          } else if (myRank != null && st.myRank != null && st.myRank > myRank) {
            const by = st.list.slice(myRank - 1, st.myRank - 1).map((p) => p.name).join(", ");
            log(`leaderboard: down to #${st.myRank}, passed by ${by}`);
          }
          if (st.myRank != null) myRank = st.myRank;
        }
        if (Date.now() - lastStatusLine >= STATUS_EVERY_MS) {
          lastStatusLine = Date.now();
          log(statusLine(r.snapshot), { screen: !tui });
        }
      }
    }
    tui?.setHealth(sinceSave(healthyAt));

    const left = driver.sessionExpires - Date.now() / 1000;
    const today = new Date().toDateString();
    if (driver.sessionExpires > 0 && left < EXPIRY_WARN_S && expiryWarnedOn !== today) {
      expiryWarnedOn = today;
      notify(`Session expires in ${fmtDur(left)}. Log in again: login → export-session → import-session.`, { priority: "high", tags: "key" });
    }

    // Runs whether or not the page answered: a browser error page (server
    // down mid-deploy) never will, and that's exactly when this matters.
    const now = Date.now();
    const backoff = failures ? Math.min(STALE_MS * 2 ** failures, MAX_BACKOFF_MS) : 0;
    if (now - healthyAt > STALE_MS && now - lastReload > backoff) {
      failures++;
      if (failures === STALLED_PUSH_AT) {
        stalledPushed = true;
        notify(`No successful save for ${fmtDur((now - savedAt) / 1000)} (last: ${lastStatus}). Still retrying.`, { priority: "high", tags: "warning" });
      }
      lastReload = now;
      healthyAt = now;
      log(`no successful save for ${Math.round(STALE_MS / 1000)}s (last: ${lastStatus}) — reloading (attempt ${failures})`);
      // Navigate rather than reload: a reload of a browser error page reloads
      // the error page.
      try { await driver.goto(GAME_URL); } catch (e) { log("reload failed: " + e.message.split("\n")[0]); }
    }
  }
}

const cmd = positionals[0];
if (cmd === "login") await login();
else if (cmd === "run") await run();
else if (cmd === "export-session") await exportSession();
else if (cmd === "import-session") await importSession();
else die("usage: node scripts/autoplayer.mjs login | run [--headed] [--plain] [--url URL] | export-session | import-session");
