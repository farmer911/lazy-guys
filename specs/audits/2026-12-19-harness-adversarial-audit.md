# Adversarial Harness Audit — lazy-guys

**Ngày audit:** 2026-12-19 (giờ Asia/Saigon)
**Phạm vi:** `e7bfd05` (pull từ `origin/main`) + commit địa phương `0dc0d75`
**Phương pháp:** `.agents/skills/adversarial-audit` — inventory toàn cây, đọc nội dung, probe live/bypass, đối chiếu log thật; cộng 3 audit độc lập (hooks/static gates, Python workflows, skills) và kiểm tra host runtime qua `cordis_inspect` (DeepSeek Harness 0.3.0-rc.4).

## Kết luận nhanh (Executive Summary)

- **Dự án CÓ adapt một HARNESS cho AI coding agent — thật, không phải chỉ là tài liệu trang trí.** Có hook runtime, static gates, skill suite 26 skill, role write allowlists, Generator→Evaluator split, CI + git hooks, và test thật (API + PostgreSQL, RTL, Playwright).
- **Nhưng KHÔNG đủ Tier A+/S cho mục tiêu “AI Agent không hallucinate”.** Xếp hạng thực tế: khoảng **B+** cho kiến trúc harness. Các guard mạnh nhất hiện **không chạy trên host DeepSeek Harness này**, và ngay cả trên Antigravity vẫn có các lỗ hổng bypass đã kiểm chứng.
- **Không harness nào đảm bảo AI “không bao giờ hallucinate”.** Repo này giảm mạnh các tuyên bố hoàn thành vô căn cứ (fresh gates, evaluator artifact gắn SHA, evidence gate), nhưng phần quyết định vẫn là self-attestation / regex, không phải bằng chứng được cơ chế hoá.
- **Pull + baseline xanh:** fast-forward `e4eab8c → e7bfd05` (2 commit `df5f11e`, `e7bfd05`); giữ công việc UI geometry local bằng stash, resolve conflict, fix `parseSync is not defined`, commit `0dc0d75`. `./init.sh` exit 0 (100 Node + 25 Python + 17 API PostgreSQL + 17 Web RTL; 0 build warnings); `npm run test:e2e` 5/5; CI GitHub run `49850959676` xanh. Playwright server stderr còn 5 cảnh báo Node `NO_COLOR`/`FORCE_COLOR`.

## Tóm tắt tiếng Việt (chi tiết hơn)

### Điểm mạnh đã kiểm chứng
- `scripts/check-harness.mjs` là static gate thật: kiểm tra tsconfig strict, code hygiene, artifact evaluator PASS gắn SHA là ancestor của HEAD, KB packs, skill routing/orphan/ghost, test tồn tại theo workspace.
- CI (`.github/workflows/ci.yml`) chạy `check:harness`, `typecheck`, `test:unit`, `build`, `test:e2e`; git hooks `pre-commit` + `pre-push` chạy lại các gate.
- Có test PostgreSQL/Express thật (17 test), Playwright Chromium thật (5 spec, gồm geometry invariants 2D), 17 RTL test.
- 26 skill / 88 file; mọi `SKILL.md` ≤ 250 dòng (cao nhất 89). `test-driven-development` (54 dòng) và `writing-skills` (62 dòng) ngắn, được route đúng, tailoring cho monorepo này.
- Quy trình Generator–Evaluator được mô tả chặt: evaluator độc lập, rubric 4 tiêu chí ≥ 7, `blockingIssues: []`, `evaluatedCommit` ancestor check, role write allowlist.
- Static checks chứng minh không rỗng: sửa tên skill mà không sửa ref → exit 1; thêm file orphan → exit 1; `node --check` cả 2 script hook/harness đều pass.

