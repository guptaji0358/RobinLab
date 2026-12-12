# M7 Part 2 — pre-registered bottleneck check (oracle lessons)

Question: if reflection produced perfect lessons, would the transfer gap in Experiment B reach 0.05?
If not, better reflection (LLM or otherwise) cannot be the bottleneck for this metric.

Method: same harness as `experiment-b-step.mjs`, coarse key, held-out seeds 101–120, test in C' for the
first 50 choices. The oracle prior gives the true best option (`wave`, engages 0.8) +0.2 and the worse one
(`blink`) −0.2 in C', which is the maximum allowed by MAX_PRIOR. No learned lessons are used.

Pass (to show reflection *can* matter): oracle gap ≥ 0.05. Written before running.
