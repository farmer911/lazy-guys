---
name: writing-skills
description: Use when creating, refactoring, or hardening a discipline or workflow skill in .agents/skills/ using TDD-for-skills (baseline failure probe before authoring). Not for searchable domain reference corpora (use authoring-agent-knowledge) or deterministic rules that belong in scripts/check-harness.mjs or scripts/agent-hooks.mjs (use self-evolve).
---

# Writing Skills (TDD for Agent Process Skills)

```text
NO NEW SKILL WITHOUT OBSERVING AN UNGUIDED AGENT FAILURE FIRST
```

A skill is executable discipline for an AI agent, not human documentation. Every line costs context tokens across sessions—prove a failure mode exists before writing rules to prevent it.

## Step 0: Pick the Right Mechanism First

Before creating a new directory under `.agents/skills/`:
1. **100% mechanically checkable invariant** (AST, regex, file schema, hook guard) → **stop** and use `self-evolve` (`exit 1` in `scripts/check-harness.mjs` or `scripts/agent-hooks.mjs`).
2. **Multi-topic domain reference corpus** (APIs, SQL, React, QA patterns) → use `authoring-agent-knowledge` (searchable Knowledge Pack).
3. **Behavioral / process discipline** requiring agent judgment → author or tighten a skill here.

## Mandatory TDD-for-Skills Loop

### 1. RED — Run an Unguided Baseline Probe
- Test a realistic pressure scenario (time pressure, terse prompt, sunk-cost excuse) on a fresh subagent **without** the new skill.
- Record the exact rationalization or shortcut the agent took verbatim.
- If the agent already behaves cleanly without guidance, **do not create the skill**.

### 2. GREEN — Author a Concise, High-Signal `SKILL.md`
Follow every mechanical constraint enforced by `scripts/check-harness.mjs` and `GEMINI.md`:
- **Strict Length Budget:** `SKILL.md` MUST be `<= 250` lines (prefer `40–100` lines; move templates or long checklists into `references/` and link them directly from `SKILL.md` so zero orphan files exist).
- **Trigger-Only Frontmatter:**
  ```yaml
  ---
  name: <exact-directory-name>
  description: Use when <specific trigger conditions>. Not for <explicit negative boundaries>.
  ---
  ```
  Never summarize the skill's workflow inside `description`—agents will read the summary and skip loading `SKILL.md`.
- **Actionable Structure:** State one crisp **Iron Law**, numbered mandatory steps tailored to this Node/TypeScript/PostgreSQL monorepo (zero foreign-stack boilerplate), a **Rationalization Prevention** table quoting real excuses from Step 1, and **Red Flags — STOP Immediately**.
- **Self-Contained Routing:** Register every single-agent skill in `.agents/skills/using-superpowers/SKILL.md`. Never reference skills that do not exist inside `.agents/skills/`.

### 3. REFACTOR — Pressure-Test & Close Loopholes
- Re-run the baseline scenario (plus 1 adversarial bypass attempt) with the skill active.
- Add any new rationalization observed into the table, remove filler prose, and run:
  ```sh
  npm run check:harness
  ```
  Verify `0` errors (line count `<= 250`, frontmatter valid, `0` orphan files, `0` broken links, registered in `using-superpowers/SKILL.md`).

## Rationalization Prevention

| Excuse | Reality |
|--------|---------|
| "This skill is obviously useful, skip the baseline probe" | Unprobed skills encode rules models already follow and miss the exact excuses models actually invent under pressure. |
| "Put every example and edge case in `SKILL.md` so it's all in one file" | Bloated skills burn tokens and violate the `<= 250` line gate. Split optional detail into linked `references/` files. |
| "I'll reference a global skill installed on my laptop" | Global-only dependencies break on other devices and CI. Every referenced skill must exist inside `.agents/skills/`. |

## Red Flags — STOP Immediately

- Creating a skill for a rule that `scripts/check-harness.mjs` or `scripts/agent-hooks.mjs` can block mechanically
- Writing `SKILL.md` over `250` lines, omitting `Not for ...` in frontmatter, or leaving unlinked files in the skill folder
- Forgetting to register a new single-agent skill in `.agents/skills/using-superpowers/SKILL.md`
