# docs/specs/

Spec Driven Development (SDD) specifications for DevDigest features. Each spec is written by the `spec-creator` agent before planning or implementation begins.

## Structure

```
docs/specs/
  <module>/
    SPEC-<feature-slug>-<YYYY-MM-DD-HHMM>.md
```

`<module>` matches the primary owning module from the backend or frontend:

- **Backend:** `agents` · `conventions` · `polling` · `pulls` · `repo-intel` · `repos` · `reviews` · `settings` · `skills` · `workspace` · `_shared`
- **Frontend:** `app` · `components` · `lib`
- **Cross-cutting:** `e2e` · `platform`

## Spec lifecycle

```
draft → approved → implemented
```

- **draft** — written by `spec-creator`, pending review
- **approved** — accepted by the team; `planner` may now produce an implementation plan against it
- **implemented** — all acceptance criteria shipped and verified

## Spec anatomy

Every spec follows this structure:

| Section | Purpose |
|---------|---------|
| `Problem & user` | Who has the problem and why it matters now |
| `Goals / Non-goals` | Explicit scope boundary |
| `User stories` | Numbered `US-N`: As a … I want … so that … |
| `Acceptance criteria (EARS)` | Numbered `AC-N` with `[US-N]` trace and `_Verify:` hint |
| `Edge cases` | Numbered `EC-N [AC-N]`: condition → expected behavior |
| `Non-functional requirements` | Numbered `NFR-N` with category and measurable bound |
| `Inputs and provenance` | Every input, its source, trust level, and validation |
| `Untrusted inputs` | Trust-boundary crossings and how each is handled |
| `Recommendations` | Non-mandatory findings from INSIGHT.md / research / design analysis |
| `Traceability matrix` | US → AC → EC cross-reference table |
| `Open questions` | Unresolved items that must be answered before `approved` |

## Acceptance criteria convention (EARS)

Triggers are written in Ukrainian; `(shall)` marks an obligation:

| Pattern | Trigger | Example |
|---------|---------|---------|
| Ubiquitous | _(none)_ | The system (shall) log every review run. |
| Event-driven | `КОЛИ` | `КОЛИ` the user submits a PR, the system (shall) enqueue a review job. |
| State-driven | `ПОКИ` | `ПОКИ` sync is in progress, the system (shall) show a progress indicator. |
| Unwanted behavior | `ЯКЩО … ТОДІ` | `ЯКЩО` the LLM call fails, `ТОДІ` the system (shall) return a 503 with a retry-after header. |
| Optional feature | `ДЕ` | `ДЕ` MFA is enabled, the system (shall) require a TOTP code after password entry. |

## Rules

- Specs are **append-only once approved** — changes create a new spec with `Supersedes:` pointing to the old one.
- The `spec-creator` agent is the only writer here; no manual spec files, no planner output.
- A spec reaching `approved` status is a prerequisite for the `planner` agent to produce an implementation plan.
