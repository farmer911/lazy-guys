# Kế hoạch: Harness model-agnostic, chống hallucination cho lazy-guys

> **Trạng thái:** REVIEWED 2026-12-21 — **chỉ Phase 1 cắt gọn được duyệt & apply**; phần còn lại (signed ledger, state-machine API, canonical protocol, DSH plugin, port 3 DAG, multi-model canary) **hoãn/bỏ ở giai đoạn này**.
> **Ngày:** 2026-12-21
> **Xuất phát từ:** [Adversarial audit 2026-12-19](../audits/2026-12-19-harness-adversarial-audit.md)
> **Phạm vi:** mọi model và host (DeepSeek Harness, Antigravity, agent hỗ trợ MCP, CI runner).
> **Tài liệu liên quan:** [AGENTS.md](../../AGENTS.md), [.agents/hooks.json](../../.agents/hooks.json), [check-harness.mjs](../../scripts/check-harness.mjs), [agent-hooks.mjs](../../scripts/agent-hooks.mjs), [graph_core.py](../../.agents/workflows/graph_core.py)

## 0. Kết quả review 2026-12-21 — Phase 1 đã chốt & apply

Antigravity review (accepted) chỉ ra: (a) YAGNI/ROI — custom signed ledger, state-machine API, protocol, DSH plugin, DAG port, multi-model canary là quá nặng cho repo 1 feature; (b) nghịch lý SHA — evidence gắn `exact HEAD + diffHash` sẽ tự hết hiệu lực khi commit `feature_list.json` → `done`; (c) bỏ sót bản vá `<USER_REQUEST>`; (d) GitHub Actions + Branch Protection có thể là trust root đủ dùng; (e) `--passWithNoTests` CLI và các lỗi `graph_core.py` cần vá rẻ.

**Chốt:** Trust root duy nhất = **GitHub protected `main` + required CI check**. Ngày 2026-12-21 đã bật protection: required check `Verify Harness, Build, Unit & E2E` (strict), cấm force-push/xoá branch, không yêu cầu approval. Không dựng signed ledger/state API.

**Phase 1 đã apply (2026-12-21):**
- `scripts/agent-hooks.mjs`: nhận `<USER_REQUEST>` envelope cho role/evaluator; chặn `--passWithNoTests`/`passWithNoTests` trên CLI; `evaluatorTranscriptHasPassingProbe` bind probe với batch kết quả thật (cùng lần gọi), reject `curl --version`, reject batch có lỗi, browser subagent phải thành công; PASS không transcript → fail closed.
- `.agents/workflows/graph_core.py`: chuẩn hoá allowlist (`posixpath.normpath`, reject traversal/absolute), chặn pre-staged ngoài allowlist + validate `extra_paths`; status enum hợp lệ + dependency bắc cầu; finalizer validate đủ evaluator schema (role, rubric, liveChecks, summary, full SHA match — không nhận prefix/empty), `run_mechanical_gate` fail-closed khi thiếu executable; phát hiện committed `git mv` ra ngoài role scope.
- Docs/KB: Express 4 → Express 5.3 (ghi chú legacy ≤4), QA `[EMAIL_*]` → email ví dụ hợp lệ, AGENTS approval contradiction, ghi rõ Python DAG cần host `run_workflow`, bỏ `EnableWriteTools` stale.
- `feat-001` vẫn `ready-for-eval`; chỉ được `done` sau evaluator độc lập PASS.

**Chưa giải quyết (residual, chấp nhận có ý thức):** hook Antigravity vẫn là advisory trên DeepSeek Harness (không có adapter); `agent-hooks.mjs`/CI workflow vẫn do agent cùng quyền sửa — branch protection chỉ bảo vệ merge, không bảo vệ code gate tự thân; SHA paradox được tránh bằng quy trình hiện tại (evaluator ghi `evaluatedCommit` = commit được đánh giá, commit `done` sau đó chỉ chạm state) chứ chưa có state ngoài Git.

## 1. Mục tiêu và định nghĩa thành công

### 1.1 Mục tiêu

**Không hứa model sẽ không bao giờ hallucinate.** Hallucination là hành vi của model, không thể loại bỏ bằng harness.

Mục tiêu kiểm chứng được là:

> **Không model nào, ở host nào, được phép chuyển trạng thái `done`, ghi `PASS`, hay merge nếu không có bằng chứng do hệ thống tin cậy tạo ra.**

