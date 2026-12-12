# Active Task State

## Goal
Install `graphify`, `caveman`, and `headroom` globally on Windows, add self-contained `test-driven-development` and `writing-skills` skills to `.agents/skills/`, and harden `lazy-guy` scripts/hooks/tests for cross-platform Windows + macOS/Linux stability.

## Checklist
- [x] Step 1: Install `uv`, Python 3.13, `graphify` (`Graphify-Labs/graphify`), `headroom` (+ MCP), and `caveman` globally on Windows
- [x] Step 2: Add `.agents/skills/test-driven-development/SKILL.md` and `.agents/skills/writing-skills/SKILL.md` and register in `using-superpowers/SKILL.md`
- [x] Step 3: RED — Add failing regression tests for `edit_file` `Edits` bypass, `vite`-free `PreToolUse`, and cross-platform harness behavior
- [x] Step 4: GREEN — Patch `scripts/agent-hooks.mjs`, `scripts/check-harness.mjs`, `scripts/*-kb.test.mjs`, `package.json`, and add `scripts/run-python-tests.mjs` + `scripts/init.mjs`
- [x] Step 5: Sync artifacts and run fresh full verification (`check:harness`, `typecheck`, `test:unit`, `build`)