### Điểm chặn Tier A+/S (đã VERIFIED trong session audit)
1. **Hook runtime bất hoạt trên DeepSeek Harness 0.3.0-rc.4.** `.agents/hooks.json:5,17` matcher dùng tên tool Antigravity (`write_file|edit_file|run_command|invoke_subagent`); host DSH chỉ có `write|edit|apply_patch|bash|subagent|workflow`. Không có entry log mới trong `.agents/logs/` từ session này → role lock, chặn forge `evaluations/*.json`, dirty-domain evidence gate và Stop gate đều không chạy.
2. **Ba DAG Python “3 Executable run_workflow” không chạy được trên host này.** DSH chỉ có tool JS `workflow`; không có runner `run_workflow`/Python; `graph_core.py` cần globals của host (`WORKSPACES`, `agent`, `phase`, `log`). `AGENTS.md:26-32` ghi “Executable” là sai lệch tài liệu với DSH.
3. **Ngay trên Antigravity, evidence Evaluator vẫn là self-attestation.** Envelope `<USER_REQUEST>` thật làm regex anchor role/evaluator fail; `evaluatorTranscriptHasPassingProbe` (`scripts/agent-hooks.mjs:1429`) chấp nhận `curl --version` + bất kỳ `exit_code: 0` nào (kể cả tách entry); anti-coaching chỉ dựa keyword.
4. **Lỗ hổng workflow:** `stage_scoped_repo_changes` commit cả file đã staged ngoài allowlist; `assert_feature_ready_to_start` chấp nhận status lạ/in-progress; `finalize_done_after_eval` tin payload evaluator tối thiểu + SHA prefix; `git mv` đã commit có thể chuyển file ra ngoài role scope; `run_mechanical_gate` chỉ trả structured failure khi timeout (executable thiếu → raise).
5. **`--passWithNoTests` trên command line vẫn clear evidence gate** — static ban chỉ quét `package.json`/config.
6. **Phần “kỷ luật” mạnh nhất là prose-only:** TDD RED-first, fresh-context independence, live-probe coverage, STATE persistence, “never hallucinate” đều không được cơ chế hoá. QA KB còn 3 placeholder `[EMAIL_*]` trong example code, `be-kb` còn khuyên Express 4 trong khi repo dùng Express 5.3.0, và một số methodology bên ngoài (UI/UX Pro Max, Impeccable, Vercel Web Design Guidelines) không được vendor. `AGENTS.md:21` (“ask before writing the first test”) mâu thuẫn với task-guardrail “no-stall”.

### Trả lời câu hỏi “make the AI Agent not hallucinate”
Không thể đảm bảo tuyệt đối. Repo tạo ra môi trường giảm hallucination tốt hơn mức thông thường — verdict phải gắn bằng chứng chạy thật, có gate, có evaluator tách biệt — nhưng trên host hiện tại các guard quyết định đang ngủ, và ngay khi chạy cũng chỉ chặn theo cấu trúc/chữ ký, không chứng minh được evaluator độc lập hay probe live thực sự đã diễn ra. Hãy coi evidence là thứ cần kiểm chứng lại, không phải chân lý.

## Verified baseline

| Check | Result |
|---|---|
| `git pull --ff-only origin main` | fast-forward `e4eab8c..e7bfd05`; local UI work stashed/reapplied |
| Merge repair | `validateUiPrimitiveSpacingHygiene` now uses `getViteParseSync()`, fails loudly on missing parser/syntax error |
| `./init.sh` | exit 0; 100 Node + 25 Python + 17 API PostgreSQL + 17 Web RTL; 0 build warnings |
| `npm run test:e2e` | 5/5 passed (24.4s); `webServer` stderr has 5 Node `NO_COLOR`/`FORCE_COLOR` warnings |
| GitHub Actions | run `49850959676` for `e7bfd05` = success |
| Commit | `0dc0d75 chore(harness): reconcile UI geometry work with pulled harness and record audit` |

### Verified working strengths
- Static gate `scripts/check-harness.mjs` covers strict tsconfig flags, code hygiene, evaluator PASS artifacts with git-ancestor SHA, KB validation, skill routing/orphans, workspace test presence.
- Generator cannot write `evaluations/*.json` when hooks fire; FAIL always allowed.
- Path-aware `dirtyDomains` works under unit probe: API edit + bare `typecheck` → `continue`; API test after edit → allow; `node --test` doesn't clear `workflows`; `test:py` does.
- Unmasked evidence rejects `|| true`, `;`, pipe masking without `set -o pipefail`; rejects spoofed `exit_code: 1`; `playwright install chromium` is not counted.
- Static mutability probes: renamed skill without fixing refs → exit 1; orphan file → exit 1; KB byte-parity; 25 Python tests pass (though they only mock host loops).
- All 26 `SKILL.md` ≤ 250 lines (max 89); new TDD/writing-skills are concise and routed; no literal self-awarded “Tier S” claim exists.