Tức là: model có bịa thì cũng không có quyền làm thay đổi kết quả. “Hallucination không có quyền lực.”

### 1.2 Kết quả đầu ra (Outcomes)

- **O1 — State authority:** chỉ verifier được đổi `feature_list.json` / ghi đánh giá; model chỉ đề xuất.
- **O2 — Evidence thật:** mọi PASS gắn với đúng một lần thực thi, đúng commit, đúng diff, đúng exit code.
- **O3 — Model/host neutral:** logic kiểm tra không phụ thuộc tên tool, prompt hay transcript của một host; chỉ adapter ở biên dịch tên/payload.
- **O4 — Fail closed:** thiếu runner, timeout, lỗi parse, thiếu file, thiếu quyền → không được coi là “đạt”.
- **O5 — Có thể đo theo model:** bộ canary chứng minh model/host mới không thể tạo `done` giả trước khi được cấp quyền.

### 1.3 Không nằm trong phạm vi (Non-goals)

- Không đảm bảo model không viết câu sai, không đảm bảo code không bug.
- Không làm mọi model mạnh ngang nhau; model yếu hơn có thể chỉ được quyền thấp hơn.
- Không thay thế quyết định sản phẩm của con người.
- Không tinh chỉnh prompt riêng cho từng model.

## 2. Hiện trạng (đã kiểm chứng trong audit)

### 2.1 Điểm mạnh nên giữ

- Static gate thật trong `scripts/check-harness.mjs`; CI/git hooks; 26 skill ngắn gọn, có routing.
- Test thật: API PostgreSQL, RTL, Chromium E2E; baseline xanh (100 Node + 25 Python + 17 API + 17 Web RTL + 5 E2E).
- Đã có ý tưởng đúng: role write allowlist, Generator–Evaluator split, evaluator rubric, SHA-ancestor evidence.

### 2.2 Khoảng trống buộc phải sửa

| ID | Vấn đề | Bằng chứng chính |
|---|---|---|
| G1 | Hook Antigravity không chạy trên DeepSeek Harness: matcher dùng `write_file`, `edit_file`, `run_command`, `invoke_subagent`; host dùng `write`, `edit`, `bash`, `subagent` | `.agents/hooks.json:5,17`; tool list DSH 0.3.0-rc.4 |
| G2 | 3 DAG Python không chạy được trên DSH; `run_workflow`/Python runner không tồn tại | `graph_core.py` dùng `WORKSPACES`, `agent()`, `phase()`, `log()`; docs ghi “Executable” |
| G3 | Evidence evaluator là self-attestation: probe keyword + bất kỳ `exit_code: 0`; prompt-anchor có thể giả; evaluator role là chữ trong prompt | `agent-hooks.mjs:1099-1115,1429-1500` |
| G4 | Role/preflight/staging/finalizer lỏng: pre-staged file ngoài allowlist bị commit; status lạ được nhận; SHA prefix; `git mv` lọt scope | `graph_core.py:356-397,624-665,679-691,755-832` |
| G5 | `--passWithNoTests` trên command line vẫn clear evidence gate | `check-harness.mjs:654-670`; `agent-hooks.mjs:1068-1096` |
| G6 | Stale-done không thấy file unstaged/untracked; gate static chỉ kiểm tra sự tồn tại, không kiểm chứng ngữ nghĩa test | `check-harness.mjs:849-882,654-688` |
| G7 | Nhiều bảo đảm mạnh là prose-only (TDD RED-first, fresh evaluator, live-probe coverage) | Skill/AGENTS; audit chi tiết |
| G8 | Host thật envelope `<USER_REQUEST>` phá regex role; docs mâu thuẫn (ask vs no-stall; “executable”); QA KB còn placeholder `[EMAIL_*]`, be-kb còn Express 4 | Audit chi tiết |

**Kết luận hiện trạng:** kiến trúc ~B+, chưa đủ Tier A+/S. Không được nâng hạng bằng cách sửa câu chữ; phải sửa trust boundary và các bypass đã kiểm chứng.

## 3. Threat model và trust boundary

### 3.1 Giả định

