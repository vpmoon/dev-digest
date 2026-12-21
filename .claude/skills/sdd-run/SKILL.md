---
name: sdd-run
description: "SDD pipeline from implementation onwards. Assumes spec and plan already exist (run spec-creator and implementation-planner by hand first). Takes --plan <path> (required) and optional --spec <path>. Runs: implementers → plan-verifier ∥ architecture-reviewer → fix-iteration loop (max 3 rounds, CRITICAL/MAJOR gate) → doc-writer → pr-self-review gate. Test-writer is disabled and not invoked. Trigger terms: sdd-run, run sdd, full pipeline, run the pipeline, implement and review."
metadata:
  tags: workflow, sdd, orchestration, pipeline, spec-driven, devdigest
---

# SDD Run — Implementation + Review Pipeline

Runs the DevDigest SDD pipeline from implementation through to a PR-ready branch. Spec creation and planning are done **by hand before invoking this skill** — see the hand-run stages below.

You are the **orchestrator** — you spawn agents, collect their reports, make routing decisions, and present structured checkpoints to the user. You never implement code yourself.

## Hand-run stages (before this skill)

```
1. spec-creator  →  docs/specs/<module>/SPEC-<slug>-<date>.md
2. implementation-planner  →  docs/plans/<slug>.md
3. /sdd-run --plan docs/plans/<slug>.md   ← this skill starts here
```

## Inputs

| Flag | Required | Description |
|---|---|---|
| `--plan <path>` | **yes** | Plan file at `docs/plans/<slug>.md` from `implementation-planner` |
| `--spec <path>` | no | Spec file for reference in doc-writer output |

If `--plan` is missing or the file does not exist: **stop immediately** with:
> `Error: --plan <path> is required. Run implementation-planner first to produce docs/plans/<slug>.md.`

Do not generate a plan. Do not proceed.

## Spec approval gate

If `--spec <path>` was provided, read that file **before spawning any agent** and check `Status:` in the frontmatter.

- `Status: approved` → continue.
- Anything else → **stop immediately** with:

> **Spec not approved.**
> `<spec path>` has `Status: <value>`. The SDD pipeline cannot run until the spec is approved.
>
> To approve: change `Status: draft` → `Status: approved` in the spec file, then re-run `/sdd-run`.

Do not ask the user to override this gate. Do not proceed.

## Execution mode detection

Read the plan file. Detect mode from its structure:
- Has `## Backend steps` + `## UI steps` → **multi-agent**
- Has `## Implementation steps` → **single-agent**

Confirm to the user in one line before spawning implementers:
> `Detected mode: multi-agent. Plan: <path>. Launching implementers…`

---

## Phase 1 — Implement

**Multi-agent:** spawn `implementer-backend` and `implementer-ui` in a single turn (parallel). Both receive the plan path.

**Single-agent:** spawn `implementer-backend` only.

Collect structured reports from both. Note any steps marked `blocked` — surface them to the user after Phase 2.

Compute the diff range for downstream agents:
```bash
git merge-base main HEAD   # → <base-sha>
# diff range = <base-sha>...HEAD
```

---

## Phase 2 — Parallel review

Spawn **in a single turn** (parallel):
1. `plan-verifier` — inputs: plan path + diff range
2. `architecture-reviewer` — inputs: plan path + diff range

Wait for both to return before proceeding.

Classify architecture-reviewer findings:

| Severity | Action |
|---|---|
| CRITICAL | → Phase 3 (fix iteration) |
| MAJOR | → Phase 2a (user decision) |
| MINOR / INFO | note in final report, non-blocking |

If no CRITICAL or MAJOR → skip to Phase 4.

### Phase 2a — MAJOR findings: user decision

Present findings grouped by area (backend / UI):

```
MAJOR — <short title>
Location: <file:line>
Rule: <skill rule violated>
Issue: <one sentence>
Fix: <one sentence>
```

Then ask:

