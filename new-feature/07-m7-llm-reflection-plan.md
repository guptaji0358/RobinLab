# M7 Part 2 plan addendum — local LLM reflection (`reflect.llm.js`)

Status: **closed, not pursued. No code written.** Decision: the gate below is not met and no experiment shows reflection quality limits learning, so Part 2 is not started. Reopen only with a new pre-registration that meets the gate.

## Decisions recorded

- Visitor data stays in the browser. **No cloud provider** may receive it. This rules out any hosted
  model, free or paid, for reflection.
- Off by default.

## Gate (from 06-m7-addendum)

Rule-based reflection must be shown to be the bottleneck. **Not met.** Experiment B
(`m7-step-result.md`) points at the prior's effect size, not at reflection quality. Starting Part 2
needs evidence that reflection quality limits learning, which no experiment has shown yet.

## Privacy review (local-only)

- Data that would reach the model: episode rows (context bands, option, outcome score). No
  identifiers, no raw page content, no network call.
- Required: a check that `reflect.llm.js` makes no `fetch`/`XMLHttpRequest`/WebSocket call (a test,
  not a promise). Model weights are downloaded once from a static asset; no visitor data goes up.

## Cost estimate per visit (to measure, not assume)

- Download: model size to be measured before choosing a model (a few hundred MB is typical for
  small local models; this would be a large first-visit cost for a portfolio site).
- Inference: time and heap per reflection call, measured in a headless run. Reflection runs
  between visits, not per choice, so latency is less critical than memory and battery.

## Open questions for the owner

1. Is a one-time model download of several hundred MB acceptable for visitors?
2. Should reflection run only on desktop (where memory and CPU are likely available)?
3. Given Experiment B, is an LLM the right fix, or should the prior size and window be
   re-examined first?

## Next step if approved

1. Measure the candidate model size and per-call cost in Node (no code in `scripts/root/`).
2. Write the no-network test and the bottleneck experiment, pre-registered, before any reflection code.

## Measured (pass 1: download sizes only, no weights fetched)

Source: Hugging Face public model API, `onnx-community/Qwen2.5-0.5B-Instruct`, weight files only.

| File | Size |
| --- | --- |
| `onnx/model_q4f16.onnx` | 483 MB (smallest listed) |
| `onnx/model_bnb4.onnx` | 764 MB |
| `onnx/model_q4.onnx` | 786 MB |
| `onnx/model_int8.onnx` | 512 MB |

Two other candidates (`Xenova/SmolLM2-135M-Instruct`, `Xenova/Qwen2.5-0.5B-Instruct`) returned no
file list, so their sizes are **not measured**.

Reading: even the smallest measured option is about 480 MB for a one-time visitor download. That
is large for a portfolio site, which supports open question 1 in this plan.

Not yet measured: inference time and heap per call. That needs the weights downloaded (about
480 MB) and is not done in this pass.

## Measured (pass 2: download and run, Node CPU, headless)

Model `onnx-community/Qwen2.5-0.5B-Instruct`, `q4f16` ONNX, 483 MB, downloaded once to a scratchpad
folder (not the repo). Runtime: `@huggingface/transformers`, `device: cpu`. Harness kept outside the repo.

| Measure | Value |
| --- | --- |
| Download (one-time, visitor) | 483 MB |
| Load time | 2.7 s |
| RSS after load | 1,261 MB |
| Per call, 48 new tokens, ~60-token prompt | median 2.4 s (range 2.3–2.6 s, n = 5) |
| Peak RSS | 1,363 MB |

**Quality check (one prompt, not a benchmark):** the model called `wave` (outcome +1) a negative
option. It misread the episode rows. A wrong lesson would feed the bandit's priors, so the output
cannot be trusted without validation (M5) and the model would need its own accuracy test.

Reading: a ~480 MB download and ~1.3 GB of memory on a visitor's device is too heavy for a portfolio
site, and per-call output was wrong on the one case checked. This does not justify building
`reflect.llm.js` now. The gate (rule-based reflection is the bottleneck) is still not shown.