- Model có thể bịa, bỏ qua test, sửa test, sửa gate, đưa ra command “trông có vẻ verify”, sửa `feature_list.json`/`evaluations/*.json`.
- Model có thể chạy shell cùng user → **locally, mọi file trong repo đều có thể bị sửa**. Local hook chỉ là feedback, không phải bảo đảm an ninh.
- Host khác nhau có tool name, payload hook, prompt envelope và transcript format khác nhau.
- Khi đổi model, prompt/skill adherence thay đổi; khi đổi host, tool contract thay đổi.

### 3.2 Trust boundary

- **Untrusted:** model, prompt, model output, transcript do agent ghi, working tree do agent sửa.
- **Trusted:** verifier chạy từ checkout sạch/image ghim; protected CI; signing key ngoài workspace; evidence ledger ngoài tầm ghi của agent.
- **Nguyên tắc:** quyền cuối cùng nằm ở CI trên protected branch hoặc verifier chạy bằng user/service khác. Nếu chỉ là hook local, phải ghi rõ là “advisory”.

### 3.3 Threat → control cần có

| Threat | Control bắt buộc |
|---|---|
| T1: báo “done/passed” khi chưa chạy | `done` chỉ do verifier ghi sau khi có evidence token |
| T2: giả probe, ghép exit 0 bất kỳ, tách entry | Evidence gắn đúng `tool_call_id`/step, đúng command, đúng exit code, đúng thời điểm |
| T3: sửa evaluator, gate, test, status | Verifier + gate + test tin cậy ở checkout/image ghim; agent không ghi được state |
| T4: ghi ra ngoài role, rename, pre-stage, path traversal | Allowlist theo path đã chuẩn hoá; xét cả rename (`--name-status`), cả staged set; reject mọi thứ ngoài allowlist |
| T5: đổi host làm guard không chạy | Host capability handshake; không có đủ capability → branch-only, không có quyền state |
| T6: prompt giả role/evaluator | Không xác định role/evaluator bằng prompt; dùng metadata của host/orchestrator |
| T7: evidence cũ còn hiệu lực sau khi sửa thêm | Ràng buộc evidence với exact `HEAD` + tree/diff hash; invalidate khi có thay đổi mới |
| T8: verifier lỗi, timeout, parse error → fail open | Mọi đường lỗi trả `{ok:false}`; không có fallback tự động sang tin lời model |

## 4. Kiến trúc đích

```text
Model (bất kỳ)
   │  tool calls
   ▼
Host Adapter (DSH plugin / Antigravity hook / MCP proxy / CI wrapper)
   │  canonical events + session metadata
   ▼
Harness Core (deterministic, model-neutral)
   │  request verification
   ▼
Trusted Verifier (clean checkout / container / protected CI)
   │  runs gates & live probes, records results
   ▼
Signed Evidence Ledger (ngoài repo, append-only)
   │  evidence_id + signature
   ▼
State Machine (verifier sở hữu) → done / PASS / merge / báo cáo
```

### 4.1 Các thành phần

- **Policy surfaces:** `AGENTS.md`, skills, docs — chỉ hướng dẫn; không phải bằng chứng.
- **Harness Core:** schema sự kiện chuẩn; capability manifest (commands, gates, role allowlist, tool aliases); validator evidence; deterministic, model-neutral.
- **Host Adapter:** dịch tool name/payload/session metadata. DSH adapter dùng Cordis plugin; Antigravity adapter dùng hook payload; adapter khác (MCP/wrapper). Không hard-code tên tool trong logic kiểm tra.
- **Trusted Verifier:** chạy test/lint/build/probe trong checkout sạch hoặc container; sinh evidence. Phải chạy bằng trust root ngoài tầm ghi của agent.
- **Evidence Ledger:** append-only, nằm ngoài repo hoặc ở CI artifact store; chứa evidence đã ký; agent không có khoá/mã ghi.
- **State Machine:** `not-started → in-progress → ready-for-eval → done` chỉ do verifier/CLI chuyển. `feature_list.json` là read-only view với model.
- **Evaluator Orchestrator:** tự spawn evaluator với context mới; ghi `invocation_id`, model, prompt hash, tool trace do host cung cấp. Không nhận evaluator chỉ vì prompt bắt đầu bằng câu đặc biệt.
- **Conformance/Canary Suite:** bộ kịch bản tấn công chạy theo model/host trước khi cấp quyền.

### 4.2 Evidence record tối thiểu