> **Found N MAJOR finding(s). For each, choose:**
> - **[F] Fix** — spawn implementer to resolve before continuing
> - **[A] Accept** — log as known debt and continue
> - **[S] Skip** — skip this finding (justify in the PR)
>
> Reply with a decision per finding, e.g.: `F, A, F, S`

Findings marked **[F]** join the fix queue in Phase 3. Findings marked **[A]** or **[S]** are recorded in the session log for doc-writer.

---

## Phase 3 — Fix iteration loop

**Enter if:** any CRITICAL findings exist, or user chose [F] for one or more MAJOR findings.

Maintain `fix_round = 1`. Maximum **3 rounds**. After 3 rounds with CRITICAL still present: escalate.

**Each round:**

1. **Build fix brief.** Write `docs/plans/<slug>-fix-<fix_round>.md` with only the findings that need fixing:
   ```markdown
   # Fix round <N> — <slug>
   ## Findings to fix
   <CRITICAL + user-chosen MAJOR: file:line, rule, one-sentence fix>
   ## Backend fix steps   (omit if none)
   ### BF1 — <title>
   - File(s): <path>
   - Fix: <one sentence>
   - Skill: <skill ID>
   ## UI fix steps        (omit if none)
   ### UF1 — <title>
   - File(s): <path>
   - Fix: <one sentence>
   - Skill: <skill ID>
   ```

2. **Spawn implementer(s)** with the fix plan path:
   - Backend findings only → `implementer-backend`
   - UI findings only → `implementer-ui`
   - Both → spawn both in parallel

3. **Re-run `architecture-reviewer`** with the updated diff range.

4. CRITICAL findings remain?
   - No → exit loop, proceed to Phase 4
   - Yes → `fix_round++`. If `fix_round > 3` → escalate.

### Escalation

> **CRITICAL findings remain after 3 fix rounds.**
>
> <list each: file:line · rule · description>
>
> **Options:**
> - **[M] Manual fix** — fix the code yourself, then re-run `/sdd-run --plan <path>` from Phase 2
> - **[O] Override** — accept as known debt (type exactly: `I accept the architectural debt`)
> - **[A] Abort** — stop, branch is not PR-ready

- **[M]** → stop, leave branch as-is
- **[O]** → require the exact phrase, then continue to Phase 4 with a note
- **[A]** → stop, print session log

---

## Phase 4 — Tests (disabled)

> `test-writer is currently disabled in this pipeline. Skipping.`

Do not spawn `test-writer`. Leave this phase as a placeholder so it can be re-enabled later.

---

## Phase 5 — Docs

Spawn `doc-writer` with:
- Plan path
- Diff range
- `plan-verifier` report
- `architecture-reviewer` report (final round)
- MAJOR findings decisions from Phase 2a
- Session log

---

## Phase 6 — Pre-PR gate

Load the `pr-self-review` skill over the full branch diff.

CRITICAL → **blocked**, do not declare PR-ready.

Clean:
> **Branch is PR-ready.**
> - Plan: `<path>` · Spec: `<path or none>`
> - Implementers: backend ✓ / UI ✓ (or single ✓)
> - Architecture review: passed (round <N>)
> - MAJOR accepted: <count>
> - Docs: updated ✓
>
> Run `gh pr create` when ready.

---

## Session log

Maintain in context (not on disk):
- Each phase: done / skipped / failed / escalated
- Fix rounds completed
- MAJOR decisions ([F]/[A]/[S])
- Blocked implementer steps

Pass to doc-writer in Phase 5.

---

## Abort

User types `abort` or `stop` at any checkpoint:
1. Print session log.
2. List files written to disk (plan path, fix plan paths).
3. Stop.

---

## Error cases

| Error | Action |
|---|---|
| Plan file not found | Stop immediately with the error message above |
| Implementer marks all steps `blocked` | Stop Phase 1, report to user — likely a plan dependency issue |
| `plan-verifier` returns `re-plan` | Show to user: re-run `implementation-planner` or override |
| Any agent returns empty report | Report to user, offer to re-spawn that agent only |
