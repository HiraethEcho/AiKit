# AiKit maintenance run

Start: 2026-12-19 17:32:18 Asia/Shanghai. Deadline: 18:32:18, same timezone.
Approved scope: repo and isolated test directories only. No commits, push or live deployment.
Complete: “Stop and report after verification”. Incomplete: “Finish current milestone, then report”.
Preserve pending edits. Do not print credential values or upload local files.

| Phase | Status | Decision and evidence |
| --- | --- | --- |
| 1. Deployment | Done | Three regressions failed before repairs and passed after. Corrected paths, kept legacy qualified IDs for moved resources. 286 entries match disk. Seven Pi packages match local settings in order. Removed unconditional trust from template. Exports regenerate after presets. |
| 2. Inventory | Done | 456 Markdown resources inventoried; two module skill failures repaired. Audit passes with review findings below. |
| 3. Consolidation | Done | Old Lua/TS doctors read stale exports; Bash needed missing jq. Twenty comparisons matched Python before replacing engines. Preserve line and fzf pickers, Bash positional targets and reviewed backups. TypeScript gen now delegates to the complete generator, not the old partial manifest.ts-gen.json. Eight tests pass including conflicts, idempotence and invalid settings. |
| 4. Upstreams | Done | Verified nine sources: five match, four differ (AAR, PaperReading, Writing, co-mathematician). Tested live Writing diff and offline error handling. Pins unchanged. Modes are review labels, not permission to overwrite. |
| 5. Presets | Done | minimal 2, coding 25, spec 37, research 8, paper 31, full 45. All six deployed twice into temporary directories with no broken links or repeat backups. Nine exports regenerated. JSON and YAML agree; Lua tables load. |
| 6. CLI and verification | Done | Added ./aikit and documented setup, verification and read-only upstream checks. Full check passed: 13 core tests, 10 Pi tests, 15 board scenarios; 52 TypeScript files, 0 diagnostics. 198 review findings, no blocking audit errors. No live install, commit or push. |

## Inventory review

Scan scope: Git tracked files plus non-ignored pending additions (including the new PR skill).
The 286 selectable paths include skill bundles. File counts include nested skills, archived
copies and harness-specific agents. They are not a deployment count.

| Location | Skills | Agent/persona Markdown | Commands |
| --- | ---: | ---: | ---: |
| modules | 139 | 84 | 78 |
| harness | 7 | 21 | 9 |
| opt | 36 | 60 | 16 |
| persona | 0 | 6 | 0 |

- 60 identical-content groups. Duplicate name groups: 11 skills, 53 agents, 21 commands.
  Do not delete across harnesses. Review the planner, researcher, reviewer, scout and worker
  variants before combining them: tool/model policies differ. Keep Terse and ultracave
  separate. Pi's toolkit already supplies Terse.
- 27 descriptions exceed 512 characters. 17 skill names differ from folder names.
  Two MinerU variants overlap; one uses a nonportable name. Avoid changing external IDs
  without a migration. The report lists paths via `audit --json`.
- Repaired active research metadata and stale links to unbundled tools. Kept the malformed
  upstream snapshot in opt/mrs untouched. Two command files lack optional frontmatter.
- Audit heuristics: static Markdown links, selected old setup references, names, metadata,
  exact copies and policy differences. Not semantic proof of correctness. Secret checks
  cover common signatures in working-tree text files, not Git history or submodule contents.

