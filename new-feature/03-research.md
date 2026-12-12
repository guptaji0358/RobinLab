# 03 — Research and technology decisions

Method: desk review of the existing code only. **No external sources were fetched in this pass.**
Licence and version checks for every candidate below are still to do before any reuse (marked TODO).
Nothing here is copied from third-party code.

## 1. Decisions by technology

| Technology | Decision | Reason |
| --- | --- | --- |
| LLM reasoning | **Defer.** Optional adapter interface only (M7). | No backend for the bot; per-visit cost; rules over logged fields are enough until M3 proves otherwise. |
| NLP / intent | **Skip for now.** | Visitors do not issue instructions; the signal is page interaction. Revisit if a chat input is added. |
| RAG / vector search | **Defer to M4 evaluation.** Start with keyed retrieval on (context key, option). | Store is tiny (≤300 episodes, tens of lessons). Embeddings add a model download (tens of MB) to a visitor's page, which conflicts with the CPU/RAM goal. Add only if keyed retrieval misses in the M4 test. |
| Embedding model | **Defer** (same reason). If needed: a small sentence-embedding model in a Web Worker, lazy-loaded. | TODO: check model size and licence at that time. |
| Persistent memory | **Keep** IndexedDB via `memory.js`. | Already built, tested, async. |
| Working memory | **In-memory object** per page. | Nothing to persist. |
| Episodic / semantic / procedural | **Keep** the existing store split; add `lessons`. | Matches the brief's categories. |
| Knowledge graph | **Skip.** | Contexts are a few discrete fields; a table is the graph. |
| Reflection | **Rule-based first** (M2–M3). LLM reflection deferred. | Deterministic, testable, cheap. |
| Agentic planning | **Skip.** | The robot has 14 clips and a bounded action set; a planner adds nothing measurable. |
| Tool-use learning | **Map to macros** (M6) through `sandbox.js`. | Already designed. |
| Workflow optimisation | **Covered by M6** (sequence mining over episodes is simple counting). | No library needed. |
| Feedback-driven learning | **Keep** bandit + evaluate. | Works. |
| Reinforcement learning | **Skip.** The contextual bandit is the justified form for this action space. | RL needs far more episodes than one visitor session gives. |
| Fine-tuning / weights | **Reject.** | No dataset; violates "no silent weight change". |

## 2. Open-source candidates (to evaluate, not adopted)

These are the kinds of projects the brief names. None is a dependency today. Each would need a
licence check (TODO) and a justification against "do not add unnecessary dependencies".

| Area | Candidate | Use | Verdict |
| --- | --- | --- | --- |
| Contextual bandits | Our own `bandit.js` | — | Keep. A library would be heavier than 171 lines. |
| Agent memory patterns | Generative Agents-style reflection (academic pattern, not a dependency) | Reflection-on-episodes idea | Use the idea; implement rules ourselves. |
| Vector search (if ever needed) | Small in-browser ANN or brute-force cosine over ≤1k vectors | M4 fallback | Brute force first; a library only if >1k items. TODO: licence. |
| Persistence | `idb` wrapper | IndexedDB ergonomics | Not needed; `memory.js` adapter already wraps it. |

## 3. Rejected for this site

- Server-side vector DBs, hosted memory services: need a backend and send visitor behaviour off-device.
- Heavy agent frameworks: they assume a server-side loop with tools and a text interface.

## 4. Licence and attribution rules for this work

- Record every reused component in `new-feature/03-research.md` §2 with name, version, licence, source URL.
- Keep upstream copyright headers. Do not paste code from sources whose licence is unknown.
- Prefer our own code for anything under ~200 lines.
