# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root: the project's one shared vocabulary (Glizzy, Protest, Net Total, Pace, Average Glizzy, the GlizzyClicker terms, …).
- **`docs/adr/`**: read the ADRs that touch the area you're about to work in. `docs/adr/README.md` indexes them.
- **The topic docs in `docs/`** for a feature with one (`golden-glizzy.md`, `glizzy-pacing.md`, `oracle.md`, `clicker-art.md`, `autoplayer.md`, `by-the-numbers.md`). They hold the numbers and derivations an ADR points at rather than repeats.

This is a single-context repo: one `GLOSSARY.md`, one `docs/adr/`.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── GLOSSARY.md
├── docs/
│   ├── adr/
│   │   ├── README.md
│   │   └── 0004-backups-live-in-object-storage.md
│   ├── agents/
│   └── <topic>.md
└── *.js            ← flat: one module per concern (README › Module map)
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids (_Avoid_: lines), e.g. "frank" for a Glizzy or "correction" for a Protest.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0004 (backups live in object storage), but worth reopening because…_