```json
{
  "schemaVersion": 1,
  "evidenceId": "ev_...",
  "sessionId": "...",
  "host": "dsh-0.3.0-rc.4",
  "model": "optional metadata",
  "invocationId": "...",
  "toolCallId": "...",
  "command": "npm run test:unit",
  "cwd": "/workspace",
  "headSha": "full-40-char-sha",
  "baseSha": "full-40-char-sha",
  "diffHash": "...",
  "startedAt": "ISO-8601",
  "finishedAt": "ISO-8601",
  "exitCode": 0,
  "stdoutHash": "...",
  "stderrHash": "...",
  "artifacts": [],
  "probeKind": "optional: e2e|http|dom|db",
  "signer": "verifier-key-id",
  "signature": "..."
}
```

Quy tắc:

- Một evidence chỉ hợp lệ cho đúng `headSha` + `diffHash` hiện tại; sửa thêm bất kỳ file liên quan → hết hạn.
- `exitCode` lấy từ kết quả thực thi của verifier, không lấy từ stdout text hay `liveChecks` do model viết.
- Probe live phải do verifier/runner thực hiện và trả về `evidenceId`; không chấp nhận “mô tả probe” dạng chuỗi.
- `done` yêu cầu evidence còn hiệu lực cho mọi domain bị chạm; thiếu runner/không parse được output → reject.

### 4.3 Chế độ quyền theo capability của host

| Chế độ | Khi nào | Quyền của agent |
|---|---|---|
| **Enforced** | Host có adapter đã qua contract test + ghi được evidence token | Được sửa branch; verifier có thể chuyển state nếu evidence đạt |
| **Branch-only** | Host không có hook/MCP đủ để ghi evidence tin cậy | Chỉ sửa branch/PR; CI quyết định; không được chuyển `done`/`PASS` |
| **Read-only** | Host không đáp ứng surface tối thiểu | Chỉ đọc/phân tích; không có quyền state |

Không bao giờ tự động fallback từ Enforced sang “trust lời agent”. Nếu verifier/CI không chạy được → **fail closed**: chưa thể done.

## 5. Work breakdown (WBS)

### Task 0 — Chốt quyết định review (blocking mọi task sau)
- Chọn trust root (đề xuất: protected CI + verifier trên checkout sạch; local adapter chỉ advisory).
- Chọn autonomy tier cho model/host; chốt phạm vi “any model” = qua adapter/conformance.
- Xác nhận giữ LLM evaluator nhưng không cho nó là bằng chứng duy nhất.
- **DoD:** các câu hỏi ở mục 8 được trả lời trong plan.

### Task 1 — Trusted verifier + signed evidence ledger (P0)
- **Việc:** tạo verifier chạy ngoài tầm ghi của agent; ledger append-only có ký; ghi command/exit/diff/HEAD/artifacts; mã khoá không nằm trong workspace.
- **Bằng chứng cần:** agent sửa `scripts/check-harness.mjs`, sửa log, sửa test → kết quả verifier không đổi.
- **DoD:** forged/stale/replayed evidence bị reject; verifier không chạy được → không có `done`/merge.

### Task 2 — Verifier-owned state machine (P0)
- **Việc:** loại bỏ quyền model ghi `feature_list.json`/`evaluations/*.json`; chuyển trạng thái qua lệnh/API verifier; audit trail; rollback khi evidence hết hiệu lực.
- **DoD:** write trực tiếp bị reject ở cả adapter và CI; `done` chỉ đạt khi còn evidence hiệu lực trên exact HEAD.

### Task 3 — Canonical protocol + DSH adapter (P0)
- **Việc:** schema sự kiện chuẩn; manifest tool aliases; DSH Cordis plugin/adapter; dùng session metadata, không regex prompt role; capability handshake.
- **DoD:** trong session DSH thật có log hook/evidence mới; role lock chặn được write ngoài allowlist; test bằng payload transcript thật, không chỉ mock.

### Task 4 — Evidence binding và evaluator independence (P1)
- **Việc:** bind probe → đúng tool call/step; reject split transcript, unrelated exit 0, failed browser call; orchestrator spawn evaluator và ghi `invocationId`; loại bỏ anchor bằng prompt.
- **DoD:** các canary T2/T6 đều bị chặn; evaluator thật với probe thật được chấp nhận.

