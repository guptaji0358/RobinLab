# M7 Part 2 — oracle bottleneck check: result

Plan: `m7-oracle-prereg.md` (written before the run). Script: `scripts/tests/oracle-bottleneck.mjs`.

## Result

- Oracle priors (true best option +0.2, worse option −0.2 in C'), seeds 101–120, first 50 choices:
  transfer gap **0.154** (sd 0.077, n = 20). Threshold 0.05: **PASS.**

So the bandit's prior mechanism *can* move this metric a lot when the prior has the right sign and size.
The earlier STEP results (gap ≤ 0.016) therefore do not reflect a limit of the prior mechanism.

## Where the signal is lost: reflection output (M3 `reflect.extract`)

Learned lessons for C' on seeds 101–103 (option : polarity : status : confidence):

- seed 101: blink:0, wave:+1, **blink:+1**, wave:0
- seed 102: blink:0, **blink:+1**, wave:+1, wave:0
- seed 103: wave:+1, blink:0, wave:0, **blink:+1**

`blink` (engages 20%) gets a **positive** polarity lesson, the wrong direction. Polarity-0 lessons add
nothing. The resulting priors are small and partly wrong-signed: wave +0.075 to +0.083, blink +0.016 to +0.025
(positive, which is wrong). Retrieval (M4) passes these through correctly; the error is in what reflection writes.

## Conclusion for the gate

- The learner's mechanism is not the bottleneck: oracle priors pass by a wide margin.
- Reflection output **is** a bottleneck for this metric: it emits wrong-sign and split-polarity lessons.
  This is a rule-based (M3) defect, not evidence that an LLM is needed. A deterministic fix would come first.
- So the Part 2 gate is now partly met (rule-based reflection is the bottleneck), but the fix is in
  `reflect.js` (M3), which is out of M7 scope and needs approval. Nothing was changed.

## Corrections to earlier reports

- `m7-gate-check.md` and `m7-step-result.md` said prior size is the limit. That is not supported:
  an oracle prior of similar magnitude passes. The limit is the lesson content (sign and polarity split).

## Root cause (read of `scripts/root/js/bot/reflect.js`, no code changed)

- `novel_success` (polarity +1) fires only on engaged visits with a positive score, so it is a
  success rule. Its support counts successes. Failures count as contradictions only when the rule did not fire.
- For `blink`, which engages 20% of the time, successes are rare but still produce support, so the
  lesson gets polarity +1. Its confidence is low (0.16–0.25), but the prior uses
  `polarity × confidence × STEP`, so a positive sign survives. The 0-polarity lesson adds nothing.
- The code follows its design. The design is the problem: polarity comes from the rule that fired, not
  from the option's net outcome in that context.

## Options (not applied; each changes behaviour and needs a pre-registered test)

A. Set a lesson's polarity from the option's mean outcome in its context. Changes the lesson meaning, M5 and M6 inputs, and their tests.
B. Keep the rules; in `retrieve.js`, use only lessons with confidence ≥ 0.5. Smaller change, prior side only. Expected to drop blink's wrong nudge and keep wave's. Needs its own pre-registered run.
