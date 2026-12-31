import express from "express";
import crypto from "crypto";
import {
  db,
  getEventByIdStmt,
  updateEventStmt,
  deleteEventStmt,
  insertEventWithTimestampStmt,
  listAllStoriesStmt,
  getStoryByIdStmt,
  updateStoryStmt,
  setStoryHiddenStmt,
  getArchiveAttachmentByIdStmt,
  getArchiveAttachmentsForMessageStmt,
  getArchiveState,
} from "./database.js";
import { reviseStory, triggerArchiveTick } from "./archive.js";
import {
  runBackup,
  getLastBackupResult,
  listBackups,
  openBackup,
  isBackupKey,
  makeExistingBackupsPrivate,
} from "./backup.js";
import { isSpacesConfigured, deletePrefix } from "./do-spaces.js";
import { runDigestNow, isDigestConfigured } from "./digest.js";
import { refreshAllKnownProfiles, getDisplayName } from "./profiles.js";
import {
  awardTrophyRoles,
  currentTrophyPlan,
  isTrophiesConfigured,
  STATE_TROPHIES_AWARDED_AT,
} from "./trophies.js";
import { isSeasonOver } from "./season.js";

const COOKIE_NAME = "admin_session";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;

function adminPassword() {
  return process.env.ADMIN_PASSWORD || "";
}

function expectedToken() {
  return crypto
    .createHmac("sha256", adminPassword())
    .update("logged-in:v1")
    .digest("hex");
}

function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq);
    if (k === name) return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return null;
}

function requireAuth(req, res, next) {
  if (!adminPassword()) {
    return res
      .status(500)
      .send("ADMIN_PASSWORD env var is not set; admin disabled.");
  }
  const token = readCookie(req, COOKIE_NAME);
  if (!token || !safeEqualHex(token, expectedToken())) {
    return res.redirect("/admin/login");
  }
  next();
}

function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// SQLite stores timestamps as "YYYY-MM-DD HH:MM:SS" in UTC (no tz suffix).
function parseSqlTimestamp(s) {
  if (!s) return null;
  const normalized = String(s).includes("T") ? String(s) : String(s).replace(" ", "T");
  const d = new Date(`${normalized}Z`);
  return isNaN(d.getTime()) ? null : d;
}

