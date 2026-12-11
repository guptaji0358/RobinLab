# Corner bot: autonomous intelligence — feasibility and architecture

Status: **stages 1–4 (inspection, feasibility, gap list, design). No runtime code written yet.**
Scope of this document: what the existing bot can and cannot do, what the website can offer as a
world, and a proposed architecture that builds on what is already there.

## 1. What exists today (inspected 2026-12-11)

| Piece | File | What it does |
| --- | --- | --- |
| Viewer | `scripts/root/js/bot.js` | Mounts a `<model-viewer>` (vendored 4.4.0) in the bottom-right corner. GLB is fetched from a public Vercel Blob URL (`scripts/root/js/links.js:76`), not from the repo. |
| Executor | `scripts/root/js/bot-companion.js` | Plays one GLB clip at a time. 6 idle clips (blink, look L/R, head tilt, eye dart, look around) and 8 expressions (`EXPR_*`), priority idle < reaction < expression, cooldowns, inactivity → `EXPR_Sleepy`, greeting on return visit. |
| Learner | `scripts/root/js/bot-brain.js` | The only learning code. Softmax over `value + novelty`, where novelty decays with recent repeats (habituation). After a choice it watches 4 s for engagement (move/click/scroll) and nudges the value. Stored in `localStorage` key `rl-bot-brain`, capped at 40 recent choices. |
| Memory | `localStorage` only | `rl-bot-brain` (values, counts, visits), `rl-bot-last-visit`. No IndexedDB. |

Observations that change the design:

1. **The renderer is `model-viewer`, not Three.js.** There is no `three` reference anywhere in
   `scripts/root`. `model-viewer` wraps three.js internally. Direct bone or material control would
   have to go through model-viewer's exposed scene, which needs verification before we rely on it.
2. **The bot's whole repertoire is 14 authored clips.** Everything it does is a clip choice. This is
   why behaviour looks scripted: the learner only chooses the order and timing. Procedural movement
   (bone-level look-at, breathing, procedural gestures) is not present.
3. **The "world" is the website.** There are no 3D props, rooms or objects in the scene. The
   robot can only perceive page state it can read: scroll position, viewport, pointer, visibility,
   which project cards exist, time of day, and return visits.
4. **Learning is real but tiny.** `bot-brain.js` changes future choice probabilities, so it meets the
   "measurable change in future behaviour" bar. It has one context (none) and one reward signal
   (engagement). It has no episodic memory, no context, and no personality.
5. **`/root/bot.glb` (122 MB) sits untracked at the repo root.** It must stay out of git. The
   deployed model is the Blob URL. Do not commit it.
6. **Persistence is `localStorage`**, which is synchronous, about 5 MB per origin, and holds only
   strings. It is adequate for the current state but not for an event log.

## 2. Feasibility

| Capability | Feasible now? | Notes |
| --- | --- | --- |
| Contextual choice from page state | Yes | Pure JS. Context = scroll band, time since last visit, idle time, visitor activity. |
| Learned preferences per context | Yes | Contextual bandit (Thompson sampling or UCB) over a small table. Small enough to run every frame at no cost. |
| Episodic memory with retention | Yes | Ring buffer plus importance score; older events are summarised into counts, not raw logs. |
| Semantic memory (what is where, what responds) | Yes | Per-section and per-card familiarity and response counters. |
| Procedural memory (learned sequences) | Yes, as data | Sequences of primitives stored as JSON and scored by outcome. Never code. |
| Procedural movement (bone-level) | Partial | Needs model-viewer scene access; verify first. Not required for stage 5. |
| Personality that emerges | Yes | Derived slowly from preference history. Only the initial prior is hardcoded. |
| Persistence in IndexedDB | Yes | Replace the `localStorage` blob with IndexedDB when the event log arrives; migrate once. |
| Running while the tab is closed | No | Be honest: the robot only runs while the page is open. On return, reconcile elapsed time by decaying needs and resuming. Do not claim background life. |
| Capability generation via Claude | Not in-browser | Claude proposes JSON candidates offline. The page only validates and sandboxes them. |
| Offline operation | Yes | Everything above is local. The site already works offline once the model is cached. |

Not worth building: a neural network or deep RL agent. Nothing here needs it, it cannot be
inspected in a website, and the state space is far too small to justify it.

## 3. Gaps against the brief

- No world model beyond clips and scroll.
- No drives or needs, so there is nothing to satisfy and no intrinsic motivation.
- No context in the learner.
- No episodic or semantic memory; only per-option values.
- No personality layer.
- No primitive library for composing new activities; only whole clips.
- No safe candidate-behaviour path, no evaluation harness, no reset or pause control.
- No inspection UI (the brief requires pause, reset and inspect controls).

## 4. Proposed architecture

Keep the existing executor and learner. Add layers above them. Each layer is a plain JS module with
no framework, following the existing IIFE + `window.*` pattern.

```
 page state ──► Perception ──► World model ──► Drives ──┐
                                                      ▼
 Episodic / semantic memory ◄── Self-evaluation ◄── Goal & option generator
          │                          ▲                 │  (primitives + clips + learned macros)
          ▼                          │                 ▼
   Personality prior        Contextual bandit ──► Scheduler ──► Executor (bot-companion.js)
                                                             │
                                                             ▼
                                                     model-viewer clips
```

