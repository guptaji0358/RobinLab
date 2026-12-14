# Robot continuous learning — planning folder

Status (2026-12-12): **assessment and plan only. No runtime code written.**

This folder holds the technical plan for turning the corner bot into an experience-driven agent.
It is written so development can continue milestone by milestone without the original brief.

| File | Purpose |
| --- | --- |
| `01-assessment.md` | What the existing robot does, what is partial, what is missing, what to keep, fix, replace. |
| `02-architecture.md` | Target architecture, memory categories, lifecycle mapping, data flow, guardrails. |
| `03-research.md` | Technology decisions (what to use, what to skip) and open-source candidates. Licences to verify before reuse. |
| `04-roadmap.md` | Milestones M0–M6 with the required fields: objective, modules, data flow, dependencies, tasks, tests, acceptance. |
| `05-evaluation.md` | Experiments A/B/C and metrics, with pass criteria. |

Related existing docs: `scripts/docs/BOT-INTELLIGENCE.md` (feasibility, partly out of date — see assessment §6).

## Next step

Milestone **M1 — Experience record and outcome scoring** (see roadmap). It is the smallest useful
change: it adds structured episode logging and a measurable baseline, without changing behaviour.
