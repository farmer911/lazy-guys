---
name: using-superpowers
description: Use when routing a new single-agent engineering task to the matching workflow skill before planning or editing. Not for read-only Q&A, trivial 1-file tweaks, or subagents dispatched with an explicit [AGENT_ROLE] prompt.
---

<SUBAGENT-STOP>
If you were dispatched as a subagent (or Role-DAG worker with `[AGENT_ROLE: ...]`), ignore this skill and follow your assigned role skill only.
</SUBAGENT-STOP>

# Skill Routing

## Operating Mode Selection

Pick **one** mode — never stack both ceremonies on the same task:

1. **Multi-Agent Role-DAG (`run_workflow`):** For full-stack `feature_list.json` delivery or multi-domain bugs, run `.agents/workflows/{project_init,feature_delivery,bugfix}.py` **only on a host with a Python `run_workflow` runner** (requires `agent()`, `phase()`, `log()`, `WORKSPACES` globals, e.g. Antigravity). On DeepSeek Harness (JS `workflow` only), use the single-agent path below. Skip `brainstorming` / `writing-plans` / `executing-plans` in Role-DAG mode.
2. **Single-Agent Session:** Match the narrowest skill whose `Use when...` trigger fits and whose `Not for...` boundary does not exclude the task:
   - Ambiguous new feature/design → `brainstorming` → `writing-plans` → `executing-plans`
   - Isolated branch/worktree setup → `using-git-worktrees`
   - Clear multi-file coding/config task (`>= 2` files or gates) → `task-guardrail`
   - Any behavior change or bugfix requiring strict RED → GREEN → REFACTOR discipline → `test-driven-development`
   - Bug or test failure → `systematic-debugging`
   - Optional static git-diff review mid-branch → `requesting-code-review`
   - Audit / re-check / grade harness, skills, or architecture → `adversarial-audit`
   - User correction, reviewer bypass finding, or recurring bug → `self-evolve`
   - Authoring or hardening a process/discipline skill via TDD-for-skills → `writing-skills`
   - Design, author, audit, or package domain knowledge bases / reference packs for agents → `authoring-agent-knowledge`
   - Modern HTML/CSS/Dialog UI, accessible IME forms, modern JS APIs, or PostgreSQL UTC calendar dates → `modern-fullstack-guidance`
   - Frontend React `useEffect` boundaries, 2-tier component granularity, anti-props-drilling, `interface` vs `type`, or Zod + React Hook Form patterns → `fe-kb`
   - Backend Express/PostgreSQL query optimization, N+1 elimination, `pool.connect()` transactions, `ON CONFLICT` concurrency, or Zod API boundary validation → `be-kb`
   - System architecture, stateless horizontal scaling, shared API response envelopes & DTO composition, or PostgreSQL composite indexing → `arch-kb`
   - QA testing strategy, adversarial user edge-case matrices, live DOM accessibility/responsive probes, or Playwright anti-flake patterns → `qa-kb`
   - Pre-`"done"` live audit → `evaluating-features` (paired with `qa-vercel-audit` for live UI/a11y/Stitch verification; mandatory)
   - Branch integration, PR, or worktree cleanup after gates pass → `finishing-a-development-branch`
3. **Skip skill ceremony** for pure Q&A, simple read-only code lookups, or single-line 1-file tweaks — answer directly with verified facts (never skip `adversarial-audit` when asked to audit, verify cleanliness, or grade the system).

## Priority & Precedence

- **User instructions (`AGENTS.md`, `GEMINI.md`, direct requests)** override skills.
- **Process skills before implementation skills:** investigate/plan first, then edit.
- Announce the active skill in one line (`Using [skill] to [purpose]`) and follow its checklist without inventing extra ceremony.

## Platform Reference

- Antigravity tool mapping: `references/antigravity-tools.md`
