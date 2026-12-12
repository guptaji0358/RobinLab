# 01 — Architectural assessment of the existing robot

Inspected 2026-12-12 on branch `editorial-studio-theme`. Baseline: `node --test tests/bot-*.test.mjs`
→ **66 tests, 66 pass**.

## 1. Inventory

| Module | Lines | Role | Persistence |
| --- | --- | --- | --- |
| `scripts/root/js/bot.js` | 146 | Mounts `<model-viewer>`, loads GLB from Vercel Blob (`links.js:76`) | none |
| `scripts/root/js/bot-companion.js` | 353 | Executor: plays one GLB clip at a time, idle / reaction / expression priorities, cooldowns | none |
| `scripts/root/js/bot-brain.js` | 267 | Glue: choose / observe / visits, uses bandit + memory | `localStorage` `rl-bot-bandit` (v2) |
| `scripts/root/js/bot/bandit.js` | 171 | Contextual Thompson-sampling bandit, discount, habituation | in-memory state (serialised by brain) |
| `scripts/root/js/bot/memory.js` | 257 | Four stores: episodes (cap 300), semantic counters, procedural macros, meta. Async adapter; IndexedDB in browser, Map in tests | IndexedDB `rl-bot` |
| `scripts/root/js/bot/evaluate.js` | 51 | Pure outcome score in [-1,1] from engagement, drive relief, novelty | none |
| `scripts/root/js/bot/sandbox.js` | 116 | Macro proposals as JSON text → shape check → trial runs → promote/reject, rollback | pure state |
| `scripts/root/js/bot/drives.js` | 78 | Internal drives (urgency 0–1) | none |
| `scripts/root/js/bot/perception.js` | 68 | Page state: scroll, visibility, idle, visit gaps | none |
| `scripts/root/js/bot/world.js` | 78 | Affordance registry (what the robot can act on) | none |
| `scripts/root/js/bot/primitives.js` | 70 | Whitelisted primitive actions a macro may name | none |
| `scripts/root/js/bot/options.js` | 99 | Option set for choose() | none |
| `scripts/root/js/bot/personality.js` | 95 | Trait config | none |
| `scripts/tests/bot-*.test.mjs` | 9 files | Unit tests, headless loader with fake IndexedDB | — |

## 2. What already works (preserve)

- **Learner with a real feedback loop.** `choose → observe(outcome)` changes future choice
  probabilities. Tested.
- **Evaluation is pure and separated** (`evaluate.js`). Weights are config, not learned. Good.
- **Memory is already structured**, not a chat log: typed stores, a bounded episode log with
  importance, summary counts kept when raw events are folded out, migration from the old blob.
- **Safe self-modification path exists in principle.** `sandbox.js` never evaluates code, checks
  shape against whitelisted primitives, requires trial runs before promotion, and keeps rollback.
  This is exactly the "explicit validation and approval" pattern the brief asks for.
- **Privacy stance:** everything is local to the browser; nothing is sent anywhere.

## 3. Partially implemented (improve)

| Gap | Evidence | Why it matters |
| --- | --- | --- |
| Episodes are written but never read back | `bot-brain.js:235` calls `memory.record(...)` per scored activity and `bot-brain.js:239` bumps semantic counters. Nothing reads episodes or semantic counts when choosing (`bot-brain.js:113` only reads semantic for display/state). | Experience is recorded but not used, so the robot does not yet "retrieve and apply" anything. The record is also thin: kind, subject, outcome score, no context, no action sequence, no evidence. |
| Bandit has one practical context | `bot-brain.js` builds a context key from page state, but the bandit has no reward other than engagement | One signal (engagement) cannot tell "the clip was liked" from "the visitor scrolled for their own reasons". |
| Macros (procedural memory) have no producer | `sandbox.propose` accepts text, but no code generates candidates | The promotion path is untested in practice; there is nothing to promote yet. |
| Evaluation weights are hand-set | `DEFAULT_WEIGHTS` in `evaluate.js` | Fine for now; needs the harness in `05-evaluation.md` to justify them. |
| Documentation drift | `scripts/docs/BOT-INTELLIGENCE.md` says "No runtime code written yet" and describes a softmax learner and `localStorage` only. Both are out of date (bandit + IndexedDB now exist). | Update it in M1 so the next agent is not misled. |

## 4. Missing (implement)

1. **Experience record** — one structured record per task/activity: intent/context, action taken,
   outcome, evidence, timestamps. (M1)
2. **Outcome attribution** — which choice contributed to the outcome, with confidence labels
   (confirmed / hypothesis / assumption). (M2)
3. **Lesson store with confidence and provenance** — a lesson is a hypothesis until it is
   re-validated on later experience. Contradictions are recorded, not silently overwritten. (M3)
4. **Retrieval** — given a new context, return the relevant lessons and past episodes and feed them
   into `choose()` as priors. Start with deterministic keyed retrieval; add embeddings only if
   keyed retrieval measurably misses. (M4)
5. **Validation loop** — after a lesson is applied, measure whether it improved outcomes against a
   holdout/control, and demote it if not. (M5)
6. **Skill extraction** — turn repeated successful sequences into candidate macros and send them
   through the existing sandbox. (M6)

## 5. Not present and not needed now

- LLM calls. The robot runs in the visitor's browser on a static site with no backend for it. An LLM
  reflection step would need a server endpoint, cost per visit, and privacy review. Defer until
  M3 shows that rule-based reflection is the bottleneck. The brief asks for local processing first.
- Model fine-tuning or any change to GLB weights. Not justified: there is no training dataset, and
  the brief forbids silent weight changes anyway.
- Knowledge graph, reinforcement learning beyond the bandit. No problem here needs them yet.

## 6. Replace / refactor

- Nothing needs replacing. `bot-brain.js` is the only place that mixes concerns (glue + storage
  + migration). Split storage out only when M1 needs it; do not refactor ahead of need.
- `BOT-INTELLIGENCE.md` should be rewritten, not extended.

## 7. Repo hygiene noticed (not touched)

- `bot.glb` (repo root, untracked, ~122 MB) and `scripts/projects_service/projects.db.bak` are
  untracked. Keep them out of git.
- `scripts/tests/bot-consequence.test.mjs`, `bot-experience.test.mjs`, `bot-familiarity.test.mjs`
  and `scripts/tests/helpers/` are untracked. They pass, but they are not committed.
- CLAUDE.md says hand-written files go under `scripts/`. This plan is under `new-feature/` at the
  repo root because that is the folder the brief asked for. Move it if you prefer.
