# AGENTS.md — RobinLabs

Project instructions for AI coding agents working in RobinLabs.
Full project details live in `.claude/CLAUDE.md`; file/function maps live in `.claude/memory/INDEX.md`.

## Context & Token Discipline (Lazy-Loading)

- **Do NOT load all skills, automations, or memory files upfront.**
- Read `.claude/memory/INDEX.md` first and open **only** the single map file your task needs (`frontend-map.md`, `backend-map.md`, `workflows.md`, `project-summary.md`, or `token-saving.md`).
- Load a skill's `SKILL.md` or run a LIAS automation **only when the user's request matches its trigger** below.

## Skills & Automations Router

### Skills (`.claude/Skills/`) — read `SKILL.md` only when triggered

| Trigger | Skill to load |
| --- | --- |
| Auditing or transforming website buttons to icons, tooltips, `aria-label` | `.claude/Skills/button-icon-transformation/SKILL.md` |
| Rating, testing, or reviewing the Code-Lens MCP server | `.claude/Skills/rate-codelens/SKILL.md` |
| Creating, spawning, or coordinating sub-agents / multi-agent teams | `.claude/Skills/sub-agent-creator/SKILL.md` |
| Building, configuring, or maintaining LIAS itself | `.claude/Skills/lias-local-intelligence-automation/SKILL.md` |

### Local Automations (`.claude/lias/`) — run instead of manual scanning

| Trigger | Command |
| --- | --- |
| Route any deterministic task or project-knowledge query | `python .claude/lias/cli.py route "<request>"` |
| Check Python, Git, Node, and Wrangler toolchain health | `python .claude/lias/cli.py run env-check` |
| Count files, languages, and lines across RobinLabs | `python .claude/lias/cli.py run source-file-stats` |
| Stage, commit, and push specific paths (only when user asks) | `python .claude/lias/cli.py run git-commit-push` |
| Search verified project knowledge / record durable facts | `python .claude/lias/cli.py knowledge search "<q>"` / `learn note "Confirmed: <fact>"` |

Rules when using LIAS:
- If `route` returns `action: automation`, use its structured output without reading scanned files into context.
- If `route` returns `action: knowledge`, answer from `matches` and cite provenance.
- If `route` returns `action: unmatched`, proceed with normal tools (preferring CodeLens MCP for code exploration when available).

## Core Repo Rules

- **Single publish root**: Cloudflare Pages publishes only `scripts/root/` (plus `scripts/functions/`).
- **Single copy of projects**: Projects live in `scripts/root/projects/<Name>/` — never create a top-level `projects/` copy.
- **Dual API**: `/api/collection/*` exists in both `scripts/functions/api/collection/[[path]].js` (prod) and `scripts/dev_server.py` (local); keep both in sync.
- **Deploy**: Manual via `deploy.bat` (or `wrangler pages deploy`); `git push` does not deploy.
- **Testing**: `node --test scripts/tests/` (and follow the Independent Testing and Evaluation policy in `.claude/CLAUDE.md` when asked to test/evaluate).