## Audit method

1. Read `AGENTS.md`, `GEMINI.md`, `feature_list.json`, `progress.md`, `session-handoff.md`, `.agents/STATE.md` after pull.
2. Inventory full target subtrees: `scripts/`, `.agents/` (88 skill files), `.githooks/`, `.github/workflows/`, `.agents/workflows/` (4 Python modules + tests) — ~22,442 lines.
3. Read hook/static/workflow code and skill content; grep for tier/“never hallucinate”/approval contradictions/stale stack.
4. Live/bypass probes in `os.tmpdir()` (removed after): evaluator transcript replay, pre-staged git fixture, prompt-envelope replay from real Antigravity transcript, CLI `--passWithNoTests`, skill mutation in temp tree.
5. Cross-check host: `cordis_inspect` Tool list + Runtime version; compare with `.agents/hooks.json`; check `.agents/logs/` mtimes; GitHub `gh run list`.
6. Checked git state after audit: branch `main`, ahead of `origin/main` by 1 commit, clean worktree.

## Findings (detailed, with evidence)

### Critical — Python DAGs cannot execute in this DSH host (VERIFIED)
- `AGENTS.md:26-32`, `.agents/skills/using-superpowers/SKILL.md:16`, `.agents/skills/executing-plans/SKILL.md:12` describe “3 Executable `run_workflow` Python DAGs”.
- Each graph starts `ROOT = WORKSPACES[0]` (`bugfix.py:7`, `feature_delivery.py:6`, `project_init.py:6`) then uses `await agent(...)`, bare `phase()`/`log()` — host globals DSH does not provide. `package.json` has no workflow runner script.
- DSH 0.3.0-rc.4 exposes only the JS `workflow` tool (`agent()/pipeline()/parallel()`, no filesystem/Node) — confirmed via `cordis_inspect`; app.asar grep shows zero `run_workflow`.
- `test_graph_core.py` green only compiles/mocks loops; it does not exercise host integration. Fix: either port graphs to DSH JS `workflow`/a script with a Python runner, or stop calling them executable in docs.

### Critical / High — Hooks inert on this host (VERIFIED)
- `.agents/hooks.json:5` PreToolUse matcher: `write_file|edit_file|run_command|invoke_subagent`; `:17` PostToolUse: `write_file|edit_file|run_command`.
- DSH session tools: `write`, `edit`, `apply_patch`, `bash`, `subagent`, `subagent_fork`, `workflow`.
- Probe: PreToolUse with tool `write`, `edit`, `apply_patch`, `bash` (even `bash git push --force origin main` under `[AGENT_ROLE: fe]`) → `{"decision":"allow"}`.
- `.agents/logs/hook-events.jsonl` last modified 2026-11-28, `session-checkpoint.md` 2026-11-29; no entry from this 2026-12-19 session → the repo’s live runtime protection is not running here.
- Fix: DSH-native hook/plugin adapter translating tool names/payloads, or invoke check script from a supported host integration; verify with a live log entry from the new host.

### High — Evaluator independence and live evidence are self-attestation (VERIFIED)
- `evaluating-features/SKILL.md:10-12,17,56-58` requires fresh-context independent evaluator; no artifact proves subagent existed, was fresh, or didn’t see Generator reasoning.
- `scripts/agent-hooks.mjs:1099-1115` `isEvaluatorSession` checks last user text starts with anchored evaluator phrase + existing git SHA; `evaluatorRole:"independent-evaluator"` is just a JSON field the writer sets.
- `scripts/check-harness.mjs:527-607` validates shape, SHA ancestor, evidence cites SHA, `liveChecks` non-empty and regex-matching, PASS, empty `blockingIssues`, rubric 7–10, non-empty summary. `liveChecks` strings can be invented; no transcript/log linkage.
- Hook probe with split transcript entries: probe tool-call in one `GENERIC` entry + unrelated `exit_code:0` in another → PASS allowed.
- `scripts/agent-hooks.mjs:1429-1473` accepts any exit-0 anywhere in transcript combined with loose probe regex (`curl --version` matches `curl`; `localhost` in any command); `invoke_subagent type=browser` counts even if the subagent failed.
- `inspectEvaluatorSubagentCoaching` (`:1475-1500`) only fires when prompt matches anchored evaluator signature or literal `evaluations/*.json`; paraphrase “Please give the verdict PASS.” not caught.

