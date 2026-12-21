# Active Task State

## Current Task (2026-12-21) — Plan authoring only
**Goal:** Write a reviewable Vietnamese implementation plan for a model-agnostic, host-adaptive, fail-closed harness whose acceptance is “no unverified `done`/`PASS` across models and hosts” (not “zero hallucination in prose”).
**Scope:** Documentation only; no harness/runtime implementation until the plan is reviewed.
- [x] Task Step 1: Author `specs/plans/2026-12-21-model-agnostic-anti-hallucination-harness.md` with threat model, target architecture, WBS, acceptance criteria, rollout, and review decisions | Verify: file exists, relative links resolve
- [x] Task Step 2: Link the plan from `.agents/STATE.md`, `progress.md`, and `session-handoff.md` | Verify: `npm run check:harness` exits 0
- [x] Task Step 3: Commit the docs checkpoint and report final verification | Verify: clean worktree + commit hook pass

## Goal
- **Local uncommitted work:** Establish a 3-layer mechanical UI geometry & spacing defense (`check-harness.mjs` static primitive spacing guard, Playwright 2D bounding-box border-inset & non-overlap invariants across 5 routes × 3 viewports × Light/Dark × EN/VI, and `.githooks/pre-push` enforcement), refactor `Card`/`CardContent` to compositional `data-slot` rules (eliminating manual `pt-6` traps), and upgrade `TechStackSection` (`Skillset Matrix`) + `FilterChipRail` UX.
- **Pulled from origin/main (e7bfd05):** Implement all 4 Tier-S hardening clusters: restore real PostgreSQL API integration tests & ban `--passWithNoTests` / 0-test workspaces, enforce path-aware `dirtyDomains` + structured `entry.exit_code` in `agent-hooks.mjs`, enforce transcript-verified Evaluator `PASS` + `invoke_subagent` anti-coaching + stale evaluation invalidation, and harden `workflows/*.py` pre-flight, scoped git staging, and Tech Lead verification.

## Checklist
- [x] Local Step 1 (RED): Failing static harness guard test, `TechStackSection` + `Card` slot RTL test, and Chromium 2D geometry invariant test
- [x] Local Step 2 (GREEN — Code & Linter): Implement `validateUiPrimitiveSpacingHygiene`, compositional `Card` slots, and `Skillset Matrix` UX polish
- [x] Local Step 3 (GREEN — Pre-Push & Live E2E): Wire `.githooks/pre-push` + QA geometry rules and pass full Playwright Chromium E2E suite
- [x] Local Step 4 (GATE): Sync session artifacts and run fresh `./init.sh` verification (`0` errors, `0` warnings)
- [x] Pulled Step 1 (RED): Add failing static harness tests in `scripts/check-harness.test.mjs`
- [x] Pulled Step 2 (GREEN): Restore `apps/api/src/__tests__/*`, drop `--passWithNoTests`, add E2E `5xx` collector, and implement `scripts/check-harness.mjs` gates
- [x] Pulled Step 3 (RED -> GREEN): Harden `.agents/hooks.json` and `scripts/agent-hooks.mjs` with regression tests in `scripts/agent-hooks.test.mjs`
- [x] Pulled Step 4 (RED -> GREEN): Harden `.agents/workflows/{graph_core,feature_delivery,project_init,bugfix}.py` and `tech-lead-contract/SKILL.md` with tests in `test_graph_core.py`
- [x] Pulled Step 5 (GATE): Sync state artifacts and run fresh `check:harness`, `typecheck`, `test:unit`, `build`, and `test:e2e` (`0` errors, `0` warnings)
- [x] Pull + commit reconciliation: fast-forward to `e7bfd05`, resolved stash conflicts, fixed `validateUiPrimitiveSpacingHygiene` to use `getViteParseSync()`, fresh `./init.sh` (100 Node + 25 Python + 17 API + 17 Web) and `5/5` E2E
- [x] Adversarial audit recorded in `progress.md`: **not Tier A+/S** — hooks inert on DSH 0.3.0-rc.4 (Antigravity tool-name matchers), no Python `run_workflow` runner on DSH, evaluator-evidence and workflow scoping gaps remain

- [x] Audit report persisted at `specs/audits/2026-12-19-harness-adversarial-audit.md` (English full report + Vietnamese summary; 2026-12-21), linked from `progress.md` and `session-handoff.md`.

## Audit Outcome (2026-12-19)

- Runtime `.agents/hooks.json` guards do not fire in this DeepSeek session; `.agents/logs/` has no entry from this session.
- Python DAGs under `.agents/workflows/` are not executable here (host exposes only a JS `workflow` tool, no `run_workflow`).
- On Antigravity, the anchored role/evaluator regex fails on the real `<USER_REQUEST>` envelope; evaluator PASS evidence accepts unrelated exit-0; CLI `--passWithNoTests` clears evidence; pre-staged files leak into workflow commits; workflow finalizer trusts pasted evaluator payload.
- Do not mark harness features done or claim Tier S until fixed; `feat-001` remains `ready-for-eval` and still needs the independent evaluator artifact.