Modules, proposed filenames under `scripts/root/js/bot/`:

1. **perception.js** — reads page state only: scroll band, viewport, pointer, visibility, card
   positions, idle time, visit gap. Read-only. No DOM writes.
2. **world.js** — a registry of *affordances*: things the robot can look at or react to, each with a
   location and the primitives it supports. Sections and project cards are data, added by
   registration, not by hardcoding.
3. **drives.js** — four needs in [0, 1]: curiosity, comfort (rest), sociability (visitor
   presence), and stimulation. Each decays with time and rises with boredom or novelty. These feed
   the context, so the robot has reasons, not only randomness.
4. **primitives.js** — the action vocabulary. A primitive is a clip, an expression, a look-at
   target, a wait, or a pause. Each has preconditions (for example, a clip that cannot interrupt a
   higher priority) and a cost in time.
5. **options.js** — generates candidate activities. A candidate is a short sequence of primitives,
   built from the registry. Sequences that have been learned (macros) are also candidates.
   Candidates are data, so they can be stored and scored.
6. **bandit.js** — contextual learner. Context = a small discretised vector (drives, scroll band,
   time of day, visitor activity). Arms = candidates. Thompson sampling with a Beta prior per
   arm-context pair, which handles the noisy engagement signal. This replaces the current
   `bot-brain.js` logic and keeps its API as a thin wrapper, so nothing breaks.
7. **memory.js** — three stores, in IndexedDB:
   - *episodes*: a bounded ring of recent events, with an importance score. When full, low-score
     events are merged into summary counts and dropped.
   - *semantic*: counters per affordance (exposures, engagements, last seen).
   - *procedural*: learned macros, each with its score history and a version number.
   Retention: episodes capped (for example 300), summaries kept indefinitely but small, macros
   pruned when their score falls below a threshold for long enough.
8. **evaluate.js** — self-evaluation. Outcome = engagement, drive change, and novelty, combined into
   a single number in [-1, 1] with weights stored in config. Writes to the bandit and the episode
   log.
9. **personality.js** — a trait vector (for example playful, shy, curious, calm) that starts from a
   neutral prior and moves slowly with the bandit's learned preferences. Traits change *which
   candidates are chosen*, never the model or colours. Exposed for inspection.
10. **sandbox.js** — validates candidate macros. Accepts only JSON that references known primitives,
    within time and length limits, and never evaluates code. A candidate is trialled for a fixed
    number of activations, then retained or rejected. Every retained macro is versioned and can be
    rolled back.
11. **control.js** — pause, resume, reset (wipes IndexedDB stores and reverts to the prior) and a
    small inspect panel showing drives, top preferences, recent episodes and macros. Off by default
    for visitors; enabled with a query flag or keyboard shortcut.

The existing `bot-companion.js` becomes the executor and is the only module that calls
`viewer.animationName`. Everything else requests activities through the scheduler.

### Claude's role

Offline and optional, and never in the loop. Claude is used to:

- review and propose new primitives or macro JSON, which a human then commits as data;
- review the evaluation metrics and suggest weight changes;
- write tests and tooling.

The page makes no network calls for behaviour. Nothing a visitor does is sent anywhere.

### Safety rules (from the brief, applied here)

- No `eval`, no dynamic script loading, no DOM writes from the learner.
- No personal data stored beyond counters and short event summaries, all local.
- Reset and pause are one click away, and reduced-motion is respected by the executor.
- Resource budget: at most one decision per 2 seconds, bounded IndexedDB size, no extra render
  loop (the viewer owns the frame loop).

## 5. Proposed build order (stage 5 onward, not started)

1. Read-only **perception + world registry + drives** with a unit test for the decay maths.
2. **memory.js** on IndexedDB with migration from `rl-bot-brain`, plus the retention test.
3. **bandit.js** with context, behind the existing `RLBrain` API, with an A/B harness that replays
   synthetic visitor traces and checks that the choice distribution changes with experience.
4. **options + primitives** and the first procedural macros composed from existing clips.
5. **evaluate + personality** and the inspect panel.
6. **sandbox** for candidate macros, plus rollback.

Each step ships with `scripts/tests/*.test.mjs` (the existing Node test pattern).

## 6. Decisions the owner needs to make

1. **Renderer:** keep `model-viewer` (current, safe) or move to raw Three.js for bone-level control.
   Recommendation: keep `model-viewer` and verify scene access first.
2. **Storage:** migrate `localStorage` to IndexedDB now, or keep `localStorage` until the event log
   is needed. Recommendation: migrate in step 2.
3. **Visitor data:** the learner stores counters locally only. Confirm this is acceptable, and
   whether the inspect panel should be visible to visitors or only the owner.
4. **Scope of "world":** the page-based world is what the site can support. A richer 3D room would
   need new assets (props, a floor, a set) that do not exist in the repo today.
5. **Background life:** confirm that "resumes on return" is the expectation, since true background
   simulation is not possible in a closed tab.

## 7. Measurement plan (stage 7–8, not yet)

Learning counts only if behaviour changes. The harness will record, per context, the choice
distribution in the first and last N decisions of a synthetic visitor trace with a known preference.
It must show a statistically clear shift toward the preferred arm, and must show no shift when the
reward is random. Any claim in the UI or the docs will cite that measurement.
