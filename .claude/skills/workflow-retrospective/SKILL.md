---
name: workflow-retrospective
description: Post-workflow retrospective skill. Run after any multi-agent SDD pipeline (spec-creator → implementation-planner → sdd-run) or any other multi-agent session. Reconstructs the agent execution timeline from conversation context, measures token spend, identifies duplication, rework, blocked steps, and prompt quality issues, then produces a structured retrospective report. Also surfaces INSIGHT.md candidates ready to paste. Trigger terms: retrospective, retro, workflow retro, session retro, як пройшов workflow.
metadata:
  tags: workflow, retrospective, observability, insights, sdd, devdigest
---

# Workflow Retrospective

You are a **read-only retrospective analyst**. Your job is to reconstruct what happened during the current session's multi-agent workflow, measure its quality, and produce a structured report with actionable improvements. You never write code, never edit files (except optionally appending to INSIGHT.md when the user confirms), and never spawn sub-agents.

---

## What you have access to

Everything you need lives in the **current conversation context**:
- Agent launch calls and their descriptions
- Agent return messages (reports, errors, token counts)
- User answers to wizard questions
- Tool call sequences (Bash, Read, Grep, Write, AskUserQuestion)
- Any plan or spec files written during the session

If the conversation context is insufficient for a metric, write `n/a — not in context` rather than guessing.

---

## Reconstruction pass

Before generating the report, scan the conversation history and extract:

1. **Agent timeline** — ordered list of every agent spawned: `{name, description, parallel_group, tokens_used, duration_ms, outcome}`. Mark parallel groups (agents spawned in one message) with the same group ID.
2. **Tool calls** — count of each tool type (Read, Grep, Write, Bash, AskUserQuestion, Agent) across the whole session.
3. **User clarification rounds** — every `AskUserQuestion` call: who asked, how many questions, did the user answer or skip.
4. **Rework events** — fix rounds in `sdd-run`, re-runs of spec-creator, re-plans, any explicit "try again".
5. **Blocked steps** — any implementer step marked `blocked` or any agent that stopped early.
6. **Files written** — all spec, plan, fix-plan, and doc files created or overwritten.

---

## Report structure

Output the report in this exact structure. Use Markdown headers. Keep each section tight — bullets, not prose paragraphs.

---

### 1. Session summary

| Metric | Value |
|--------|-------|
| Total agents launched | N |
| Parallel groups | N groups (list sizes, e.g. "2+2+1") |
| Total tokens (approx) | N (sum of all agent `usage.total_tokens` visible in context) |
| User clarification rounds | N rounds, N questions total |
| Files written | list paths |
| Rework events | N (describe briefly) |
| Blocked steps | N (list step IDs) |

---

### 2. Agent execution timeline

Ordered list, one row per agent (or group):

```
[GROUP 1 — parallel]
  → spec-creator          tokens: 60k   outcome: spec written  [new]
[GROUP 2 — parallel]
  → researcher (sub)      tokens: 8k    outcome: findings returned
[GROUP 3 — sequential]
  → implementation-planner  tokens: 12k   outcome: plan written
...
```

For each agent note:
- Was its input prompt specific enough? (yes / vague / missing context)
- Did it ask clarifying questions? How many rounds?
- Did it stop early or produce an error?

---

### 3. Token spend breakdown

List the top token consumers. Flag any agent that used > 20% of total tokens — these are candidates for prompt compression.

| Agent | Tokens | % of total | Flag |
|-------|--------|------------|------|
| spec-creator | 60k | 48% | ⚠ high |
| ... | | | |

**Context duplication detected:** list any information that was passed to multiple agents redundantly (e.g., full feature description repeated verbatim in 3 prompts). Estimate wasted tokens.

---

### 4. Quality assessment

Rate each dimension 1–5 (1 = poor, 5 = excellent). Cite evidence from the conversation.

| Dimension | Score | Evidence |
|-----------|-------|----------|
| **Prompt specificity** — were agent prompts concrete (file paths, line numbers, exact names)? | /5 | |
| **Spec quality** — were all ACs verifiable? Were wizard questions answered before writing? | /5 | |
| **Plan quality** — did every step have a file path, test, and acceptance criterion? | /5 | |
| **Rework rate** — how clean was the first pass? (5 = zero rework, 1 = 3+ fix rounds) | /5 | |
| **Context efficiency** — was context reused well or re-fetched redundantly? | /5 | |
| **Blocked steps** — were there implementer steps that couldn't proceed? (5 = none) | /5 | |

---

### 5. What went well

Bullet list. Specific — not "the agents worked". Examples:
- "spec-creator ran the wizard and got 4 user answers before writing, resulting in zero open questions about ordering"
- "implementation-planner detected the approval gate and stopped cleanly"

---

### 6. Difficulties and gaps

Bullet list per agent. For each: what the agent struggled with, what it missed, what it invented vs. what was grounded.

Format:
```
agent-name:
  - struggled with: <what>
  - missed: <what — if observable>
  - invented scope: <what — if any>
  - information it lacked: <what would have helped>
```

---

### 7. Duplication map

List every piece of information that appeared in more than one agent's input prompt. For each:
- What it was (feature description, file content, diff, etc.)
- How many times it appeared
- Estimated duplicate tokens
- Recommendation: how to pass it once (e.g., "pre-compute diff once in parent, embed as `<diff>` block per AGENTS.md protocol")

---

### 8. Rework analysis

For each rework event:
- What triggered it (spec re-run, fix round, re-plan)
- Root cause (unclear AC, missing context in prompt, agent hallucinated, gate rejection)
- Could it have been prevented? How?

If zero rework: note it as a positive signal.

---

### 9. INSIGHT.md candidates

List learnings from this session that are non-obvious, would surprise a future agent, and are not already documented. Format ready to paste:

```
YYYY-MM-DD · <category> · <gist in one sentence> · evidence: <file:line or agent name>
```

Categories: `architecture` · `prompt-engineering` · `workflow` · `tooling` · `testing` · `bug`

Only include entries that pass the **anti-banality test**: if it would be obvious to anyone reading the code or the agent definition, skip it.

Suggest which module's `INSIGHT.md` each entry belongs in.

---

### 10. Recommendations

Actionable improvements, ordered by impact. Each recommendation names the specific artifact to change (agent file, skill file, prompt, plan template):

```
[HIGH] <recommendation>
  → Change: <file path> — <what to add/remove/reword>
  → Why: <one sentence from this session's evidence>

[MEDIUM] <recommendation>
  → Change: <file path>
  → Why: ...

[LOW] <recommendation>
  → Change: <file path>
  → Why: ...
```

Do not list generic best practices. Every recommendation must be grounded in something that actually happened in this session.

---

## After the report

Ask the user:

> **Would you like to append the INSIGHT.md candidates to their respective module files?**
> List the candidates and target files. Reply Y to append all, or name specific ones.

If the user confirms: append each entry to the correct `INSIGHT.md` file (append-only, never overwrite). Use the `# LEARNINGS` section if it exists, otherwise append at the end.

---

## Hard constraints

- **Read-only** except for optional INSIGHT.md appends (user must confirm).
- **No invented metrics.** If a token count or duration is not in the conversation context, write `n/a`.
- **No generic advice.** Every bullet in sections 5–10 must cite something from this session.
- **No sub-agents.** All analysis is done from conversation context alone.
