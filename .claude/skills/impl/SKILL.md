---
name: impl
description: "Short implementation command. Takes an existing plan file (docs/plans/<slug>.md) and runs: implementers → plan-verifier ∥ architecture-reviewer → fix-iteration loop (max 3 rounds). No spec-creator, no implementation-planner, no test-writer, no doc-writer, no PR gate. Stops after reviews pass. Use for quick iteration on an already-planned feature. Trigger terms: impl, run impl, implement, implement plan, run the plan, implement from plan."
metadata:
  tags: workflow, impl, implementation, review, devdigest
---

# /impl — Implement + Review

Short command. Takes an existing plan and runs implementers, then reviews in parallel, then fixes until reviews pass. Nothing else.

## Input

```
/impl docs/plans/<slug>.md
```

`<path>` is required. If missing or the file does not exist: **stop immediately**:
> `Error: plan file not found at <path>. Run implementation-planner first to produce docs/plans/<slug>.md.`

Do not generate a plan. Do not proceed.

## Execution mode detection

Read the plan. Detect mode:
- Has `## Backend steps` + `## UI steps` → **multi-agent** (backend + UI in parallel)
- Has `## Implementation steps` → **single-agent** (backend only)

Confirm in one line:
> `Mode: multi-agent. Launching implementers…`

---

## Step 1 — Implement

**Multi-agent:** spawn `implementer-backend` and `implementer-ui` in a single turn. Both get the plan path.

**Single-agent:** spawn `implementer-backend` only.

Collect reports. Note any `blocked` steps.

Compute diff range:
```bash
git merge-base main HEAD   # → <base-sha>
# diff range = <base-sha>...HEAD
```

---

## Step 2 — Parallel review

Spawn in a **single turn**:
1. `plan-verifier` — plan path + diff range
2. `architecture-reviewer` — plan path + diff range

Wait for both.

Classify architecture-reviewer findings:

| Severity | Action |
|---|---|
| CRITICAL | → Step 3 (fix loop) |
| MAJOR | → Step 2a (user decision) |
| MINOR / INFO | report, non-blocking |

No CRITICAL or MAJOR → go to **Done**.

### Step 2a — MAJOR findings: user decision

For each MAJOR finding:

```
MAJOR — <short title>
Location: <file:line>
Rule: <skill rule violated>
Issue: <one sentence>
Fix: <one sentence>
```

> **Found N MAJOR finding(s). For each, choose:**
> - **[F] Fix** — spawn implementer to resolve
> - **[A] Accept** — log as known debt and continue
> - **[S] Skip** — skip (justify in the PR)
>
> e.g.: `F, A, S`

**[F]** findings join the fix queue in Step 3. **[A]** / **[S]** are noted in the final summary.

---

## Step 3 — Fix iteration loop

Enter if: any CRITICAL findings, or user chose [F] for a MAJOR finding.

`fix_round = 1`, max **3 rounds**.

**Each round:**

1. Write `docs/plans/<slug>-fix-<fix_round>.md`:
   ```markdown
   # Fix round <N> — <slug>
   ## Findings to fix
   <CRITICAL + [F] MAJOR: file:line · rule · one-sentence fix>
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

2. Spawn implementer(s) with the fix plan:
   - Backend findings only → `implementer-backend`
   - UI findings only → `implementer-ui`
   - Both → spawn both in parallel

3. Re-run `architecture-reviewer` with updated diff range.

4. CRITICAL remain?
   - No → exit loop → **Done**
   - Yes → `fix_round++`. If `fix_round > 3` → escalate.

### Escalation

> **CRITICAL findings remain after 3 fix rounds.**
>
> <list each: file:line · rule · description>
>
> **Options:**
> - **[M] Manual fix** — fix the code yourself, then re-run `/impl <path>` from Step 2
> - **[O] Override** — accept as known debt (type: `I accept the architectural debt`)
> - **[A] Abort**

- **[M]** → stop
- **[O]** → require the exact phrase, then go to **Done** with a note
- **[A]** → stop

---

## Done

> **Implementation complete.**
> - Plan: `<path>`
> - Mode: multi-agent / single-agent
> - Architecture review: passed (round <N>)
> - MAJOR accepted: <count> (if any)
> - Blocked steps: <count or none>
>
> Next: run `/sdd-run --plan <path>` for docs + PR gate, or open the PR manually.
