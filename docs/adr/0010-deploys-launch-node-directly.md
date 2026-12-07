# Deploys launch `node app.js` directly, with a 30-second drain

`railway.json` pins the start command to `node app.js`, never `npm start`, and
sets `drainingSeconds: 30`, so Railway's SIGTERM reaches the app's shutdown
handler and the handler has time to finish.

## Context

Every deploy raised a crash alert. `app.js` already had a SIGTERM handler that
drains HTTP requests, closes SQLite and exits 0 (`cba4560`), and adding it had
not stopped the alerts (`38b7715`).

Two separate causes:

- Nixpacks' default start command is `npm run start`, which put npm at PID 1.
  npm dies on SIGTERM with status 143, which Railway reports as a crash, and
  doesn't forward the signal. The handler in `app.js` never ran in prod, and the
  orphaned app kept serving until SIGKILL.
- Railway's default grace between SIGTERM and SIGKILL is **0 seconds**, so even
  a handler that ran would have been killed mid-drain.

The bug is invisible from a terminal: Ctrl-C signals the whole process group,
so node gets the signal whether or not npm forwards it.

## Decision

- `railway.json` sets `"startCommand": "node app.js"`.
- `railway.json` sets `"drainingSeconds": 30`.
- The shutdown handler's force-exit failsafe fires at 20 s, below the drain
  window, so a hung request (a Claude call mid-flight) still ends with a clean
  exit code instead of a kill.

## Alternatives rejected

- **Keep `npm start` and fix the handler.** The handler was never the problem;
  npm swallowed the signal before it arrived.
- **A shell wrapper or `exec` in the npm script.** More moving parts than
  naming the command Railway should run.

## Consequences

- Anything that changes how the process starts (a new `start` script, a
  Procfile, a Nixpacks setting) must keep node as PID 1.
- The failsafe must stay below `drainingSeconds`. Raising the failsafe without
  raising the drain brings the crash alerts back.
- To verify locally, SIGTERM the top-level PID only (`kill -TERM <pid>`), not
  the process group.

## Addendum, 2026-12-07: the settings move to `.railway/railway.ts`

Railway deprecated Config as Code: it stops reading `railway.json` on
2027-01-01, the instant the season ends and the finale runs (ADR-0007). A
deploy or restart after that would go back to `npm start` at PID 1 and a 0 s
drain, mid-finale.

- `.railway/railway.ts` (Infrastructure as Code, `railway/iac`) now declares
  `startCommand: "node app.js"` and `drainingSeconds: 30`, and the service,
  domains and volume as they stand, so its plan changes nothing else.
- Railway doesn't read the file at deploy time. `railway config apply` writes
  the settings into the service, where they stay whatever the repo holds.
  Until the maintainer applies it, `railway.json` is still what Railway reads,
  so both carry the same two values. `railway.json` is deleted once the apply
  is confirmed (#43).
- Variables are unmanaged, so no apply touches a secret. The file is a named
  partial, so it manages only what it declares: the old detached volume stays
  out of it.
- The service builds with Railpack now, not Nixpacks. The Consequences above
  still hold: whatever starts the process must keep node at PID 1.

Rejected: setting the two values by hand in the dashboard. It works, but
nothing in the repo would then say they're set, or why.
