# AGENTS.md

This file provides guidance for coding agents working in this repository.

## Project

**AiKit** — a kit of AI tools.

This is a collection of tools, agents, skills, and templates for working with AI
agents. The repo is being assembled incrementally as tools are collected.

## Layout

- `harness/`: agent settings and extensions. `harness/agents.toml` is authoritative.
- `modules/`: base, code, spec, dev, extra, util, solver, paper, review, research.
- `persona/`: custom system prompts. `opt/`: references and optional submodules.
- `deploy/`: Python implementation, TOML catalogs and generated exports.
- `aikit`: unified CLI. `upstream.toml`: verified origins. `docs/`: reports and guides.

## Guidelines

- Keep the README as the source of truth for what is collected.
- When adding a new tool/agent/skill, follow the section it belongs to in the
  README and create/update the matching directory.
- Follow the naming conventions used in the README (kebab-case, lowercase).
- If a README section is empty (e.g. `#### opencode`), it means that entry has
  not been filled in yet — leave it or document as you add content.
- Prefer small, focused files over monoliths. Each tool/agent gets its own
  directory with its own documentation.

## Workflow

1. Read `README.md` first to understand where something fits.
2. Check whether a directory already exists before creating files.
3. Add or update content under the appropriate top-level directory.
4. Keep this file in sync when the layout changes materially.
5. Run `./aikit gen --force` after TOML changes. Never hand-edit generated exports.
6. Run `./aikit check --quick` and preview changes with `./aikit deploy --dry-run`.
   Do not deploy to a live target without permission.
