---
description: Ponytail minimal code mode — levels, review, audit, debt, gain and help
---

Invoke the ponytail skill. Follow the matching section for the requested workflow.

Bare `/ponytail` reports the current level (default: full). Only explicit level changes write `.ponytail-mode`. Confirm the new level.
Use `/ponytail lite|full|ultra|off` to change it.

Run only the requested subcommand. Each is a one-shot report, not a mode change.

- `/ponytail review` — Review the requested change and connected code.
- `/ponytail audit` — Audit the repo or named scope. Rank findings by impact.
- `/ponytail debt [marker]` — List `shortcut:` and legacy `ponytail:` comments or a custom marker.
- `/ponytail gain` — Show published benchmark results, never estimated savings for this repo.
- `/ponytail help` — Show levels, commands and deactivation on one screen.

The separate `ponytail-task-to-pr` skill can push commits and post GitHub reviews. Never start it from these commands. In Pi it requires explicit `/skill:ponytail-task-to-pr` invocation.
