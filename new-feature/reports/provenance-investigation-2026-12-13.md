# Provenance investigation — Experiment C (0.632) and Experiment A (identical figures)

Written 2026-12-13, against HEAD `913b3a0` (branch `editorial-studio-theme`). Investigation only.
No experiment was started, no threshold changed, no module or harness edited, nothing reverted,
nothing committed. Original reports are untouched. This file is new and uncommitted.

Companion to `v2-provenance-audit.md` (written earlier today). Decision on tie fix v2 is pending with the owner.

## 1. Commits used

| Label | Commit | `bot/` dir vs. pre-v2 | Notes |
| --- | --- | --- | --- |
| Pre-v2 | `3037a0e^` (= `6d4aa5d`) | baseline | `bandit.js` keeps `Math.max(0, …)` lower clamp |
| v2 | `3037a0e` | differs in **one file only**: `bandit.js` (3 insertions, 1 deletion) | clamp removed |
| HEAD | `913b3a0` | same as `3037a0e` (no bot changes after it) | contains `experiment-ac.mjs` |

`git diff --stat 3037a0e^ 3037a0e -- scripts/root/js/bot` → only `bandit.js`.
`git diff --stat 3037a0e 913b3a0 -- scripts/root/js/bot` → empty.

## 2. Method

Each commit was extracted with `git archive` into the session scratchpad
(`C:/Users/lenovo/AppData/Local/Temp/claude/s/735512544787/scratchpad/prov/`). The committed harness
`scripts/tests/experiment-ac.mjs` (byte-identical to its version in `913b3a0`) was copied into each
archive and run unmodified. Nothing in the repo working tree was touched.

## 3. Experiment C — 0.632 is resolved

| Code state | Harness | Lessons (kept) wave picks | Control wave picks | Repeat reduction | Source of the number |
| --- | --- | --- | --- | --- | --- |
| `3037a0e^` (pre-v2) | committed `experiment-ac.mjs`, seeds 1–20 | 74 | 171 | **0.567** | `exp-ac-result.md` (committed `913b3a0`) — **reproduced today** |
| `3037a0e` (v2) | same | 63 | 171 | **0.632** | `m4-acceptance.md` (untracked) and the follow-up sanity check — **reproduced today** |
| `913b3a0` (HEAD, = v2 bot code) | same | 63 | 171 | **0.632** | reproduced today |

**Conclusion.** The 0.632 is not a different harness, seed set or a copy error. It is the effect of
the v2 clamp removal on the same committed harness. The control arm is unchanged (171) because it has
no priors and so never sees a negative prior. Only the kept arm moves (74 → 63).

Corrections to the wording in the existing documents:

- `m4-acceptance.md` says the numbers changed "because the code and harness changed". The **harness did not change**; only `bandit.js` changed (v2).
- `exp-c-followup-prereg.md` says 0.632 is "on the code as it stood at the M4 acceptance check" and that the code changed "since then". That is literally true for timing, but it means the 0.632 is a **v2 result**, not a pre-v2 result. The follow-up's own primary run (0.624, seeds 41–60) was also made on v2 code (its prereg says so: "HEAD 913b3a0 plus the tie fix in 3037a0e").

Both values stand as reported. Both fail the pre-registered threshold of 0.80. Neither result is used to pass anything.

## 4. Experiment A — identical figures are explained, and they are real

Committed harness, archives on `3037a0e^` and `3037a0e`:

- Summary: both give gap 0.116, t 5.837, kept 0.472, cleared 0.356.
- Pick-level check (the same committed logic, dumping every pick): comparing the two archives per seed:

| Arm | Seeds with any pick differing between pre-v2 and v2 (of 20) |
| --- | --- |
| A kept (lesson priors, 300 activities) | **0 of 20** |
| A cleared (no priors) | **0 of 20** |
| C injected failure, kept | 15 of 20 |
| C injected failure, control (no priors) | 0 of 20 |

So the A identity is a genuine invariance: over all 40 seed-arms the v2 clamp never changed a single choice.
The likely reason is that the clamp only changes a draw when a prior is pushed below zero, and in Experiment A
the blink prior is never negative enough to matter, because `wave` (engagement 0.8) always has the
higher draw. I did not instrument the bandit to prove that mechanism; the pick-level result is what is verified.

The identical A figures therefore do **not** indicate a copy error or a stale harness. The A line in
`exp-ac-result.md`'s provenance note ("this coincidence is unexplained") can now be closed with this evidence.