function formatSqlTimestamp(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

// Format a Date for the value attribute of <input type="datetime-local" step="1">.
// Returns YYYY-MM-DDTHH:MM:SS interpreted as the UTC clock-time (the form is labeled UTC).
function formatDatetimeLocalInput(date) {
  return date.toISOString().slice(0, 19);
}

// Parse the value posted by <input type="datetime-local"> and convert to SQL UTC string.
function datetimeLocalToSql(value) {
  if (!value) return null;
  const v = String(value);
  // Accept either "YYYY-MM-DDTHH:MM" or "YYYY-MM-DDTHH:MM:SS"
  const withSeconds = v.length === 16 ? `${v}:00` : v;
  const d = new Date(`${withSeconds}Z`);
  if (isNaN(d.getTime())) return null;
  return formatSqlTimestamp(d);
}

function renderLayout(title, body, opts = {}) {
  const flash = opts.flash ? `<div class="alert alert-info">${esc(opts.flash)}</div>` : "";
  const error = opts.error ? `<div class="alert alert-danger">${esc(opts.error)}</div>` : "";
  const nav = opts.hideNav
    ? ""
    : `<nav class="navbar navbar-expand-sm bg-body-tertiary mb-3">
         <div class="container-fluid">
           <a class="navbar-brand" href="/admin/events">🌭 Hotdog Admin</a>
           <div class="navbar-nav me-auto">
             <a class="nav-link" href="/admin/events">Events</a>
             <a class="nav-link" href="/admin/events/new">New event</a>
             <a class="nav-link" href="/admin/archive">Archive stories</a>
             <a class="nav-link" href="/admin/backup">Backups</a>
           </div>
           <form method="post" action="/admin/logout" class="d-inline">
             <button class="btn btn-outline-secondary btn-sm" type="submit">Log out</button>
           </form>
         </div>
       </nav>`;
  return `<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
<style>
  body { padding-bottom: 4rem; }
  table.events td, table.events th { vertical-align: middle; }
  .amount-neg { color: #ff8b8b; }
  .amount-pos { color: #8bff9d; }
  code.small { font-size: 0.85em; }
</style>
</head>
<body>
${nav}
<div class="container">
  ${flash}${error}
  ${body}
</div>
</body>
</html>`;
}

function renderLoginPage(opts = {}) {
  const body = `
  <div class="row justify-content-center">
    <div class="col-md-5">
      <div class="card bg-body-tertiary mt-5">
        <div class="card-body">
          <h4 class="card-title mb-3">🌭 Hotdog Admin</h4>
          <form method="post" action="/admin/login">
            <div class="mb-3">
              <label class="form-label">Password</label>
              <input type="password" name="password" class="form-control" autofocus required>
            </div>
            <button type="submit" class="btn btn-primary w-100">Log in</button>
          </form>
        </div>
      </div>
    </div>
  </div>`;
  return renderLayout("Log in", body, { hideNav: true, error: opts.error });
}

function renderEventsTable({ rows, page, totalPages, totalRows, q, userId }) {
  const filterForm = `
    <form class="row g-2 mb-3" method="get" action="/admin/events">
      <div class="col-auto">
        <input class="form-control form-control-sm" type="text" name="q" value="${esc(q || "")}" placeholder="username contains...">
      </div>
      <div class="col-auto">
        <input class="form-control form-control-sm" type="text" name="user_id" value="${esc(userId || "")}" placeholder="exact user_id">
      </div>
      <div class="col-auto">
        <button class="btn btn-sm btn-primary" type="submit">Filter</button>
        <a class="btn btn-sm btn-outline-secondary" href="/admin/events">Reset</a>
      </div>
    </form>`;

  const tableRows = rows.length === 0
    ? `<tr><td colspan="6" class="text-center text-muted py-4">No events match.</td></tr>`
    : rows.map((r) => {
        const splittable = Math.abs(r.amount) >= 2;
        const amountClass = r.amount < 0 ? "amount-neg" : r.amount > 0 ? "amount-pos" : "";
        return `<tr>
          <td><code class="small">${esc(r.id)}</code></td>
          <td><code class="small">${esc(r.timestamp)}</code></td>
          <td><code class="small">${esc(r.user_id)}</code></td>
          <td>${esc(r.username)}</td>
          <td class="${amountClass} fw-bold">${esc(r.amount)}</td>
          <td class="text-nowrap">
            <a class="btn btn-sm btn-outline-primary" href="/admin/events/${esc(r.id)}/edit">Edit</a>
            ${splittable ? `<form method="post" action="/admin/events/${esc(r.id)}/split" class="d-inline" onsubmit="return confirm('Split row ${esc(r.id)} (amount ${esc(r.amount)}) into ${esc(Math.abs(r.amount))} rows?');">
              <button class="btn btn-sm btn-outline-warning" type="submit">Split</button>
            </form>` : ""}
            <form method="post" action="/admin/events/${esc(r.id)}/delete" class="d-inline" onsubmit="return confirm('Delete row ${esc(r.id)}? This cannot be undone.');">
              <button class="btn btn-sm btn-outline-danger" type="submit">Delete</button>
            </form>
          </td>
        </tr>`;
      }).join("");

  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (userId) params.set("user_id", userId);
  const qs = params.toString();
  const linkFor = (p) => `/admin/events?${qs ? qs + "&" : ""}page=${p}`;

  const prev = page > 1
    ? `<a class="btn btn-sm btn-outline-secondary" href="${linkFor(page - 1)}">&laquo; Prev</a>`
    : `<button class="btn btn-sm btn-outline-secondary" disabled>&laquo; Prev</button>`;
  const next = page < totalPages
    ? `<a class="btn btn-sm btn-outline-secondary" href="${linkFor(page + 1)}">Next &raquo;</a>`
    : `<button class="btn btn-sm btn-outline-secondary" disabled>Next &raquo;</button>`;

  const body = `
    <div class="d-flex justify-content-between align-items-end mb-2">
      <h3>Events <small class="text-muted">(${totalRows} total)</small></h3>
      <a class="btn btn-success btn-sm" href="/admin/events/new">+ New event</a>
    </div>
    ${filterForm}
    <div class="table-responsive">
      <table class="table table-sm table-striped table-hover events">
        <thead>
          <tr><th>ID</th><th>Timestamp (UTC)</th><th>User ID</th><th>Username</th><th>Amount</th><th>Actions</th></tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
    <div class="d-flex justify-content-between align-items-center">
      <span class="text-muted">Page ${page} of ${totalPages}</span>
      <div class="btn-group">${prev} ${next}</div>
    </div>`;
  return renderLayout("Events", body);
}

function renderEventForm({ event, mode, error }) {
  const isEdit = mode === "edit";
  const action = isEdit ? `/admin/events/${esc(event.id)}` : "/admin/events";
  const tsValue = isEdit && event.timestamp
    ? formatDatetimeLocalInput(parseSqlTimestamp(event.timestamp) || new Date())
    : formatDatetimeLocalInput(new Date());
  const title = isEdit ? `Edit event #${event.id}` : "New event";
  const body = `
    <h3 class="mb-3">${esc(title)}</h3>
    ${error ? `<div class="alert alert-danger">${esc(error)}</div>` : ""}
    <form method="post" action="${action}">
      <div class="mb-3">
        <label class="form-label">User ID <small class="text-muted">(Discord snowflake)</small></label>
        <input class="form-control" type="text" name="user_id" required value="${esc(event && event.user_id || "")}">
      </div>
      <div class="mb-3">
        <label class="form-label">Username</label>
        <input class="form-control" type="text" name="username" required value="${esc(event && event.username || "")}">
      </div>
      <div class="mb-3">
        <label class="form-label">Amount <small class="text-muted">(integer; negative for protest deductions)</small></label>
        <input class="form-control" type="number" name="amount" required step="1" value="${esc(event && event.amount !== undefined ? event.amount : "")}">
      </div>
      <div class="mb-3">
        <label class="form-label">Timestamp <small class="text-muted">(UTC; will default to now if cleared and re-saved)</small></label>
        <input class="form-control" type="datetime-local" step="1" name="timestamp" value="${esc(tsValue)}">
      </div>
      <button class="btn btn-primary" type="submit">${isEdit ? "Save changes" : "Create event"}</button>
      <a class="btn btn-outline-secondary" href="/admin/events">Cancel</a>
    </form>`;
  return renderLayout(title, body);
}

function parseAmount(raw) {
  if (raw === undefined || raw === null || raw === "") return NaN;
  const n = Number(raw);
  if (!Number.isInteger(n)) return NaN;
  return n;
}

function queryEvents({ page, q, userId }) {
  const whereParts = [];
  const params = [];
  if (q) {
    whereParts.push("username LIKE ?");
    params.push(`%${q}%`);
  }
  if (userId) {
    whereParts.push("user_id = ?");
    params.push(userId);
  }
  const where = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
  const totalRows = db
    .prepare(`SELECT COUNT(*) as c FROM hotdog_events ${where}`)
    .get(...params).c;
  const offset = (page - 1) * PAGE_SIZE;
  const rows = db
    .prepare(
      `SELECT id, user_id, username, amount, timestamp FROM hotdog_events ${where} ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, PAGE_SIZE, offset);
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  return { rows, totalRows, totalPages };
}

// Who gets which trophy role, from the season's rows as they stand: before the
// season ends it's a preview and the button stays off.
function renderTrophiesCard() {
  const over = isSeasonOver(new Date());
  const configured = isTrophiesConfigured();
  const awardedAt = getArchiveState(STATE_TROPHIES_AWARDED_AT);
  const rows = currentTrophyPlan()
    .map((role) => `<tr><td class="text-nowrap">${esc(role.name)}</td><td>${role.userIds.map((id) => esc(getDisplayName(id))).join(", ")}</td></tr>`)
    .join("");
  const status = !over
    ? "The season isn't over, so this is the standings as they stand now. The button turns on at midnight Pacific on New Year's."
    : awardedAt
      ? `Last awarded ${esc(awardedAt)} UTC. Safe to run again: existing roles are reused and nobody gets a role twice.`
      : "The season is over: these are the final standings.";
  return `
    <div class="card mt-4">
      <div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Trophy roles</h6>
        <p class="text-muted small mb-2">
          Creates these roles in the Discord server (permanent, no permissions) and gives each winner theirs. Champion, Podium and Top 10 get their own member-list sections; the rest are profile tags.
          The bot needs <strong>Manage Roles</strong>, and its own role must sit above where the trophies should go (docs/runbook.md › Trophy roles).
        </p>
        <p class="text-muted small mb-3">${status}</p>
        <div class="table-responsive"><table class="table table-sm mb-3"><tbody>${rows || '<tr><td class="text-muted">Nobody has placed yet.</td></tr>'}</tbody></table></div>
        ${configured ? "" : '<div class="alert alert-warning small">Needs DISCORD_TOKEN and ARCHIVE_ANNOUNCE_CHANNEL_ID or ARCHIVE_CHANNEL_ID.</div>'}
        <form method="post" action="/admin/trophies/award" onsubmit="return confirm('Create the 2026 trophy roles in the Discord server and give them to the winners listed? Roles stay until someone deletes them in Discord.');">
          <button class="btn btn-outline-primary" type="submit" ${over && configured ? "" : "disabled"}>Award trophy roles</button>
        </form>
      </div>
    </div>`;
}

function renderArchiveList(stories, opts = {}) {
  const flash = opts.flash ? `<div class="alert alert-success">${esc(opts.flash)}</div>` : "";
  const error = opts.error ? `<div class="alert alert-danger">${esc(opts.error)}</div>` : "";
  const rows = stories.length === 0
    ? `<tr><td colspan="5" class="text-center text-muted py-4">No stories yet. The bot will fill this in as it processes channel history.</td></tr>`
    : stories.map((s) => {
        const period = s.period_start && s.period_end
          ? `${esc(String(s.period_start).slice(0, 10))} → ${esc(String(s.period_end).slice(0, 10))}`
          : "—";
        return `<tr ${s.hidden ? 'class="opacity-50"' : ""}>
          <td><code class="small">${esc(s.id)}</code></td>
          <td>${esc(s.title)} ${s.manually_edited ? '<span class="badge text-bg-secondary ms-1">edited</span>' : ""} ${s.hidden ? '<span class="badge text-bg-warning ms-1">hidden</span>' : ""}</td>
          <td><span class="small text-muted">${period}</span></td>
          <td><span class="small text-muted">${esc(String(s.generated_at).slice(0, 16))}</span></td>
          <td class="text-nowrap">
            <a class="btn btn-sm btn-outline-primary" href="/admin/archive/${esc(s.id)}/edit">Edit</a>
            <form method="post" action="/admin/archive/${esc(s.id)}/revise" class="d-inline" onsubmit="return confirm('Re-run Claude on the source messages and overwrite this story?');">
              <button class="btn btn-sm btn-outline-info" type="submit">Revise</button>
            </form>
            ${s.hidden
              ? `<form method="post" action="/admin/archive/${esc(s.id)}/restore" class="d-inline"><button class="btn btn-sm btn-outline-success" type="submit">Unhide</button></form>`
              : `<form method="post" action="/admin/archive/${esc(s.id)}/delete" class="d-inline" onsubmit="return confirm('Hide this story from the public archive?');"><button class="btn btn-sm btn-outline-danger" type="submit">Hide</button></form>`
            }
          </td>
        </tr>`;
      }).join("");

  const body = `
    <div class="d-flex justify-content-between align-items-end mb-2">
      <h3>Archive stories <small class="text-muted">(${stories.length})</small></h3>
    </div>
    ${flash}${error}
    <div class="table-responsive">
      <table class="table table-sm table-striped table-hover">
        <thead><tr><th>ID</th><th>Title</th><th>Period</th><th>Generated</th><th>Actions</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div class="card mt-4">
      <div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">User profiles &amp; avatars</h6>
        <p class="text-muted small mb-3">
          Auto-refreshes once per day from the worker. Click to force a refresh now — pulls each user's current Discord profile and re-uploads the avatar to Spaces.
        </p>
        <form method="post" action="/admin/profiles/refresh">
          <button class="btn btn-outline-primary" type="submit">Refresh profiles now</button>
        </form>
      </div>
    </div>

    <div class="card mt-4">
      <div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Daily digest</h6>
        <p class="text-muted small mb-3">
          The bot posts a daily digest each morning at 9 AM Pacific in the configured channel.
          Click below to post one right now (covers yesterday's activity, won't double-post).
        </p>
        <form method="post" action="/admin/digest/send">
          <button class="btn btn-outline-primary" type="submit">Send digest now</button>
        </form>
      </div>
    </div>

    <div class="card mt-4">
      <div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Retry story generation</h6>
        <p class="text-muted small mb-3">
          Re-runs Claude over every weekly window. Existing stories for a window are kept (the new logic skips windows that already have at least one story), so this only fills in gaps from previous failures. Cheap, safe to click.
        </p>
        <form method="post" action="/admin/archive/retry-stories">
          <button class="btn btn-outline-primary" type="submit">Retry story generation</button>
        </form>
      </div>
    </div>

    ${renderTrophiesCard()}

    <div class="card border-danger mt-4">
      <div class="card-body">
        <h6 class="card-subtitle text-danger mb-2">Danger zone</h6>
        <p class="text-muted small mb-3">
          Wipe all ingested messages, attachments (both local DB rows <strong>and</strong> every file under <code>attachments/</code> in your Spaces bucket), and stories, then re-fetch the entire channel from Discord with the current code path. Hot dog events, admin auth, and the <code>backups/</code> prefix in Spaces are <strong>not</strong> touched.
        </p>
        <form method="post" action="/admin/archive/reset" onsubmit="return confirm('FULL WIPE: deletes archive_messages + archive_attachments + archive_stories + archive_state rows AND every file under attachments/ in DO Spaces, then re-fetches from Discord. Backups, hotdog events, and admin data are NOT touched. This is destructive and may take a few seconds. Continue?');">
          <button class="btn btn-outline-danger" type="submit">Reset archive (DB + Spaces) and re-backfill</button>
        </form>
      </div>
    </div>`;
  return renderLayout("Archive stories", body);
}

function gatherHeroCandidates(story) {
  let ids = [];
  try { ids = JSON.parse(story.source_message_ids || "[]"); } catch {}
  const seen = new Set();
  const out = [];
  for (const mid of ids) {
    const atts = getArchiveAttachmentsForMessageStmt.all(mid);
    for (const a of atts) {
      if (!a.content_type || !a.content_type.startsWith("image/")) continue;
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
  }
  // Also include the current hero even if it's not in the source list anymore.
  if (story.hero_attachment_id && !seen.has(story.hero_attachment_id)) {
    const a = getArchiveAttachmentByIdStmt.get(story.hero_attachment_id);
    if (a) out.unshift(a);
  }
  return out;
}

function renderArchiveEditForm(story, opts = {}) {
  const heroes = gatherHeroCandidates(story);
  const heroOptions = [
    `<option value="">— none —</option>`,
    ...heroes.map((a) => `<option value="${esc(a.id)}" ${a.id === story.hero_attachment_id ? "selected" : ""}>${esc(a.id)} (${esc(a.content_type || "")})</option>`),
  ].join("");
  const heroPreview = story.hero_attachment_id
    ? (() => {
        const a = getArchiveAttachmentByIdStmt.get(story.hero_attachment_id);
        return a ? `<img src="${esc(a.public_url)}" alt="" style="max-width:240px;border-radius:8px;margin-top:8px">` : "";
      })()
    : "";
  let tagsArr = [];
  try { tagsArr = JSON.parse(story.tags || "[]"); } catch {}

  const error = opts.error ? `<div class="alert alert-danger">${esc(opts.error)}</div>` : "";
  const body = `
    <h3 class="mb-3">Edit story #${esc(story.id)}</h3>
    ${error}
    <form method="post" action="/admin/archive/${esc(story.id)}">
      <div class="mb-3">
        <label class="form-label">Title</label>
        <input class="form-control" type="text" name="title" required value="${esc(story.title)}">
      </div>
      <div class="mb-3">
        <label class="form-label">Body <small class="text-muted">(plain text; blank lines separate paragraphs)</small></label>
        <textarea class="form-control" name="body" rows="10" required>${esc(story.body)}</textarea>
      </div>
      <div class="mb-3">
        <label class="form-label">Tags <small class="text-muted">(comma-separated; lowercase; 2-3 ideal)</small></label>
        <input class="form-control" type="text" name="tags" value="${esc(tagsArr.join(", "))}" placeholder="kimchi, late-night, group">
      </div>
      <div class="mb-3">
        <label class="form-label">Hero image</label>
        <select class="form-select" name="hero_attachment_id">${heroOptions}</select>
        ${heroPreview}
      </div>
      <div class="text-muted small mb-3">
        Period: ${esc(String(story.period_start).slice(0, 10))} → ${esc(String(story.period_end).slice(0, 10))} ·
        Source messages: ${esc((JSON.parse(story.source_message_ids || "[]") || []).join(", "))}
      </div>
      <button class="btn btn-primary" type="submit">Save changes</button>
      <a class="btn btn-outline-secondary" href="/admin/archive">Cancel</a>
    </form>`;
  return renderLayout(`Edit story #${story.id}`, body);
}

const splitTxn = db.transaction((orig) => {
  const n = Math.abs(orig.amount);
  const unit = Math.sign(orig.amount);
  const baseDate = parseSqlTimestamp(orig.timestamp) || new Date();
  deleteEventStmt.run(orig.id);
  for (let i = 0; i < n; i++) {
    const ts = formatSqlTimestamp(new Date(baseDate.getTime() + i * 1000));
    insertEventWithTimestampStmt.run(orig.user_id, orig.username, unit, ts);
  }
});

export function registerAdmin(app) {
  const router = express.Router();
  router.use(express.urlencoded({ extended: false }));

  router.get("/login", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.send(renderLoginPage());
  });

  router.post("/login", (req, res) => {
    const submitted = (req.body && req.body.password) || "";
    const expected = adminPassword();
    if (!expected) {
      return res
        .status(500)
        .send(renderLoginPage({ error: "ADMIN_PASSWORD env var is not set on the server." }));
    }
    const submittedBuf = Buffer.from(submitted);
    const expectedBuf = Buffer.from(expected);
    const ok =
      submittedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(submittedBuf, expectedBuf);
    if (!ok) {
      return res
        .status(401)
        .send(renderLoginPage({ error: "Incorrect password." }));
    }
    res.cookie(COOKIE_NAME, expectedToken(), {
      httpOnly: true,
      sameSite: "strict",
      secure: req.secure || req.headers["x-forwarded-proto"] === "https",
      maxAge: COOKIE_MAX_AGE_MS,
      path: "/admin",
    });
    res.redirect("/admin/events");
  });

  router.post("/logout", (req, res) => {
    res.clearCookie(COOKIE_NAME, { path: "/admin" });
    res.redirect("/admin/login");
  });

  router.get("/", requireAuth, (req, res) => res.redirect("/admin/events"));

  router.get("/events", requireAuth, (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const q = req.query.q ? String(req.query.q).trim() : "";
    const userId = req.query.user_id ? String(req.query.user_id).trim() : "";
    const { rows, totalRows, totalPages } = queryEvents({ page, q, userId });
    res.send(renderEventsTable({ rows, page, totalPages, totalRows, q, userId }));
  });

  router.get("/events/new", requireAuth, (req, res) => {
    res.send(renderEventForm({ event: {}, mode: "new" }));
  });

  router.post("/events", requireAuth, (req, res) => {
    const { user_id, username, amount, timestamp } = req.body || {};
    const amt = parseAmount(amount);
    if (!user_id || !username || Number.isNaN(amt)) {
      return res.status(400).send(
        renderEventForm({
          event: { user_id, username, amount },
          mode: "new",
          error: "user_id, username, and an integer amount are required.",
        }),
      );
    }
    const ts = datetimeLocalToSql(timestamp) || formatSqlTimestamp(new Date());
    insertEventWithTimestampStmt.run(String(user_id).trim(), String(username).trim(), amt, ts);
    res.redirect("/admin/events");
  });

  router.get("/events/:id/edit", requireAuth, (req, res) => {
    const event = getEventByIdStmt.get(req.params.id);
    if (!event) return res.status(404).send(renderLayout("Not found", "<p>Event not found.</p>"));
    res.send(renderEventForm({ event, mode: "edit" }));
  });

  router.post("/events/:id", requireAuth, (req, res) => {
    const event = getEventByIdStmt.get(req.params.id);
    if (!event) return res.status(404).send(renderLayout("Not found", "<p>Event not found.</p>"));
    const { user_id, username, amount, timestamp } = req.body || {};
    const amt = parseAmount(amount);
    if (!user_id || !username || Number.isNaN(amt)) {
      return res.status(400).send(
        renderEventForm({
          event: { ...event, user_id, username, amount },
          mode: "edit",
          error: "user_id, username, and an integer amount are required.",
        }),
      );
    }
    const ts = datetimeLocalToSql(timestamp) || formatSqlTimestamp(new Date());
    updateEventStmt.run(
      String(user_id).trim(),
      String(username).trim(),
      amt,
      ts,
      event.id,
    );
    res.redirect("/admin/events");
  });

  router.post("/events/:id/delete", requireAuth, (req, res) => {
    deleteEventStmt.run(req.params.id);
    res.redirect("/admin/events");
  });

  router.post("/events/:id/split", requireAuth, (req, res) => {
    const event = getEventByIdStmt.get(req.params.id);
    if (!event) return res.status(404).send(renderLayout("Not found", "<p>Event not found.</p>"));
    if (Math.abs(event.amount) < 2) {
      return res
        .status(400)
        .send(renderLayout("Cannot split", `<p>Event #${esc(event.id)} has amount ${esc(event.amount)} — nothing to split.</p><a href="/admin/events" class="btn btn-secondary">Back</a>`));
    }
    splitTxn(event);
    res.redirect("/admin/events");
  });

  // ===== Database backups =====

  router.get("/backup", requireAuth, async (req, res) => {
    const last = getLastBackupResult();
    const flash = req.query.flash ? `<div class="alert alert-success">${esc(req.query.flash)}</div>` : "";
    const error = req.query.error ? `<div class="alert alert-danger">${esc(req.query.error)}</div>` : "";
    const configured = isSpacesConfigured();
    const lastBlock = last
      ? `<dl class="row mb-0">
          <dt class="col-sm-3">Last backup</dt><dd class="col-sm-9"><code>${esc(last.timestamp)}</code></dd>
          <dt class="col-sm-3">Size</dt><dd class="col-sm-9">${esc(last.compressed_bytes.toLocaleString())} bytes gzipped <span class="text-muted">(from ${esc(last.original_bytes.toLocaleString())} bytes, ${esc((last.compressed_bytes/last.original_bytes*100).toFixed(1))}%)</span></dd>
          <dt class="col-sm-3">Duration</dt><dd class="col-sm-9">${esc(last.elapsed_ms)} ms</dd>
          <dt class="col-sm-3">Written to</dt><dd class="col-sm-9"><code class="small">${esc(last.timestamped_key)}</code> and <code class="small">${esc(last.latest_key)}</code></dd>
         </dl>`
      : `<p class="text-muted mb-0">No backup has run in this process yet. The scheduled job fires 30 seconds after boot and then every 30 minutes; you can also trigger one manually below.</p>`;

    // Backups are private objects, so the only way to fetch one from a browser
    // is through the app, behind this page's auth.
    let snapshots = [];
    let listError = "";
    if (configured) {
      try {
        snapshots = await listBackups();
      } catch (err) {
        listError = err.message;
      }
    }
    const snapshotRows = snapshots
      .map((o) => `
        <tr>
          <td><a href="/admin/backup/download?key=${encodeURIComponent(o.key)}"><code class="small">${esc(o.key)}</code></a></td>
          <td class="text-muted small">${esc(new Date(o.lastModified).toISOString().replace("T", " ").slice(0, 19))} UTC</td>
          <td class="text-muted small text-end">${esc(Number(o.size).toLocaleString())} bytes</td>
        </tr>`)
      .join("");
    const snapshotsCard = configured
      ? `<div class="card mb-3"><div class="card-body">
          <h6 class="card-subtitle text-muted mb-2">Download a snapshot</h6>
          ${listError ? `<div class="alert alert-danger small">Couldn't list backups: ${esc(listError)}</div>` : ""}
          ${snapshotRows
            ? `<table class="table table-sm mb-0"><tbody>${snapshotRows}</tbody></table>`
            : `<p class="text-muted small mb-0">No snapshots yet.</p>`}
        </div></div>`
      : "";

    const body = `
      <h3 class="mb-3">Database backups</h3>
      ${flash}${error}
      <div class="card mb-3"><div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Status</h6>
        ${configured ? "" : '<div class="alert alert-warning">DO Spaces is not configured. Set DO_SPACES_* env vars before backups can run.</div>'}
        ${lastBlock}
      </div></div>
      <div class="card"><div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Manual backup</h6>
        <p class="text-muted small">Takes a hot-safe snapshot, gzips it, and uploads to your bucket under <code>backups/db-{ISO}.db.gz</code>. Also overwrites <code>backups/latest.db.gz</code>.</p>
        <form method="post" action="/admin/backup">
          <button class="btn btn-primary" type="submit" ${configured ? "" : "disabled"}>Back up now</button>
        </form>
      </div></div>
      ${snapshotsCard}
      <div class="card"><div class="card-body">
        <h6 class="card-subtitle text-muted mb-2">Make older backups private</h6>
        <p class="text-muted small">Backups used to be uploaded public-read, so anyone who guessed a URL could download the whole database. New ones are private. This flips every object already under <code>backups/</code> to private too. It's safe to run more than once.</p>
        <p class="text-muted small">It can't reach the CDN: purge <code>backups/*</code> from the Spaces CDN cache in the DigitalOcean dashboard afterwards, or cached copies stay public until they expire.</p>
        <form method="post" action="/admin/backup/make-private" onsubmit="return confirm('Make every object under backups/ in DO Spaces private? Downloads will then only work from this page or the DO console.');">
          <button class="btn btn-outline-danger" type="submit" ${configured ? "" : "disabled"}>Make all backups private</button>
        </form>
      </div></div>
      <p class="text-muted small mt-3">To restore: download <code>backups/latest.db.gz</code> above (or from the DO console), gunzip it, and replace the live <code>data.db</code> on Railway. Retention: every snapshot for 7 days, then the first of each UTC day, forever.</p>`;
    res.send(renderLayout("Backups", body));
  });

  router.get("/backup/download", requireAuth, async (req, res) => {
    const key = String(req.query.key || "");
    if (!isBackupKey(key)) return res.status(400).send("Not a backup key");
    try {
      const { body, contentLength } = await openBackup(key);
      res.set({
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${key.slice("backups/".length)}"`,
        "Cache-Control": "private, no-store",
      });
      if (contentLength) res.set("Content-Length", String(contentLength));
      body.on("error", (err) => {
        console.error("backup download stream failed:", err);
        res.destroy(err);
      });
      body.pipe(res);
    } catch (err) {
      console.error("backup download failed:", err);
      res.status(502).send(`Couldn't fetch ${key}: ${err.message}`);
    }
  });

  router.post("/backup/make-private", requireAuth, async (req, res) => {
    try {
      const count = await makeExistingBackupsPrivate();
      res.redirect(`/admin/backup?flash=${encodeURIComponent(`Made ${count} backup object(s) private. Now purge backups/* from the CDN cache in DigitalOcean.`)}`);
    } catch (err) {
      console.error("make-private failed:", err);
      res.redirect(`/admin/backup?error=${encodeURIComponent(err.message)}`);
    }
  });

  router.post("/backup", requireAuth, async (req, res) => {
    try {
      const result = await runBackup();
      res.redirect(`/admin/backup?flash=${encodeURIComponent(`Backup uploaded: ${result.timestamp} (${result.compressed_bytes} bytes)`)}`);
    } catch (err) {
      console.error("manual backup failed:", err);
      res.redirect(`/admin/backup?error=${encodeURIComponent(err.message)}`);
    }
  });

  // ===== Archive story management =====

  router.get("/archive", requireAuth, (req, res) => {
    res.send(renderArchiveList(listAllStoriesStmt.all(), {
      flash: req.query.flash || null,
      error: req.query.error || null,
    }));
  });

  router.post("/profiles/refresh", requireAuth, async (req, res) => {
    try {
      const summary = await refreshAllKnownProfiles();
      res.redirect("/admin/archive?flash=" + encodeURIComponent(`Refreshed ${summary.total} profiles: ${summary.updated} updated, ${summary.skipped} unchanged, ${summary.errored} errored.`));
    } catch (err) {
      console.error("profile refresh failed:", err);
      res.redirect("/admin/archive?error=" + encodeURIComponent(err.message));
    }
  });

  router.post("/digest/send", requireAuth, async (req, res) => {
    if (!isDigestConfigured()) {
      return res.redirect("/admin/archive?error=" + encodeURIComponent("Digest not configured (need DISCORD_TOKEN + DIGEST/ARCHIVE channel ID)"));
    }
    try {
      const d = await runDigestNow();
      res.redirect("/admin/archive?flash=" + encodeURIComponent(`Digest posted for ${d.forDateKey} — ${d.totalYesterday} dogs by ${d.contributorCount} users.`));
    } catch (err) {
      console.error("manual digest failed:", err);
      res.redirect("/admin/archive?error=" + encodeURIComponent(err.message));
    }
  });

  router.post("/trophies/award", requireAuth, async (req, res) => {
    try {
      const { created, granted, notInServer } = await awardTrophyRoles(new Date());
      const left = notInServer.length
        ? ` Not in the server, so skipped: ${notInServer.map(getDisplayName).join(", ")}.`
        : "";
      res.redirect("/admin/archive?flash=" + encodeURIComponent(`Trophy roles: ${created.length} created, ${granted} given.${left}`));
    } catch (err) {
      console.error("trophy roles failed:", err);
      res.redirect("/admin/archive?error=" + encodeURIComponent(err.message));
    }
  });

  router.post("/archive/retry-stories", requireAuth, (req, res) => {
    try {
      db.prepare("DELETE FROM archive_state WHERE key = 'backfill_stories_complete_at'").run();
      triggerArchiveTick();
      res.redirect("/admin/archive?flash=" + encodeURIComponent("Story generation restarted. Windows that already have stories will be skipped; only gaps get re-processed."));
    } catch (err) {
      console.error("retry stories failed:", err);
      res.redirect("/admin/archive?error=" + encodeURIComponent(err.message));
    }
  });

  router.post("/archive/reset", requireAuth, async (req, res) => {
    try {
      // Wipe Spaces first so we don't leave orphans if the DB wipe fails.
      // Only the attachments/ prefix is touched — backups/ is left alone.
      let spacesDeleted = 0;
      if (isSpacesConfigured()) {
        try {
          spacesDeleted = await deletePrefix("attachments/");
          console.log(`[admin] wiped ${spacesDeleted} objects from Spaces under attachments/`);
        } catch (err) {
          console.error("[admin] Spaces wipe failed:", err);
          return res.redirect("/admin/archive?error=" + encodeURIComponent(`Spaces wipe failed: ${err.message}. Local DB was NOT modified.`));
        }
      }
      db.exec(`
        DELETE FROM archive_stories;
        DELETE FROM archive_attachments;
        DELETE FROM archive_messages;
        DELETE FROM archive_state;
      `);
      triggerArchiveTick();
      res.redirect("/admin/archive?flash=" + encodeURIComponent(`Wiped ${spacesDeleted} files from Spaces + cleared local archive tables. Backfill kicked off — watch Railway logs for [archive] lines.`));
    } catch (err) {
      console.error("archive reset failed:", err);
      res.redirect("/admin/archive?error=" + encodeURIComponent(err.message));
    }
  });

  router.get("/archive/:id/edit", requireAuth, (req, res) => {
    const story = getStoryByIdStmt.get(req.params.id);
    if (!story) return res.status(404).send(renderLayout("Not found", "<p>Story not found.</p>"));
    res.send(renderArchiveEditForm(story));
  });

  router.post("/archive/:id", requireAuth, (req, res) => {
    const story = getStoryByIdStmt.get(req.params.id);
    if (!story) return res.status(404).send(renderLayout("Not found", "<p>Story not found.</p>"));
    const { title, body, hero_attachment_id, tags } = req.body || {};
    if (!title || !body) {
      return res.status(400).send(renderArchiveEditForm(story, { error: "Title and body are required." }));
    }
    const tagsJson = JSON.stringify(
      String(tags || "")
        .split(",")
        .map((t) => t.toLowerCase().trim())
        .filter(Boolean)
        .slice(0, 5),
    );
    updateStoryStmt.run(
      String(title).trim(),
      String(body).trim(),
      hero_attachment_id ? String(hero_attachment_id).trim() : null,
      tagsJson,
      story.id,
    );
    res.redirect("/admin/archive");
  });

  router.post("/archive/:id/delete", requireAuth, (req, res) => {
    setStoryHiddenStmt.run(1, req.params.id);
    res.redirect("/admin/archive");
  });

  router.post("/archive/:id/restore", requireAuth, (req, res) => {
    setStoryHiddenStmt.run(0, req.params.id);
    res.redirect("/admin/archive");
  });

  router.post("/archive/:id/revise", requireAuth, async (req, res) => {
    const story = getStoryByIdStmt.get(req.params.id);
    if (!story) return res.status(404).send(renderLayout("Not found", "<p>Story not found.</p>"));
    try {
      await reviseStory(story.id);
      res.redirect("/admin/archive");
    } catch (err) {
      console.error("revise failed:", err);
      res.status(500).send(renderLayout("Revise failed", `<div class="alert alert-danger">Revise failed: ${esc(err.message)}</div><a class="btn btn-secondary" href="/admin/archive">Back</a>`));
    }
  });

  app.use("/admin", router);
}
