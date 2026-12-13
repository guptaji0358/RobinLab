# Diagnostic outputs, seeds 141–160 (exploratory, not confirmatory)

Preserved copies, made 2026-12-13. Originals in `out/repro/` (git-ignored) are unchanged; they are the same bytes as `repro-copies/` (see SHA256SUMS.txt).

Status: exploratory diagnostic, post-hoc. Seeds 141–160 were not a reserved confirmatory block and the Experiment A runs were made before any amendment was committed or locked (protocol breach, disclosed in `../diagnostic-141-160-investigation.md`).

- `repro-copies/` — the four diagnostic files already in `out/repro/` (A and C2, both code states, seeds 141–160).
- `scratch-outputs/` — outputs of this investigation (default-seed reproduction on both snapshots, per-seed A, pick-level sequences for seeds 1–20 and 141–160, per-seed C2 for seeds 21–40 and 141–160).
- `scripts/` — the throw-away patches used to dump pick sequences and per-seed C2 counts. They read the committed harnesses and write only to a scratch directory. They are not the preregistered harnesses.
