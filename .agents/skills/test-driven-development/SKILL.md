---
name: test-driven-development
description: Use when implementing any new feature, bugfix, hook guard, or behavior change in apps/api, apps/web, apps/e2e, or scripts/ before writing production code. Not for pure documentation edits, read-only audits, or mechanical formatting tweaks with no behavior change.
---

# Test-Driven Development (RED → GREEN → REFACTOR)

```text
NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST
```

If you write implementation code before watching a new test fail for the expected reason, you cannot prove the test actually exercises your change.

## Mandatory 3-Step Cycle

### 1. RED — Write One Minimal Failing Test
- Target the narrowest real boundary for this monorepo:
  - Backend (`apps/api`): real PostgreSQL + Express assertion in `apps/api/src/__tests__/*.test.ts` (`npm run test --workspace=apps/api`).
  - Frontend (`apps/web`): React Testing Library behavioral assertion in `apps/web/src/components/__tests__/*.test.tsx` (`npm run test --workspace=apps/web`).
  - Harness / Hooks / KB CLI (`scripts/`): Node test runner assertion in `scripts/*.test.mjs` (`node --test scripts/<file>.test.mjs`).
  - Workflow DAG (`.agents/workflows/`): Python `unittest` in `.agents/workflows/test_graph_core.py` (`npm run test:py`).
- Run the test and **confirm it fails for the exact missing behavior** (not a typo, missing import, or broken fixture). If it passes immediately, your test is not testing new behavior—fix the test first.

### 2. GREEN — Minimal Code to Pass
- Write the smallest production change needed to make the failing test pass.
- Do not bundle speculative refactors, extra abstractions, or drive-by cleanup of unrelated files.
- Re-run the targeted test plus `npm run typecheck` and confirm exit `0` with `0` warnings.

### 3. REFACTOR — Clean Only While Green
- Remove duplication or orphans introduced by your own edits while keeping all tests green.
- Never delete pre-existing dead code outside your task scope.
- Run the full verification gate (`npm run check:harness`, `npm run typecheck`, `npm run test:unit`, `npm run build`) fresh after your final edit.

## Negative-Control Discipline

For every defensive guard, validator, or parser fix (especially in `scripts/agent-hooks.mjs` and `scripts/check-harness.mjs`), add **two** assertions in RED:
1. **Positive block:** exact bug or bypass is caught.
2. **Negative control:** a legitimate adjacent command or input is NOT falsely blocked.

## Rationalization Prevention

| Excuse | Reality |
|--------|---------|
| "Change is too tiny to bother writing a failing test first" | Tiny unguarded edits cause the sneakiest regressions. One 10-line test takes seconds and stays forever. |
| "I'll write the code first and add tests right after" | Tests written after implementation pass immediately and often assert what the code does rather than what the spec requires. |
| "Existing smoke tests already cover this route/component" | Existing tests did not fail before your change; add a targeted assertion proving the new behavior or bugfix. |
| "Mocking PostgreSQL or DOM is faster" | Tautological mocks hide serialization, SQL constraint, and ARIA bugs. Test real boundaries whenever the harness provides them. |

## Red Flags — STOP Immediately

- Editing production files in `apps/` or `scripts/` before watching a new test fail (`RED`)
- Continuing after a "RED" test unexpectedly passed on the first run
- Silencing a failing test with `.skip`, `.only`, `|| true`, or looser assertions instead of fixing root cause
- Skipping `npm run typecheck` or leaving warnings in test output