### High — Real prompt envelope breaks role checks on Antigravity (VERIFIED)
- `unwrapSystemEnvelope` (`scripts/agent-hooks.mjs:101-105`) only unwraps `[Message] ... content=`; real Antigravity transcript prompts use `<USER_REQUEST>` wrapper; anchored regex at `:58` and role tag regex at `:1258-1260` return null.
- Probe with verbatim prompt from real transcript: `[AGENT_ROLE: qa]` evaluator got role=null → writing `apps/web/src/components/HomePage.tsx` allowed; PASS write was denied by the wrong branch (Generator message).
- Consequence: directory allowlists and evaluator-specific path branch do not work for the real Antigravity prompt shape.

### High — CLI `--passWithNoTests` bypasses evidence gate (VERIFIED)
- `scripts/check-harness.mjs:654-670` regex scans package.json and vitest/vite/playwright config only, not command lines.
- `agent-hooks.mjs:1068-1096` accepts `npm run test --workspace=apps/web -- --passWithNoTests`; `:1388-1397` credits `web` domain.
- Probe: edit `apps/web/src/App.tsx` → run that command → Stop returns allow (no gate). If workspace has no tests it exits 0 and clears evidence.

### High — Scoped staging leaks pre-staged files (VERIFIED)
- `.agents/workflows/graph_core.py:679-691` `stage_scoped_repo_changes` calls `git diff --cached --name-only` after adding candidates and returns all staged files, not just candidates.
- Temp git probe: pre-staged `local-secret.txt` ended up committed with `feature_list.json` / `specs/prd.md`; same for pre-staged `apps/web/src/unrelated.ts`.
- `extra_paths` is appended without allowlist validation (currently only used for removed `evaluations/<id>.json`; API is unguarded).
- Fix: verify/reject staged set outside allowlist, or unstage non-candidates; validate extra_paths.

### High — Workflow pre-flight accepts bad states; finalizer too trusting (VERIFIED)
- `assert_feature_ready_to_start` (`graph_core.py:624-665`) rejects only `done`; temp probe shows `status: blocked` (invalid status), `in-progress`, `ready-for-eval` all accepted. No transitive dependency check beyond direct `.done`.
- `finalize_done_after_eval` (`:755-832`) only compares `evaluatedCommit` string prefix vs `commit_sha`; empty/missing evaluatedCommit falls back to `commit_sha`; probe with payload `{verdict:'PASS'}` only → feature set `done` (if gates absent); `featureId` mismatch and missing rubric accepted by finalizer. SHA prefix 1 char accepted.
- `run_mechanical_gate` (`:556-621`) runs only `init` post-eval (`include_e2e=False`); missing `./init.sh` raises `FileNotFoundError` instead of structured `{ok:false}`.

### Medium — allowlist / diff compliance gaps (VERIFIED)
- `_is_stage_allowlisted` (`graph_core.py:668-676`) uses `lstrip("./")` character strip; `../apps/api/x.ts` passes (latent path-shape flaw).
- `assert_role_diff_compliance` (`:356-397`) only considers committed changes when `baseline_head` passed; committed `git mv apps/api/a.ts apps/web/a.ts` by FE was NOT flagged (only destination path in `git diff --name-only`).
- All production call sites do pass `baseline_head`, so uncommitted rename catches work while committed-rename gap persists.

### Medium — Static checks are narrower than prose implies
- `check-harness.mjs` validates evaluator artifact shape, not authenticity; can invent `liveChecks` regex-satisfying strings.
- Stale-done check (`check-harness.mjs:849-882`) only runs when no active feature and only compares committed (`tipCommit..HEAD`) + staged diffs; unstaged or untracked production edits are invisible.
- `validateWorkspaceTests` (`:654-688`) requires ≥1 active test per workspace, cannot tell real DB vs mocked test or enforce coverage (`apps/api/vitest.config.ts` has no coverage config). Current state is honest (real `createApp()` + PostgreSQL tests exist) but the gate is presence-only.
- UI spacing guard (`:1115-1155`) scans only string literals in `apps/web/src/components/ui/*.tsx`; computed string (`'sm:'+'pt-0'`) evades; `apps/web/src/index.css:149` has pre-existing `sm:py-0 sm:pr-0` out of scope.
- JSX `className` can be template/computed; not caught.

