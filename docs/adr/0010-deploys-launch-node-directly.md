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
  Procfile, a builder setting) must keep node as PID 1.
- The failsafe must stay below `drainingSeconds`. Raising the failsafe without
  raising the drain brings the crash alerts back.
- To verify locally, SIGTERM the top-level PID only (`kill -TERM <pid>`), not
  the process group.

## Addendum, 2026-12-07: the settings move to `.railway/railway.ts`

Railway deprecated Config as Code and stops reading `railway.json` on
2027-01-01, hours before the season ends and the finale runs (ADR-0007). A
deploy after that would go back to the builder's default start command at
PID 1 and a 0 s drain, mid-finale.

- `.railway/railway.ts` (Infrastructure as Code) declares the same
  `startCommand` and `drainingSeconds`. Where this record says `railway.json`,
  read that file.
- Railway doesn't read it at deploy time. `railway config apply` stores the
  settings on the service, where they hold whatever the repo contains, so
  `railway.json` can go once they're applied (#43).
- It is a named partial with variables unmanaged: an apply touches only the
  service, its domains and its volume, never a secret. After the first apply
  the partial owns the service and the volume, so removing either from the
  file deletes it on the next apply.

### Alternatives rejected

- **Set the two values in the dashboard by hand.** It works, but nothing in
  the repo would then say they're set, or why.
- Applied 2026-12-07; `railway.json` deleted the same day, so the service's
  stored settings are the only source.
