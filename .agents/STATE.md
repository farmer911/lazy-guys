# Active Task State

## Goal
Implement all 4 Tier-S hardening clusters: restore real PostgreSQL API integration tests & ban `--passWithNoTests` / 0-test workspaces, enforce path-aware `dirtyDomains` + structured `entry.exit_code` in `agent-hooks.mjs`, enforce transcript-verified Evaluator `PASS` + `invoke_subagent` anti-coaching + stale evaluation invalidation, and harden `workflows/*.py` pre-flight, scoped git staging, and Tech Lead verification.

## Checklist
- [x] Step 1 (RED): Add failing static harness tests in `scripts/check-harness.test.mjs`
- [x] Step 2 (GREEN): Restore `apps/api/src/__tests__/*`, drop `--passWithNoTests`, add E2E `5xx` collector, and implement `scripts/check-harness.mjs` gates
- [x] Step 3 (RED -> GREEN): Harden `.agents/hooks.json` and `scripts/agent-hooks.mjs` with regression tests in `scripts/agent-hooks.test.mjs`
- [x] Step 4 (RED -> GREEN): Harden `.agents/workflows/{graph_core,feature_delivery,project_init,bugfix}.py` and `tech-lead-contract/SKILL.md` with tests in `test_graph_core.py`
- [x] Step 5 (GATE): Sync state artifacts and run fresh `check:harness`, `typecheck`, `test:unit`, `build`, and `test:e2e` (`0` errors, `0` warnings)