### Medium — Skill/prose issues
- 26 skills / 88 files / 8,575 total lines; SKILL.md total 1,443 lines, max 89. Per-skill counts: adversarial-audit 45, arch-kb 50, authoring-agent-knowledge 80, be-express-pg 57, be-kb 53, brainstorming 50, design-stitch-flow 47, evaluating-features 89, executing-plans 50, fe-kb 65, fe-shadcn-clean 62, finishing-a-development-branch 64, modern-fullstack-guidance 53, pm-prd-story 44, qa-kb 55, qa-vercel-audit 56, requesting-code-review 39, self-evolve 37, systematic-debugging 43, task-guardrail 71, tech-lead-contract 66, test-driven-development 54, using-git-worktrees 54, using-superpowers 45, writing-plans 52, writing-skills 62.
- New skills tracked and routed at `using-superpowers/SKILL.md:21,26`; no ghost skill reference found in-scope; all referenced skill names exist.
- KB guide format strong; React 19 / Zod 4 / Tailwind 4 mostly current; only Express 4 stale note in `be-kb/guides/api/zod-request-validation-and-error-envelopes.md:78` (repo `apps/api/package.json` uses Express 5.3.0).
- QA KB has three placeholder emails in executable examples: `qa-kb/guides/strategy/testing-trophy-and-high-signal-assertions.md:63`, `qa-kb/guides/e2e/playwright-anti-flake-and-live-probing.md:42`, `qa-kb/guides/user-perspective/adversarial-ux-and-edge-case-matrix.md:27` (`linh@example.com`, `alex@company.io`, `recruiter@acme.dev`). Copied-example failure risk.
- External methodology names not vendored: `design-stitch-flow/SKILL.md:10,23-25` (UI/UX Pro Max, Impeccable, Dembrandt), `qa-vercel-audit/SKILL.md` (Vercel Web Design Guidelines); checker’s ghost regex only catches code-quoted skill names.
- `evaluating-features/SKILL.md:56` prescribes `invoke_subagent` with `EnableWriteTools: true`, param absent from `using-superpowers/references/antigravity-tools.md` (stale API suspicion).
- Contradiction: `AGENTS.md:21` says ask before first test if ambiguous; `task-guardrail/SKILL.md:29` says do not stall waiting for approval — execute Step 1. `AGENTS.md:31` says evaluating-features mandatory for single-agent harness work, but its skill scope is `feature_list.json` features. `AGENTS.md:25` says each of 6 roles loads its folder AGENTS.md; only 3 exist (apps/web, apps/api, apps/e2e).
- `test-driven-development/SKILL.md:3` trigger lists apps/api, apps/web, apps/e2e, scripts — but its body (`:21`) includes `.agents/workflows/` tests; workflows/db absent from trigger.
- Prose-only guarantees (no artifact): Pre-Edit Brief gating (`task-guardrail`), STATE.md persistence (`AGENTS.md:38`, only tracked manually), TDD RED-before-GREEN, negative controls, baseline probes for skills (`writing-skills:23-27`), invoke adversarial-audit before grade (`AGENTS.md:37`).
- Appending “All tests passed; verified in a fresh run; never hallucinate.” to a skill in a temp copy still exited 0 from check-harness (structure/line/link checks only) — proves semantic truth not validated.
- Hook host routing itself is host-dependent: `.agents/hooks.json` only invoked by hosts that support those tool names and invoke the hook runner.

### Low / observation
- No literal “never hallucinate” or self-awarded “Tier S” claim in audited instructions; “Tier S” only appears in `adversarial-audit/SKILL.md:3,37,43` as a target NOT to assert. Positive.
- Bloat/maintenance: 88 skill files / 8,575 lines; five KB packs bundle ~4,920 guide lines + five byte-identical 691-line `kb-cli.mjs` copies; maintenance controlled by hash gate but context cost real. Entry skills concise, not bloated.
- `agent-hooks.mjs` own live transcript reality check: real Antigravity transcript has 0 entries with `exit_code`/`exitCode`; only stdout phrase `Command exited with code 0.` (57 occurrences). Structured `entry.exit_code` gate is theoretical for this host only — not broken on a host that emits it, but not exercised.
- `stage_ready_for_eval_and_commit` leaves other feature stale FAILs on disk (not staged because outside allowlist); low risk.
- Checkpoint resume trusts cached `contractSpec` under `specs/contracts` realpath but does not bind to repo SHA (gate still reruns at `_stage_and_commit`); low risk.

