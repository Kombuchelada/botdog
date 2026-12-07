import { defineRailway, github, project, service, volume } from "railway/iac";

// The botdog service on Railway, as code (ADR-0010). Preview with `railway config plan`; only the maintainer
// runs `railway config apply` (AGENTS.md › Production belongs to the maintainer). Railway doesn't read this
// file at deploy time: a setting changes only when someone applies it.
//
// A named partial, as `railway config migrate` writes for one service: an apply manages only what this file
// declares, and leaves the rest of the project (the old detached `botdog-volume`) alone. Once applied, the
// partial owns the service and its volume, so deleting either from this file deletes it on the next apply.
export const partial = "botdog";

export default defineRailway(() => {
  const botdog = service("botdog", {
    source: github("Kombuchelada/botdog", { branch: "main", checkSuites: false }),
    build: { builder: "RAILPACK" },
    deploy: {
      // node at PID 1, so Railway's SIGTERM reaches app.js's shutdown handler; `npm start` swallowed it and
      // every deploy raised a crash alert (ADR-0010).
      startCommand: "node app.js",
      // Grace between SIGTERM and SIGKILL. Railway's default is 0; app.js's force-exit failsafe fires at 20 s
      // and must stay below this (ADR-0010).
      drainingSeconds: 30,
    },
    replicas: { "us-west2": 1 },
    // Both live domains, declared so an apply can't drop either. `domains` overwrites `networking.customDomains`,
    // so the custom domain goes here and Railway's generated one in `networking`.
    domains: [{ domain: "yearoftheglizzy.com", port: 8080 }],
    networking: { serviceDomains: { "botdog-production.up.railway.app": { port: 8080 } } },
    volumeMounts: {
      // The SQLite database (ADR-0004). Region and size match the live volume: leaving them out plans them as
      // null, a destructive change. After growing the volume in the dashboard, raise sizeMB to match before the
      // next apply, or the plan asks to shrink it.
      "/database": volume("botdog-volume-5CAL", { region: "us-west2", sizeMB: 5000 }),
    },
  });

  // Variables stay in Railway: unmanaged, so no apply reads, writes or deletes a secret.
  return project("sublime-solace", { variables: { managed: false }, resources: [botdog] });
});