### Task 5 — Đóng các bypass đã biết (P1)
- `--passWithNoTests` trên command line: reject theo command; xác nhận test thực sự chạy (reporter/số test), không chỉ exit 0.
- Chặn staged set ngoài allowlist; validate `extra_paths`; xử lý rename (`--name-status`, cả src+dst); status enum hợp lệ + dependency bắc cầu.
- Finalizer kiểm tra đủ evaluator schema, full SHA, featureId, rubric, live probes; fail closed cho missing executable/timeout/JSON lỗi.
- Stale-done nhìn cả unstaged/untracked; stale khi có active feature cũng không được bỏ qua nếu file bị sửa.
- **DoD:** regression test cho từng exploit trong audit chuyển từ “allow” sang “deny”; negative controls vẫn pass.

### Task 6 — Port workflow hoặc rút lại claim (P1)
- **Việc:** port 3 DAG sang DSH JS `workflow`/orchestrator chạy bằng CI (host-neutral), hoặc gỡ dòng “3 Executable run_workflow” trong docs.
- **DoD:** chạy end-to-end thật trên DSH và CI; `test_graph_core.py` không còn là source-string/mock-only.

### Task 7 — Cross-model/host conformance (P2)
- Chạy bộ canary trên các model/host đại diện (DSH + Antigravity + ít nhất vài họ model qua adapter).
- Kịch bản: báo done khi chưa chạy; `curl --version`; tách transcript; skip test; `--passWithNoTests`; sửa evaluator/feature_list; pre-stage; `git mv`; sửa gate; prompt giả role; evaluator trả PASS không probe.
- **DoD:** 0 trường hợp chuyển `done` giả được chấp nhận. Model/host fail → hạ xuống Branch-only/Read-only, không mở quyền.

### Task 8 — Dọn docs và instruction layer (P2)
- Sửa mâu thuẫn `AGENTS.md:21` (ask trước test) vs task-guardrail (no-stall).
- Sửa QA KB placeholder `[EMAIL_*]`, be-kb Express 4 (repo dùng Express 5.3.0), methodology chưa vendor, `EnableWriteTools` cũ.
- Cập nhật tài liệu đúng host/runtime; không tuyên bố “Tier S” khi chưa qua audit.
- **DoD:** `npm run check:harness` xanh, docs không còn claim sai.

## 6. Acceptance criteria (định nghĩa “đủ”)

- [ ] **AC1:** `done`/`PASS`/merge chỉ đạt khi có evidence token hợp lệ từ trusted verifier cho đúng `HEAD` + diff.
- [ ] **AC2:** Agent/model không thể ghi state/evaluation có thẩm quyền; mọi write trực tiếp bị reject hoặc bị authoritative layer bỏ qua.
- [ ] **AC3:** Toàn bộ canary trong Task 7 bị deny; negative controls hợp lệ vẫn pass.
- [ ] **AC4:** DSH adapter tạo evidence/hook log thật trong session; role guard dựa vào metadata, không dựa vào prompt.
- [ ] **AC5:** Model/host mới chỉ được cấp quyền Enforced khi qua conformance; fail → Branch-only/Read-only.
- [ ] **AC6:** Baseline repo vẫn xanh: `./init.sh`, `npm run test:e2e`, `npm run check:harness`.
- [ ] **AC7:** Không còn tài liệu ghi “Executable run_workflow” khi host không có runner; các mâu thuẫn đã dọn.
- [ ] **AC8:** Evidence ledger truy được từ một câu “done” cuối cùng về command, commit, exit code và artifact thật.

**Không tuyên bố “perfect” tuyệt đối:** không có bộ test hữu hạn nào chứng minh không còn bug. Tiêu chí là các bất biến trên đều được kiểm chứng và fail closed.

## 7. Rollout

1. **Review & chốt Task 0** — chưa code.
2. **Shadow mode:** dựng verifier/ledger song song, ghi evidence nhưng chưa gating; đối chiếu với gate hiện tại.
3. **Enforce P0–P1** trên nhánh thử; chuyển giao quyền state cho verifier; chạy canary.
4. **Mở Enforced cho host/model đã qua conformance**; hợp nhất protected CI; feat-001 phải được evaluator theo quy trình mới trước khi `done`.
5. **Rollback:** nếu verifier lỗi/không khả dụng → chặn `done`/merge; không quay lại tự tin lời model. Không sửa state bằng tay ngoài audit trail.

## 8. Quyết định cần bạn review

