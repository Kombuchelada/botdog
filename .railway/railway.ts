import { defineRailway, github, project, service, volume } from "railway/iac";

// The botdog service on Railway, as code (ADR-0010). Plan and apply it as docs/runbook.md › Railway settings says.
// A named partial, as `railway config migrate` writes for one service: it manages only what it declares.
export const partial = "botdog";

// Names and values below are the live ones (`railway config pull`), so the plan changes nothing it shouldn't.
const REGION = "us-west2";
// The port app.js listens on, through Railway's PORT; both domains route to it.
const PORT = 8080;

export default defineRailway(() => {
  const botdog = service("botdog", {
    // A push to main is the deploy (AGENTS.md › Deploys). Railway doesn't wait for GitHub checks.
    source: github("Kombuchelada/botdog", { branch: "main", checkSuites: false }),
    build: { builder: "RAILPACK" },
    deploy: {
      // node at PID 1, so Railway's SIGTERM reaches app.js's shutdown handler (ADR-0010).
      startCommand: "node app.js",
      // Railway's default grace is 0 s; app.js's force-exit failsafe needs time to fire first (ADR-0010).
      drainingSeconds: 30,
    },
    // One replica: SQLite, on a volume that attaches to one instance.
    replicas: { [REGION]: 1 },
    // Both live domains, declared so an apply can't drop either. `domains` overwrites
    // `networking.customDomains`, so the custom domain goes here and Railway's generated one in `networking`.
    domains: [{ domain: "yearoftheglizzy.com", port: PORT }],
    networking: { serviceDomains: { "botdog-production.up.railway.app": { port: PORT } } },
    volumeMounts: {
      // The SQLite database (ADR-0004). Leaving out region or size plans them as null, a destructive change.
      "/database": volume("botdog-volume-5CAL", { region: REGION, sizeMB: 5000 }),
    },
  });

  // Variables stay in Railway: no apply reads, writes or deletes a secret.
  return project("sublime-solace", { variables: { managed: false }, resources: [botdog] });
});
