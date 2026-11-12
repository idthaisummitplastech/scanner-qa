# Project tooling guide

Version 1.0 — 2 November 2026 — status: setup verified with limitations recorded in [QA](qa-report.md).

## Responsibilities

| Component | Version | Status and location |
| --- | --- | --- |
| BMAD-METHOD | Stable 6.12.4 | Primary project workflow; `_bmad/`, 29 skills in `.agents/skills/bmad-*` |
| Superpowers | 7.0.1 | Five global support skills, explicitly invoked; `C:/Users/user/.codex/skills/` |
| GitHub Spec Kit | Stable 1.2.5 | Global CLI available and local reference; project workflow not initialized |
| OpenSpec | Stable 1.16.0 | Global CLI available and local reference; project workflow not initialized |
| Graphify | 0.9.100 with SQL extra | Isolated global CLI and project skill in `.codex/skills/graphify/`; optional support |
| codebase-memory | Existing installation | Primary tool for structural exploration and code relationships |

Reference repositories are stored in `C:/Users/user/.codex/reference-repos/`, outside the project Git repository. Its `registry.json` records versions, commits and index status. Project setup state is also recorded in [setup-state.json](setup-state.json).

**Spec Kit reference limitation:** the checkout and CLI are stable 1.2.5, but the reference graph refresh was cancelled after extraction failed to complete and logs recorded parser crashes. The `ref-spec-kit` graph still represents the previous development snapshot. Read the stable checkout directly; do not use the old graph as evidence for version 1.2.5. The other three reference graphs are ready with limited fast-mode coverage.

Workflows are not all enabled together. Explicit approval of the actual PRD and flow remains mandatory before application implementation. IRQ documents in `docs/product/irq-reporting/` remain draft v0.2; requester answers and implementation approval are outstanding.

## Installation and configuration

BMAD was installed using the official `bmad-method@6.12.4` installer, the `bmm` module and `codex` integration, without shims. Team configuration is in `_bmad/custom/config.toml`; personal `config.user.toml` files are ignored by Git. Communication is in Bahasa Indonesia, and requester documents must have complete EN and ID versions. Planning and implementation artifacts use the existing project documentation locations.

Superpowers was installed with the official Codex `skill-installer` helper from tag `v7.0.1`. Only these five skills were installed: `systematic-debugging`, `test-driven-development`, `verification-before-completion`, `requesting-code-review`, and `receiving-code-review`. The Superpowers bootstrap lifecycle is not enabled. All five have `allow_implicit_invocation: false` metadata; project instructions also require explicit use.

The isolated `uv 0.13.6` runtime is at `C:/Users/user/.codex/tools/bmad-python/Scripts/uv.exe`. Graphify was installed using `uv tool install` with the official package `graphifyy[sql]==0.9.100`. Its CLI is at `C:/Users/user/.local/bin/graphify.exe`, with its environment at `C:/Users/user/AppData/Roaming/uv/tools/graphifyy`. Both executable directories were added to the user PATH; open a new terminal to inherit them. No application dependencies were added.

Spec Kit is available through the official `uv tool` installation from `git+https://github.com/github/spec-kit.git@v1.2.5`, with executable `C:/Users/user/.local/bin/specify.exe`. OpenSpec is available through the global npm package `@fission-ai/openspec@1.16.0` at `C:/laragon/bin/nodejs/node-v22/node_modules/@fission-ai/openspec`, using `openspec.cmd`. Both CLIs passed version and help checks. They are available for optional use; no `specify init`, `openspec init` or additional project workflow was run.

The identified Graphify repository is [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify), with the PyPI package `graphifyy` (two y characters). Project integration used `graphify install --project --platform codex`. The installer-created PreToolUse hook was removed after verifying that it contained only the Graphify hook, and upstream Graphify-first instructions were adapted to preserve codebase-memory priority. No Graphify watcher, additional MCP server or Git hook was enabled. Re-running the installer may recreate upstream configuration; inspect hooks and AGENTS.md after updates.

## Usage

- BMAD orientation: request `$bmad-help`. To continue the existing PRD, use `$bmad-prd` and point to the existing documents; avoid recreating scope unnecessarily.
- After scope approval, select the appropriate BMAD skill. Explicitly invoke Superpowers helpers when useful, such as `$systematic-debugging` or `$verification-before-completion`.
- Spec Kit/OpenSpec: read only relevant reference sections. Initializing another workflow requires a separate instruction; do not automatically run several lifecycles.
- For code structure, use the `codebase-memory` skill, check project identity, freshness and coverage, and inspect source where index coverage is missing.
- Use `$graphify` only when Graphify has been selected for that task. These commands rebuild the local code graph without an LLM backend:

```powershell
$env:GRAPHIFY_BACKEND = 'none'
graphify extract . --code-only --max-workers 2
graphify query 'PublicScanner' --budget 500
```

If an older terminal has not inherited the PATH update, use the absolute CLI path above. `.graphifyignore` limits extraction to relevant code; `.gitignore` is still respected. Do not use `--no-gitignore`, enable semantic extraction, or include secrets, dependencies, uploads, build outputs or reference repositories.

The latest local graph contains 85 code files, 450 nodes and 1,090 edges. The TSX parser reports partial extraction in `client/src/pages/VideoManagement.tsx` around line 599; CSS/BAT files and documents are not covered. The graph does not establish code correctness or completeness. Verify material query results against source.

## Resuming in the next chat

Use this instruction:

> Read the global rules, project AGENTS.md, docs/tooling/SETUP.en.md and qa-report.md. Stable BMAD is primary; Superpowers provides explicit helpers, Spec Kit/OpenSpec are references, and codebase-memory is the primary structural tool. Read the existing IRQ PRD, flow, approval log and QA. Report current status and outstanding decisions. Do not implement features before scope approval or reinstall tools that are already available. Communicate in Bahasa Indonesia.

Codex discovery found 29 BMAD skills, five Superpowers skills and Graphify without errors. If an older session does not show them, start a new session before considering reinstallation. Tool preparation and indexing do not guarantee quota savings or bug-free results.

## Official sources

[Stable BMAD](https://github.com/bmad-code-org/BMAD-METHOD/tree/V6.12), [BMAD installation](https://docs.bmad-method.org/start/install-bmad/), [Superpowers](https://github.com/obra/superpowers), [Spec Kit](https://github.com/github/spec-kit), [OpenSpec](https://github.com/Fission-AI/OpenSpec), [Graphify](https://github.com/Graphify-Labs/graphify), [uv](https://docs.astral.sh/uv/getting-started/installation/), and [Codex skill metadata](https://learn.chatgpt.com/docs/build-skills).
