# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker (`Kombuchelada/botdog`; all five exist there).

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

`ready-for-human` is also the label for anything that has to touch production: the live Discord app or guild, Railway, or the real Spaces bucket. Agents don't act on those.

The repo also has GitHub's default labels (`bug`, `enhancement`, `documentation`, …); they describe an issue's kind, not its triage state, and can sit alongside one of the five above.

Edit the right-hand column to match whatever vocabulary you actually use.