## 5. Other results that depend on v2 (important for the decision)

| Result | Code it was run on | Status |
| --- | --- | --- |
| Exp C 0.567 (committed) | pre-v2 | reproducible from committed code |
| Exp C 0.632 (m4, untracked) | v2 | reproducible from committed code |
| Exp C follow-up 0.624 (seeds 41–60, untracked) | v2 | **depends on unapproved v2** |
| Exp B coarse-key held-out 0.056 (seeds 121–140, untracked) | v2 | **depends on unapproved v2**; harness and result untracked |
| Exp C2 v2 primary 0.837 (seeds 61–80) | v2 | from scratchpad copies, **not reproducible** (scratchpad empty; committed `experiment-c2.mjs` hard-codes seeds 21–40) |

If v2 is rejected, the C follow-up and the B-coarse held-out result must be re-run on pre-v2 code before
they can be cited against the pre-v2 baseline. This is not done here.

## 6. Test counts (acceptance docs)

- Committed state `913b3a0`, `node --test scripts/tests/bot-*.test.mjs` on a `git archive` snapshot: **131 / 131 pass**, re-run today.
- Working tree adds `scripts/tests/bot-m2-labels-acceptance.test.mjs` (untracked, 2 test cases): **133 / 133**.
- `m4-acceptance.md` cites "133 / 133 pass" as the result of the current code. That figure includes an untracked file and must be labelled as such, or corrected to 131 committed + 2 untracked.

## 7. Status of the untracked items

| Item | Status |
| --- | --- |
| `scripts/tests/bot-m2-labels-acceptance.test.mjs` | Untracked. Expected labels were written from the rule definitions before the file was run (header says so). Not part of committed evidence. |
| `scripts/tests/experiment-b-heldout-coarse.mjs` + `exp-b-coarse-heldout-{prereg,result}.md` | Untracked. Run on v2 code (see §5). Not re-run in this investigation. |
| `scripts/tests/experiment-c-followup.mjs` + prereg/result | Untracked. Run on v2 code. Not re-run here. |
| `m4-acceptance.md`, `m2-labels.md`, `m5-*`, `m6-*`, `m7-closure.md`, `ratings.md`, etc. | Untracked reports. Any figure in them that comes from an untracked harness is not committed-state evidence. |

Recommendation for the untracked set: commit the harnesses and their output together, in a commit that
records the code commit they ran on, **without editing** the existing result text. That keeps the history
and lets each number be traced.

## 8. Documents that need an appended correction (not yet made)

1. `m4-acceptance.md` — the "because the code and harness changed" line (§3); the "133 / 133" line (§6); the "current code" wording for B-coarse and C.
2. `exp-c-followup-result.md` — state explicitly that "current code" means v2 (`3037a0e`), and that the 0.624 and the sanity 0.632 are v2 results.
3. `exp-b-coarse-heldout-result.md` — same v2 dependency (already noted in its §code-state, but the pre-v2 consequence is not stated).
4. `exp-ac-result.md` provenance note — replace "unexplained" with the pick-level result in §4 (append, do not edit the original text).
5. `tie-fix-v2-result.md` — no change needed beyond the existing correction; it already says not applied / not approved.

These are appends only. I have not made them because the investigation was asked to come first.

## 9. Reproduction commands (for the record)

Run from the repo root, PowerShell:

```powershell
git archive 3037a0e^ scripts | tar -x -C <dir-pre>
git archive 3037a0e  scripts | tar -x -C <dir-v2>
```

Then copy `scripts/tests/experiment-ac.mjs` from `913b3a0` into each `<dir>` and run `node scripts/tests/experiment-ac.mjs` there.

## 10. Open items (not resolved here)

- Owner decision on tie fix v2: **pending**.
- C2 v2 primary (0.837) and refutation: not reproducible from committed code; needs a new committed run (a new experiment, not started).
- Whether `experiment-c2.mjs` should accept a seed range argument (needed for seeds 61–80): a code change, not made.
- The `m4` decision (count M4 as done or open) depends on the owner.

## Summary

- **Experiment C 0.632:** reproduced from committed code. It is the v2 clamp removal's effect on the committed harness (0.567 pre-v2 → 0.632 v2). Not a harness or seed mismatch.
- **Experiment A identical figures:** reproduced and explained at pick level. The v2 change does not alter any A choice across 40 seed-arms. Not a copy error.
- **Consequence:** the C follow-up and B-coarse results were run on v2, so they are conditional on the owner's v2 decision.