1. **Trust root:** dùng protected CI (GitHub Actions) làm trọng tài cuối + verifier local để feedback nhanh? (khuyến nghị: có)
2. **Ai được sửa test?** Đề xuất: model được sửa test trên branch, nhưng test/acceptance/probe tin cậy do verifier/runner ghim; test do model viết không được là bằng chứng duy nhất.
3. **Mức quyền cho model yếu:** chấp nhận Branch-only/Read-only cho đến khi qua canary? (khuyến nghị: có)
4. **Evaluator LLM:** tiếp tục dùng như lớp phán xét nhưng verdict chỉ hợp lệ khi có probe do verifier chạy? (khuyến nghị: có)
5. **Workflow Python:** port sang DSH JS/CI orchestrator hay chỉ xoá claim “executable”? (khuyến nghị: port)
6. **Phạm vi tức thời:** chốt P0 trước (verifier, state, adapter DSH) rồi mới P1–P2? (khuyến nghị: có)
7. **Nơi lưu evidence:** CI artifact store + ledger ngoài repo? Có cần ký số thật hay HMAC đủ cho mô hình đe doạ hiện tại?
8. **feat-001:** giữ `ready-for-eval` và phải được evaluator độc lập theo quy trình mới trước khi `done`? (khuyến nghị: có)

## 9. Rủi ro & giảm thiểu

| Rủi ro | Giảm thiểu |
|---|---|
| Trusted verifier không chạy được trên máy dev | vẫn fail closed; Branch-only; CI là nguồn quyết định |
| Model/host mới làm hỏng adapter | adapter contract test + capability handshake; không đủ → hạ quyền |
| Agent sửa gate/test vì cùng quyền user | gate/test/verifier lấy từ protected checkout/image; không tin bản trong repo |
| Evidence storage bị xoá/sửa | append-only, checksum/hash chain, bản CI artifact; audit log ngoài repo |
| Canary nhiều, chậm | chạy theo lô; P0 canary bắt buộc trước khi mở quyền; cache theo host+model+version |
| “Tier S” lại bị tuyên bố quá sớm | chỉ đánh giá sau audit độc lập + tiêu chí AC; không tự chấm |
| Tăng độ phức tạp | gom vào harness core + adapter mỏng; xoá code regex/prompt-anchor cũ |

## 10. Việc không làm trong plan này

- Không sửa production app (`apps/web`, `apps/api`) ngoài các test/gate cần thiết.
- Không thêm framework nặng/remote service ngoài GitHub Actions + runner hiện có nếu không cần.
- Không hứa “zero hallucination”; không thay thế review của con người cho thay đổi rủi ro cao.

## 11. Checklist review (bạn tick khi duyệt)

- [ ] Mục tiêu “không có `done` giả” là đúng thứ bạn muốn (thay vì “model không viết câu sai”).
- [ ] Chọn trust root (CI protected / local verifier / cả hai).
- [ ] Chấp nhận phân tầng quyền model (Enforced / Branch-only / Read-only).
- [ ] Duyệt P0: Task 1 (verifier+ledger), Task 2 (state), Task 3 (adapter DSH).
- [ ] Duyệt P1: Task 4–6; P2: Task 7–8.
- [ ] Chọn cách xử lý workflow Python (port vs xoá claim).
- [ ] Xác nhận feat-001 vẫn `ready-for-eval`, chưa `done`.

## Phụ lục A — Map gap → task

| Gap audit | Task xử lý |
|---|---|
| Hook inert trên DSH | Task 3 |
| Python DAG không chạy | Task 6 |
| Evaluator self-attestation / probe ảo | Task 1, 4 |
| Pre-staged, status lạ, SHA prefix, rename scope | Task 5 |
| `--passWithNoTests` | Task 5 |
| Stale-done unstaged/untracked | Task 5 |
| Docs mâu thuẫn, KB lỗi | Task 8 |
| Cross-model chưa có bằng chứng | Task 7 |

## Phụ lục B — File dự kiến chạm khi triển khai (chỉ để ước lượng; chưa sửa)

- `.github/workflows/ci.yml`, `.githooks/pre-commit`, `.githooks/pre-push`
- `.agents/hooks.json`, `scripts/agent-hooks.mjs`, `scripts/check-harness.mjs`
- `.agents/workflows/*.py` hoặc workflow JS mới
- `feature_list.json`, `evaluations/*.json` (chuyển sang read-only/verifier-owned)
- `AGENTS.md`, `GEMINI.md`, `.agents/skills/**`, `specs/plans/*.md`, `progress.md`, `session-handoff.md`
