# Active Task State

## Current Task (2026-12-21) — Apply Phase-1 harness fixes (trimmed plan)

**Goal:** Apply the ROI-trimmed Phase 1 after Antigravity review: fix hook/workflow bypasses, clean docs/KB, enable GitHub branch protection, then let feat-001 proceed to independent evaluation/done. **No signed ledger, state-machine API, DSH plugin, DAG port, or multi-model canary.**
**Assumptions:** Single trust root = GitHub protected `main` + required CI check. `main` protection is ON since 2026-12-21 (strict, required check "Verify Harness, Build, Unit & E2E"). feat-001 = `ready-for-eval`; only a fresh independent evaluator PASS may mark `done`.

## Checklist
- [x] Step 0 (BRIEF): Emit Pre-Edit Brief; record this Goal + Checklist
- [x] Step 1 (RED): Add failing hook tests: `<USER_REQUEST>` role/evaluator envelope, `--passWithNoTests` command block, strict evaluator probe (same step/exit, successful browser call), negative controls
- [x] Step 2 (GREEN): Patch `scripts/agent-hooks.mjs` for the above; targeted Node tests green (38/38)
- [x] Step 3 (RED): Add failing Python workflow tests: pre-staged leak, `lstrip('./')`, status enum + transitive deps, full evaluator schema/full SHA, FileNotFoundError, committed rename scope
- [x] Step 4 (GREEN): Patch `.agents/workflows/graph_core.py`; `npm run test:py` green (32/32)
- [x] Step 5 (DOCS): Fix Express 4→5.3, QA `[EMAIL_*]` placeholders, AGENTS ask/no-stall contradiction, run_workflow host requirement, stale EnableWriteTools mention; verify links/line limits
- [ ] Step 6 (GATE): `npm run check:harness`, `npm run typecheck`, `npm run test:unit`, `npm run build` done; **`npm run test:e2e` pending**
- [x] Step 7 (REMOTE): GitHub branch protection enabled on `main`: strict, required check "Verify Harness, Build, Unit & E2E", force-push/deletion off, enforce_admins off (read-back from API)
- [ ] Step 8 (EVAL): Commit fixes → dispatch fresh independent evaluator for feat-001 with live probes → write `evaluations/feat-001.json` PASS → transition feat-001 to `done` only if certified
- [ ] Step 9 (FINAL): Update progress/handoff/STATE, run fresh `./init.sh` after final edits, commit checkpoint

## Recorded decisions / residual (accepted)
- Phase 2 (signed evidence ledger, verifier-owned state-machine API, canonical protocol, DSH Cordis plugin, port 3 Python DAGs, multi-model canary) is deferred/dropped for now per Antigravity ROI review.
- Residual: hooks remain advisory on DeepSeek Harness (no adapter); branch protection is the merge trust root; SHA paradox avoided by current process (evaluator records evaluatedCommit, done commit only touches state) not solved with out-of-Git state.
- Plan updated with review outcome at `specs/plans/2026-12-21-model-agnostic-anti-hallucination-harness.md` section 0.