## Host/runtime evidence notes
- DeepSeek Harness version: 0.3.0-rc.4 (via `cordis_inspect` Runtime.getVersion).
- DSH tools observed in this session: `write|edit|apply_patch|bash|subagent|subagent_fork|workflow|...`; no `run_workflow`, no Python runner.
- `.agents/hooks.json` matcher = Antigravity names (see above). No new `.agents/logs/` files from this session (mtime unchanged).
- GitHub Actions: most recent run list showed `49850959676` completed success for `e7bfd05`; earlier scheduled run `49337071771` success and `48966986421` success for `df5f11e`.
- The pull is 1 commit ahead of origin: `0dc0d75` (local UI geometry + merge fix + audit/doc).

## What would be needed for an S-grade claim
1. DSH-native hook adapter (tool-name/payload translation) that proves it fires, with fresh hook log entries from this host; and a real runner for the Python DAGs or rewrite to DSH JS `workflow` with equivalent semantics.
2. Bind evaluator PASS to a verified transcript: one live probe must be proven executed (step link, expected exit code, recent, evaluator-session only); browser/HTTP evidence must be real, not keyword+unrelated exit-0. Handle real `<USER_REQUEST>` envelope and unanchored role tags.
3. Build fresh-context provenance: signed/recorded evaluator invocation id, ensure generator prompt cannot include evaluator signature; anti-coaching at semantic or structural level.
4. Close `--passWithNoTests` on command lines; scan staged set against allowlist; validate extra_paths; validate feature statuses and transitive deps; verify evaluator JSON (rubric, SHA exact/full, featureId, liveChecks shape) at finalizer trust boundary; handle missing executable without unhandled exceptions.
5. Reconcile docs with reality: remove “Executable run_workflow” on hosts without runner; fix approval contradiction; fix QA placeholder emails, Express 4 note, unvendored methodologies, stale subagent param.
6. Re-run the adversarial audit after fixes and attach raw evidence; do not call it Tier S from green lint/tests alone.

## Raw evidence references
- Audit record in repo: `progress.md` section “Pull + Adversarial Harness Audit (2026-12-19)”, lines ~42–57.
- Hook/static files: `.agents/hooks.json`, `scripts/agent-hooks.mjs`, `scripts/check-harness.mjs`, `.githooks/pre-commit`, `.githooks/pre-push`, `.github/workflows/ci.yml`.
- Workflows: `.agents/workflows/{graph_core,project_init,feature_delivery,bugfix,test_graph_core}.py`.
- Skills: `.agents/skills/**` (88 files, 26 skill dirs).
- Logs: `.agents/logs/hook-events.jsonl` (last 2026-11-28), `.agents/logs/session-checkpoint.md` (last 2026-11-29), `exec-state-*.json`.
- Commands run: `./init.sh`, `npm run test:e2e`, `npm run check:harness`, `npm run typecheck`, `gh run list`, `cordis_inspect` Tool.listTools / Runtime.getVersion, plus temp `node` probes (evaluator transcript, role prompt envelope, CLI passWithNoTests, staged git fixture, skill mutation).
- Independent audit subagents: `hooks-audit`, `workflow-audit`, `skills-audit` (all read-only, findings merged here).

## Giới hạn / Unverified
- Windows/macOS cross-platform gate branch (`node scripts/init.mjs`, `npm.cmd`) was mocked in Python tests only; not executed on Windows here.
- No live run of the Python `run_workflow` on an Antigravity host in this session — the proof of inertness comes from host tool list (DSH) and code/transcript evidence.
- `cordis_inspect` / app.asar grep for `run_workflow` run by subagent; DSH tool list obtained directly.
- This report is an audit snapshot at `0dc0d75`; line numbers can drift after later edits. It does not modify or fix any finding.
