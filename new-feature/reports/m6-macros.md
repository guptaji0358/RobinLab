# M6 — skill extraction into macros: acceptance

Code: `scripts/root/js/bot/reflect.js` (`proposeMacros`), `scripts/root/js/bot/sandbox.js`.
Tests: `scripts/tests/bot-macros.test.mjs` (11 tests, all pass).

## Acceptance (roadmap 04, M6)

| Requirement | Evidence | Result |
| --- | --- | --- |
| No macro reaches `active` without passing the trial threshold | "a good macro is promoted only after the full trial"; "a macro that fails its trial never becomes active" | **PASS** |
| Rollback restores the prior version | "rollback restores the prior version" | **PASS** |
| Unknown primitives are rejected | whitelist test; "every proposal passes the sandbox; a hand-made unknown primitive does not" | **PASS** |
| Only confirmed lessons produce macros | "hypothesis is not enough" | **PASS** |
| Deterministic, no input mutation | test present | PASS |

## Not done

- **Not wired into the browser.** `proposeMacros` and the sandbox are not called from
  `scripts/root/js/bot-brain.js` or any other browser file. Nothing in the live bot produces or
  runs a macro. Wiring is a separate change with its own review.
- Macro quality is untested: no experiment checks that an active macro improves outcomes.
